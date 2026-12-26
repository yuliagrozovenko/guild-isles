#!/usr/bin/env python3
"""Изолированное досье Guild Isles. Ничего не отправляет в кабинеты."""
import argparse
import csv
import hashlib
import json
from fnmatch import fnmatchcase
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOC = ROOT / 'docs/publishing'
PLATFORMS = ('yandex', 'vk', 'ok', 'web', 'rustore')
DEVICES = ('desktop', 'mobile')
APK = 'rustore/build/*.{apk,aab}'
EXCEPTIONS = {
    'yandex/events/*': 'Два маяка доступно постоянно, календарных событий нет',
    'vk/attachments/*.{jpg,png,mp4,pdf}': 'Нет запроса на вложения, сценарий в qa/review.md',
    'rustore/tv/screens/*.{jpg,png}': 'Не выпускаем на ТВ, управление пультом не заявлено',
    'rustore/tv/banner.*': 'ТВ не заявлено',
    'rustore/videos.md': 'Нет двух опубликованных ссылок VK Видео',
    'rustore/legal/terms.*': 'В офлайн-клиенте нет продаж',
    'rustore/legal/return.*': 'В Android нет возврата из внешней кассы',
    'rustore/ads/verification.md': 'В Android нет РСЯ или другой рекламы',
    'rustore/ads/app-ads.txt': 'Нет рекламной сети Android и подтверждённого домена',
}
SELECTED = {'yandex/build/game.zip': 'yandex-ads.zip',
            'web/build/site.zip': 'site.zip', 'vk/build/vk.zip': 'vk.zip',
            'ok/build/ok.zip': 'ok.zip', 'web/offline/GuildIsles.html': 'GuildIsles.html'}


PRIVATE_NAME = re.compile(r'(?:^|/)(?:\.env(?:\.[^/]*)?|[^/]+\.(?:p12|pfx|jks|keystore|dpapi|key|pem))$', re.I)
EXPORT_FIELDS = ['slot', 'language', 'device', 'file', 'width', 'height', 'duration_s', 'audio',
                 'sha256', 'panel_upload', 'panel_reopened', 'owner']
MEDIA_EXT = {'.png', '.jpg', '.jpeg', '.mp4', '.webp'}


class PrivateFile(ValueError):
    """Блокируем комплект, не раскрывая путь и не перезаписывая старые отчёты."""


def reject_private(name):
    if PRIVATE_NAME.search(name):
        raise PrivateFile('В комплекте найден закрытый файл. Удалите его до повторной проверки.')


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')


def read(path):
    return path.read_text(encoding='utf-8')


def table(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8', newline='') as out:
        csv.writer(out, delimiter='\t', lineterminator='\n').writerows(rows)


def config(channels, languages, devices):
    for group in (channels, languages, devices):
        require(isinstance(group, list) and group and all(isinstance(s, str) for s in group)
                and len(group) == len(set(group)), 'Пустой или повторяющийся параметр')
    require(set(channels) <= set(PLATFORMS) and set(devices) <= set(DEVICES),
            'Площадка или устройство не поддерживается')
    require(all(re.fullmatch('[a-z]{2}(?:-[A-Z]{2})?', s) for s in languages),
            'Ожидается язык в форме ru или pt-BR')
    if 'ok' in channels and 'vk' not in channels:
        channels = channels + ['vk']
    return dict(channels=channels, languages=languages, devices=devices)


def rules(settings):
    with (DOC / 'inventory.tsv').open(encoding='utf-8') as file:
        for item in csv.DictReader(file, delimiter='\t'):
            if item['channel'] not in ['common', *settings['channels']]:
                continue
            path = item['path']
            if any('/' + d + '/' in path and d not in settings['devices'] for d in DEVICES):
                continue
            for lang in (settings['languages'] if '{lang}' in path else ['']):
                yield {**item, 'path': path.replace('{lang}', lang)}


def init(folder, settings):
    folder.mkdir(parents=True, exist_ok=False)
    write(folder / 'channels.json', json.dumps(settings, indent=2) + '\n')
    shutil.copyfile(DOC / 'passport.md', folder / 'release.md')
    rows = [['channel', 'rule', 'path', 'min', 'check', 'owner', 'status', 'evidence']]
    for item in rules(settings):
        (folder / item['path']).parent.mkdir(exist_ok=True, parents=True)
        rows.append([*item.values(), '', '', ''])
    table(folder / 'checklist.tsv', rows)


def validate_zip(path, yandex):
    with zipfile.ZipFile(path) as z:
        names = set()
        total = 0
        for member in z.infolist():
            require(member.orig_filename == member.filename, 'В ZIP найдено непереносимое имя файла')
            name = member.filename
            reject_private(name)
            parts = name.rstrip('/').split('/')
            require(all(re.fullmatch('[A-Za-z0-9_][A-Za-z0-9._-]*', p) for p in parts)
                    and not stat.S_ISLNK(member.external_attr >> 16),
                    'Небезопасный путь ZIP: ' + name)
            key = name.rstrip('/').lower()
            require(key not in names, 'Повтор в ZIP: ' + name)
            names.add(key)
            total += member.file_size
            require(total <= 100_000_000, 'Распакованный размер свыше 100 МБ')
            require(not (set(key.split('/')) & {'server', 'node_modules', 'backend'})
                    and not key.endswith(('.db', '.map', '.sqlite', '.pem', '.zip')),
                    'Не клиентский файл: ' + name)
        require('index.html' in z.namelist() and z.getinfo('index.html').file_size > 0
                and z.testzip() is None, 'index.html или CRC')
        require(('/sdk.js' in z.read('index.html').decode()) == yandex, 'Чужой SDK')


def apk_payload(path, signed):
    # v2/v3 находятся вне ZIP entries; из v1 исключаем только метаданные подписанта.
    result = {}
    seen = set()
    with zipfile.ZipFile(path) as apk:
        for entry in apk.infolist():
            name = entry.filename
            require(name not in seen, 'Повтор ZIP-записи Android: ' + name)
            seen.add(name)
            if signed and re.fullmatch(r'META-INF/(?:MANIFEST\.MF|[A-Z0-9_-]+\.(?:SF|RSA|DSA|EC))', name, re.I):
                continue
            with apk.open(entry) as stream:
                result[name] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return result


def check_android(path):
    # Не доверять расширению или имени: проверяется действительная подпись APK.
    import os
    cert = os.getenv('RUSTORE_CERT_SHA256', '').replace(':', '').lower()
    code = os.getenv('RUSTORE_VERSION_CODE', '')
    require(path.suffix == '.apk' and re.fullmatch('[a-f0-9]{64}', cert)
            and re.fullmatch('[1-9][0-9]{0,8}', code), 'Нужны APK, код и отпечаток издателя')
    manifest = subprocess.check_output(['aapt2', 'dump', 'badging', path], text=True)
    require(f"package: name='ru.yuliagrozovenko.guildisles' versionCode='{code}'" in manifest
            and "versionName='1.3.0'" in manifest and "targetSdkVersion:'36'" in manifest
            and not re.search(r'^(?:uses-permission|application-debuggable)', manifest, re.M),
            'Чужой пакет, версия или разрешения')
    proof = subprocess.check_output(['apksigner', 'verify', '--print-certs', path], text=True)
    require(re.findall(r'certificate SHA-256 digest: ([a-f0-9]+)', proof) == [cert]
            and not re.search(r'GuildIslesLocalQA|CN\s*=\s*Android Debug(?:,|$)', proof, re.I | re.M), 'Не совпадает сертификат')
    subprocess.run(['zipalign', '-c', '-P', '16', '4', path], check=True)
    unsigned = ROOT / 'dist/android/guild-isles-unsigned.apk'
    require(unsigned.is_file(), 'Нужен проверенный неподписанный APK этой сборки')
    require(apk_payload(path, True) == apk_payload(unsigned, False),
            'Состав или содержимое APK отличается от проверенного кандидата')
    with zipfile.ZipFile(path) as apk:
        require(apk.testzip() is None and apk.read('assets/index.html') ==
                (ROOT / 'dist/rustore/index.html').read_bytes(), 'Не совпадает клиент Android')


def media(file, rel):
    data = json.loads(subprocess.check_output(
        ['ffprobe', '-v', 'error', '-of', 'json', '-show_streams', '-show_format', file]))
    v = next((s for s in data['streams'] if s['codec_type'] == 'video'), None)
    require(v, 'Нет изображения: ' + rel)
    w, h = v['width'], v['height']
    size = file.stat().st_size
    if file.suffix.lower() == '.mp4':
        horizontal = '9x16' not in rel and file.name != 'portrait.mp4'
        width, height = (w, h) if horizontal else (h, w)
        audio = [s['codec_name'] for s in data['streams'] if s['codec_type'] == 'audio']
        require(v['codec_name'] == 'h264' and v['pix_fmt'] == 'yuv420p'
                and width * 9 == height * 16 and min(w, h) >= 720
                and 0 < float(data['format']['duration']) <= 28 and size <= 100_000_000
                and audio == ([] if rel == 'vk/video/highlight.mp4' else ['aac']), rel)
        return
    require(v['codec_name'] == ('png' if file.suffix.lower() == '.png' else 'mjpeg'), rel)
    known = {'icon.png': (512, 512), 'cover.png': (800, 470),
             'developer.png': (512, 512), 'maskable.png': (512, 512),
             'hero-mobile.png': (1400, 1400), 'hero-desktop.jpg': (1560, 520),
             'universal-576.png': (576, 576), 'catalog-278.png': (278, 278),
             'small-150.png': (150, 150), 'favicon-32.png': (32, 32),
             'social.png': (1200, 630), 'snippet-1120.png': (1120, 630)}
    if file.name in known:
        require((w, h) == known[file.name], rel)
    if rel in ('rustore/icon.jpg', 'rustore/icon.png'):
        require((w,h) == (512,512) and size <= 3_000_000, rel)
    if rel.startswith('yandex/') and re.search('/(desktop|mobile)/', rel):
        require(1280 <= max(w, h) <= 2560 and
                (w * 9 == h * 16 or ('/mobile/' in rel and h * 9 == w * 16)), rel)
    elif rel.startswith('rustore/'):
        require(size <= (5_000_000 if '/tablet/' in rel else 3_000_000), rel)
        if '/tablet/' in rel or '/phone/' in rel:
            require((w, h) == ((2400, 1350) if '/tablet/' in rel else (1080, 1920)), rel)
    elif rel.startswith('vk/screenshots/'):
        require((w, h) == (1200, 600), rel)
    elif rel.startswith('commerce/icons/'):
        require((w, h) == (512, 512), rel)


def paths(folder):
    require(folder.is_dir() and not folder.is_symlink(), 'Нужен собственный каталог')
    found = {}
    for file in sorted(folder.rglob('*')):
        require(not file.is_symlink(), f'Ссылка: {file}')
        if not file.is_dir():
            require(file.is_file(), f'Необычный тип файла: {file}')
            rel = file.relative_to(folder).as_posix()
            reject_private(rel)
            require(all(re.fullmatch('[A-Za-z0-9_][A-Za-z0-9._-]*', p) for p in rel.split('/'))
                    and file.suffix.lower() not in ('.p12', '.jks', '.key', '.pem', '.db', '.sqlite'),
                    'Недопустимый путь: ' + rel)
            found[rel] = file
    return found


def matches(path, item):
    rule = item['path']
    if '/' not in rule or path.rpartition('/')[0] != rule.rpartition('/')[0]:
        return False
    suffix = re.search(r'\.\{([a-z0-9,]+)\}$', rule)
    choices = ([rule[:suffix.start()] + '.' + ext for ext in suffix[1].split(',')]
               if suffix else [rule])
    name = path.rpartition('/')[2]
    for pattern in choices:
        mask = pattern.rpartition('/')[2]
        if mask == '*':
            return bool(name) and not name.startswith('.')
        if mask.startswith('*.') and fnmatchcase(name.lower(), mask.lower()):
            return True
        if mask.endswith('.*') and name.startswith(mask[:-1]) and len(name) > len(mask) - 1:
            return True
        if mask.lower().endswith(('.jpg', '.jpeg', '.png')) and '{' in rule:
            if name.rpartition('.')[0] == mask.rpartition('.')[0] and name.lower().endswith('.' + mask.rpartition('.')[2]):
                return True
        if name == mask:
            return True
    return False


def audit(folder, draft=False, fill=False):
    found = paths(folder)
    # Отдельный проход ДО генерации отчёта, в том числе по архивам вне выбранных слотов.
    for rel, file in found.items():
        if file.suffix.lower() == '.zip':
            with zipfile.ZipFile(file) as archive:
                for entry in archive.infolist():
                    reject_private(entry.filename.replace(chr(92), '/'))
    for required in ('channels.json','checklist.tsv','release.md'):
        require(required in found and found[required].stat().st_size, 'Не хватает: ' + required)
    settings = config(**json.loads(read(folder / 'channels.json')))
    checks = [['channel', 'rule', 'path', 'min', 'check', 'owner', 'status', 'evidence',
               'saved_in_console', 'processed_in_console']]
    errors, blocked, seen = [], [], set()
    for item in rules(settings):
        pattern = item['path']
        group = [p for p in found if matches(p, item)]
        seen.update(group)
        unique = {digest(found[p]) for p in group if found[p].stat().st_size}
        owner = 'Команда'
        status, evidence = 'Файлы на месте', '; '.join(group)
        try:
            if not group and pattern in EXCEPTIONS:
                status, evidence = 'Не включено', EXCEPTIONS[pattern]
            elif not group and pattern == APK:
                owner, status, evidence = 'Издатель', 'Блокер', 'Нет подписанного издателем APK'
                blocked.append(pattern)
            elif not group and item['rule'] == 'optional':
                status, evidence = 'Нет файла', 'Необязательное поле'
            else:
                require(len(unique) >= int(item['min']) and len(unique) == len(group),
                        'Не хватает различных непустых файлов')
                if pattern == APK:
                    require(len(group) == 1, 'Нужен один подписанный файл')
                    check_android(found[group[0]])
                if pattern == 'web/build/*':
                    require(group == ['web/build/site.zip'], 'Для сайта нужен только клиент site.zip')
                if pattern == 'yandex/build/game.zip':
                    require([k for k in found if k.startswith('yandex/build/')] == group,
                            'Дополнительные файлы или ZIP в yandex/build')
                for rel in group:
                    file = found[rel]
                    if file.suffix.lower() == '.zip':
                        validate_zip(file, rel.startswith('yandex/'))
                    if file.suffix.lower() in ('.jpg', '.jpeg', '.png', '.mp4'):
                        media(file, rel)
                    if rel == 'vk/launch/animated.json':
                        lottie = json.loads(read(file))
                        require(file.stat().st_size <= 24000 and lottie['w'] == lottie['h'] == 96
                                and lottie['layers'] and not lottie['assets'], 'Неверный Lottie')
        except (ValueError, KeyError, zipfile.BadZipFile, subprocess.CalledProcessError) as err:
            status, evidence = 'Ошибка', str(err)
            errors.append(pattern + ': ' + str(err))
        checks.append([*item.values(), owner, status, evidence, 'Не проверено', 'Не проверено'])
    for rel, src in SELECTED.items():
        channel = rel.split('/')[0]
        if channel not in settings['channels']:
            continue
        if rel in found:
            seen.add(rel)
            if digest(found[rel]) != digest(ROOT / 'release' / src):
                errors.append(rel + ': не выбранная сборка')
            if channel in ('vk', 'ok'):
                validate_zip(found[rel], False)
        else:
            errors.append('Нет выбранного клиента: ' + rel)
    system = {'report.tsv', 'checklist.tsv', 'release.md', 'channels.json', 'files.sha256'}
    extras = set(found) - system - seen
    errors.extend('Неучтённый файл: ' + name for name in sorted(extras))
    if 'commerce/products.tsv' in found:
        with found['commerce/products.tsv'].open(encoding='utf-8') as stream:
            products = list(csv.DictReader(stream, delimiter='\t'))
        expected = {(channel, mode, 'ru', sku) for channel in ('yandex', 'vk', 'ok', 'web')
                    for mode in ('live', 'test')
                    for sku in ('royal_flag', 'pearl_fleet', 'guild_isles_100', 'guild_isles_500')
                    if channel != 'web' or not sku.startswith('guild_isles_')}
        actual = {(p['channel'], p['mode'], p['language'], p['sku']) for p in products}
        if (len(products) != len(expected) or actual != expected or
                any(p['icon'] != 'commerce/icons/' + p['sku'] + '.png' or p['icon'] not in found
                    or p['activation'] != 'выключено' for p in products)):
            errors.append('Несоответствие товарной матрицы')
    receipt = 'qa/evidence/exports.tsv'
    if receipt in found:
        with found[receipt].open(encoding='utf-8', newline='') as stream:
            actual_rows = list(csv.reader(stream, delimiter='\t'))
        if actual_rows != export_rows(folder):
            errors.append('Реестр медиа не соответствует реальным файлам')
    elif any(Path(rel).suffix.lower() in MEDIA_EXT for rel in seen):
        errors.append('Нет реестра экспорта медиа')
    if fill:
        table(folder / 'checklist.tsv', checks)
    table(folder / 'report.tsv', checks)
    write(folder / 'files.sha256', ''.join(
        digest(file) + '  ' + rel + '\n' for rel, file in paths(folder).items()
        if rel != 'files.sha256'))
    for issue in errors:
        print(issue, file=sys.stderr)
    print(f'Строк: {len(checks)-1}; файлов: {len(seen)}; ошибок: {len(errors)}; '
          f'открытые обязательные позиции: {blocked}. Не допуск к публикации.')
    return not errors and (draft or not blocked)


def cards(folder):
    c = json.loads(read(ROOT / 'promo/ru.json'))
    android = json.loads(read(ROOT / 'promo/rustore/listing.ru.json'))
    slogan = 'Зажгите оба маяка!'
    normalized = ', '.join(word.strip().lower() for word in c['keywords'].split(','))
    require(c['keywords'] == normalized and len(normalized) <= 100, 'Ключевые слова после сохранения')
    require(len(slogan) <= 32 and len(c['short']) <= 70 and len(c['about']) <= 1000, 'Лимиты карточки')
    header = (f"# {c['name']}\n\nИгра · {c['genre']} · один игрок · русский язык. "
              "Аудитория: любители коротких тактических партий. Возраст, маркировка и канал "
              "поддержки не подтверждены издателем. Модератору: см. qa/review.md.\n\n")
    facts = header + c['about'] + '\n\n' + c['how'] + '\n\n' + read(DOC / 'facts.md')
    write(folder / 'copy/ru/facts.md', facts)
    for channel in ('vk', 'ok', 'yandex'):
        yandex = channel == 'yandex'
        fields = [('Название', c['name'], 50), ('Краткое описание', c['short'], 70 if yandex else 108),
                  ('Об игре', c['about'], 1000 if yandex else 2000), ('Как играть', c['how'], 1000)]
        if yandex:
            fields += [('SEO', c['seo'], 160), ('Ключевые слова', c['keywords'], 100),
                       ('Теги', ', '.join(c['tags']), None)]
        else:
            fields.append(('Слоган', slogan, 32))
        text = header + ('Телефон и компьютер, обе ориентации. ' +
                         ('Отдельное тестовое приложение ОК: тексты наследуются от ВК; '
                          'замените иконку на ok/media/ok.png. Роли и публичный URL отдельно. '
                          'Проверьте правила, поддержку и адреса именно из ОК.\n'
                          if channel == 'ok' else 'Новый черновик без платных предложений.\n'))
        for label, value, limit in fields:
            require(not limit or len(value) <= limit, label)
            counter = f'{len(value)}/{limit}' if limit else f"{len(c['tags'])} тегов"
            text += f'\n## {label} · {counter}\n\n{value}\n'
        write(folder / ('yandex/ru' if yandex else channel) / 'card.md', text)
    name, short, about = [android[key] for key in ('name', 'short', 'description')]
    write(folder / 'rustore/card.md', header + f"""Бесплатно, офлайн. Телефон; планшет в отдельной проверке. ТВ не заявлено.
Анкета возраста и маркировки, права, поддержка и окончательный пакет: открыто до подачи.

Название ({len(name)}/30): {name}

Кратко ({len(short)}/80): {short}

Описание ({len(about)}/4000):

{about}

Что нового: {android['whatsNew']}
""")


def commerce(folder):
    products = json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e',
         'import {catalog} from "./src/product.js"; console.log(JSON.stringify(catalog))'], cwd=ROOT))
    rows = [['channel', 'mode', 'language', 'sku', 'name', 'description', 'type', 'delivery',
             'amount', 'price_source', 'currency', 'icon', 'activation', 'verification']]
    for channel, currency, price in [('vk', 'голоса', 'VK_PRICES_VK'), ('ok', 'ОК', 'VK_PRICES_OK'),
                                     ('web', 'RUB', 'RK_PRICES'), ('yandex', 'из SDK', 'getCatalog')]:
        for sku, item in products.items():
            n = item['amount']
            if channel == 'web' and n:
                continue
            icon = 'commerce/icons/' + sku + '.png'
            shutil.copyfile(ROOT / 'promo/goods' / (sku + '.png'), folder / icon)
            for mode in ('test', 'live'):
                rows.append([channel, mode, 'ru', sku, item['name'],
                             item.get('description', f'{n} монет в запас; перевод по 100 в игру'),
                             'расходуемый' if n else 'постоянный',
                             'запас' if n else 'оформление', n or 1, price, currency, icon,
                             'выключено', 'нет подтверждённой цены и испытания кабинета'])
    table(folder / 'commerce/products.tsv', rows)
    # Не выдавать внутренний TSV за файл импорта из неподтверждённой формы кабинета.
    table(folder / 'yandex/products/mapping.tsv', [rows[0], *(r for r in rows if r[0] == 'yandex')])
    write(folder / 'yandex/products/README.md', 'Сопоставление для будущего магазина, не импорт. '
          'Получить действующий шаблон в разделе инапов после допуска. В game.zip продаж нет.\n')


def export_rows(folder):
    """Метаданные фактических экспортов, а не утверждение о загрузке в кабинет."""
    rows = [EXPORT_FIELDS]
    for rel, file in paths(folder).items():
        if rel == 'vk/launch/animated.json':
            clip = json.loads(read(file))
            duration = (clip['op'] - clip['ip']) / clip['fr']
            require(duration > 0 and clip['w'] == clip['h'] == 96 and not clip.get('assets'),
                    'Неверная стартовая анимация')
            rows.append(['vk/launch', 'neutral', 'all', rel, str(clip['w']), str(clip['h']),
                         format(duration, '.6g'), 'нет', digest(file), 'не загружено', 'не проверено', 'издатель'])
            continue
        if file.suffix.lower() not in MEDIA_EXT:
            continue
        data = json.loads(subprocess.check_output(
            ['ffprobe', '-v', 'error', '-of', 'json', '-show_streams', '-show_format', file]))
        v = next(s for s in data['streams'] if s['codec_type'] == 'video')
        codecs = ','.join(s['codec_name'] for s in data['streams'] if s['codec_type'] == 'audio')
        language = 'ru' if '/ru/' in rel or rel.startswith(('vk/', 'ok/', 'rustore/')) else 'neutral'
        device = next((d for d in ('phone','tablet','desktop','mobile') if '/' + d + '/' in rel), None)
        if device is None and rel.startswith('yandex/ru/'):
            device = 'mobile' if '9x16' in rel else 'desktop'
        rows.append([rel.rpartition('/')[0], language, device or 'all', rel, str(v['width']), str(v['height']),
                     data['format'].get('duration', '') if file.suffix.lower() == '.mp4' else '',
                     codecs or 'нет', digest(file), 'не загружено', 'не проверено', 'издатель'])
    return rows


def transfer(folder):
    """Отдельная выдача только фактических материалов. Ни досье, ни публикация."""
    files = paths(folder)
    selected = {}
    for rel, file in files.items():
        channel = rel.split('/')[0]
        if channel not in PLATFORMS:
            continue
        slot = rel.partition('/')[2]
        if (file.suffix.lower() in MEDIA_EXT or (channel == 'vk' and slot == 'launch/animated.json')
                or slot.endswith('card.md') or slot.startswith(('legal/', 'build/'))
                or (channel == 'rustore' and slot == 'faq.md')):
            selected[rel] = file
    require(all(any(rel.startswith(channel + '/') for rel in selected) for channel in PLATFORMS),
            'Нет передачи для одного из пяти маршрутов')
    require([rel for rel in selected if rel.startswith('yandex/build/')] == ['yandex/build/game.zip'],
            'Передаётся только один ZIP Яндекса')
    target = folder.with_name(folder.name + '-transfer.zip')
    with zipfile.ZipFile(target, 'x', zipfile.ZIP_DEFLATED, compresslevel=1) as archive:
        for rel, file in sorted(selected.items()):
            # Метаданные архива воспроизводимы; даты статуса остаются в рабочем досье.
            info = zipfile.ZipInfo(rel, date_time=(2026,1,1,0,0,0))
            archive.writestr(info, file.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=1)
    with zipfile.ZipFile(target) as archive:
        require(archive.testzip() is None and set(archive.namelist()) == set(selected), 'CRC передачи')
        for rel, file in selected.items():
            require(hashlib.sha256(archive.read(rel)).hexdigest() == digest(file), 'SHA передачи: ' + rel)
    return target


def pack(folder):
    init(folder, config(list(PLATFORMS), ['ru'], list(DEVICES)))
    cards(folder)
    commerce(folder)
    for entry in sorted((DOC / 'materials').rglob('*')):
        if entry.is_file():
            shutil.copyfile(entry, folder / entry.relative_to(DOC / 'materials'))
    for dest, name in SELECTED.items():
        (folder / dest).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(ROOT / 'release' / name, folder / dest)
    copies = {
        'brand/developer.png': 'developer.png',
        'yandex/common/icon.png': 'icon.png', 'yandex/common/cover.png': 'cover.png',
        'yandex/common/hero-desktop.jpg': 'banner.jpg', 'yandex/common/hero-mobile.png': 'hero-mobile.png',
        'yandex/common/maskable.png': 'maskable.png', 'ok/media/ok.png': 'ok.png',
        'yandex/ru/gameplay-16x9.mp4': 'store-16x9.mp4',
        'yandex/ru/gameplay-9x16.mp4': 'store-9x16.mp4',
        'yandex/ru/ad-16x9.mp4': 'ad-horizontal.mp4', 'yandex/ru/ad-9x16.mp4': 'ad-vertical.mp4',
        'vk/images/snippet-1120.png': 'vk/snippet-1120.png',
        'vk/video/promo.mp4': 'vk/promo.mp4', 'vk/video/highlight.mp4': 'vk/recommended.mp4',
        'web/preview/favicon-32.png': 'vk/favicon-32.png', 'web/preview/icon.png': 'icon.png',
        'web/preview/social.png': 'social.png', 'rustore/icon.png': 'icon.png',
    }
    for dest, names, source in (
            ('sources/gameplay/ru', ('gameplay.mp4', 'portrait.mp4'), ''),
            ('yandex/ru/desktop', ('gameplay.jpg', 'trial.jpg'), ''),
            ('yandex/ru/mobile', ('mobile.jpg', 'mobile-trial.jpg'), ''),
            ('vk/icons', ('universal-576.png', 'catalog-278.png', 'small-150.png', 'favicon-32.png'), 'vk/'),
            ('vk/screenshots', [f'ports-0{i}.jpg' for i in range(1, 6)], 'vk/')):
        for name in names:
            copies[dest + '/' + name] = source + name
    for dest, name in copies.items():
        shutil.copyfile(ROOT / 'promo' / name, folder / dest)
    for name in ('sea.webp', 'land.webp'):
        shutil.copyfile(ROOT / 'src/art' / name, folder / 'sources/art' / name)
    for name in ('01-harbour', '02-beacons', '03-expedition', 'tablet-1', 'tablet-241', 'tablet-500'):
        section = 'tablet' if name.startswith('tablet') else 'phone'
        shutil.copyfile(ROOT / 'dist/android/screens' / (name + '.jpg'),
                        folder / 'rustore' / section / (name + '.jpg'))
    now = datetime.now(timezone.utc).isoformat(timespec='seconds')
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    dirty = subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT, text=True).strip()
    build = f'{now} · 1.3.0 · {commit} · ' + ('рабочее дерево с изменениями' if dirty else 'чистое дерево')
    write(folder / 'release.md', read(folder / 'release.md') + '\n\nСрез: ' + build + '\n')
    write(folder / 'qa/results.md', read(folder / 'qa/results.md') + '\n\nСборка досье: ' + build + '\n')
    write(folder / 'qa/evidence/clients.sha256', ''.join(
        digest(folder / rel) + '  ' + rel + '\n' for rel in SELECTED))
    table(folder / 'qa/evidence/exports.tsv', export_rows(folder))
    require(audit(folder, draft=True, fill=True), 'Проверка досье не прошла')
    archive = folder.with_name(folder.name + '.zip')
    entries = paths(folder)
    with zipfile.ZipFile(archive, 'x', zipfile.ZIP_DEFLATED, compresslevel=1) as z:
        for rel, file in entries.items():
            z.write(file, rel)
    with zipfile.ZipFile(archive) as z:
        require(z.testzip() is None and len(z.namelist()) == len(entries), 'CRC или состав досье')
        for rel, file in entries.items():
            require(hashlib.sha256(z.read(rel)).hexdigest() == digest(file), 'Не совпадает ' + rel)
    checksum = digest(archive) + '  ' + archive.name
    require(not archive.with_suffix('.zip.sha256').exists() and not archive.with_suffix('.zip.sha256').is_symlink(), 'Файл SHA уже существует')
    write(archive.with_suffix('.zip.sha256'), checksum + '\n')
    payload = transfer(folder)
    print(digest(payload), payload.name, payload.stat().st_size, 'bytes')
    print(checksum, archive.stat().st_size, 'bytes')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    for cmd in ('init', 'check', 'pack'):
        p = commands.add_parser(cmd)
        p.add_argument('folder', type=Path, nargs='?' if cmd == 'pack' else None)
        if cmd == 'init':
            p.add_argument('--platforms', default=','.join(PLATFORMS))
            p.add_argument('--languages', default='ru')
            p.add_argument('--devices', default=','.join(DEVICES))
        elif cmd == 'check':
            p.add_argument('--draft', action='store_true', help='Допустить отсутствие APK издателя')
    args = parser.parse_args()
    if args.command == 'init':
        init(args.folder, config(args.platforms.split(','), args.languages.split(','),
                                 args.devices.split(',')))
    elif args.command == 'check':
        return 0 if audit(args.folder, draft=args.draft) else 1
    elif args.folder:
        pack(args.folder)
    else:
        # Автоматическая сборка заменяет только архивы в dist, не ручные каталоги.
        target = ROOT / 'dist'
        with tempfile.TemporaryDirectory(dir=target, prefix='guild-') as tmp:
            stage = Path(tmp) / 'GuildIsles-draft'
            pack(stage)
            for ext in ('.zip', '.zip.sha256'):
                src = stage.with_suffix(ext)
                src.replace(target / src.name)
            stage.with_name(stage.name + '-transfer.zip').replace(target / 'GuildIsles-transfer.zip')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except PrivateFile as err:
        print(err, file=sys.stderr)
        sys.exit(1)
    except (OSError, KeyError, ValueError, zipfile.BadZipFile, subprocess.CalledProcessError) as err:
        print(err, file=sys.stderr)
        sys.exit(2)
