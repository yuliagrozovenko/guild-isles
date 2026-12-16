"""Only the disposable emulator created by emulator.sh. No access to WebView internals."""
import os
import re
import subprocess
import time
from pathlib import Path
from xml.etree import ElementTree

if os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('ANDROID_SERIAL') != 'emulator-5564':
    raise SystemExit('Use the isolated workflow')
BASE = 'ru.yuliagrozovenko.guildisles'
OUT = Path('dist/android/emulator')


def adb(*args):
    return subprocess.check_output(['adb', '-s', 'emulator-5564', *args], timeout=30)


def matches(node, label):
    if node.get('package') != package or node.get('enabled') != 'true':
        return False
    for attr in ('text', 'content-desc'):
        value = ' '.join(node.get(attr, '').split())
        if value == label:
            return True
        # WebView может слить подпись и номер в один узел. Номер сопоставляем целиком.
        if label in ('1/22', '2/22') and re.fullmatch(r'Ход\s*' + re.escape(label), value):
            return True
    return False


def find(label, tap=False):
    global step
    step += 1
    marker = f'{flavor}-{step:02d}'
    for attempt in range(10):
        # У exec-out нет управляющего терминала. Не читаем старый XML после ошибки dump.
        path = f'/sdcard/guild-{marker}-{attempt}.xml'
        try:
            status = adb('shell', 'uiautomator', 'dump', path)
            print(marker, attempt, status.decode(errors='replace').strip(), flush=True)
            payload = adb('exec-out', 'cat', path)
            (OUT / (marker + '.xml')).write_bytes(payload)
            tree = ElementTree.fromstring(payload)
        except (ElementTree.ParseError, subprocess.SubprocessError) as error:
            print(marker, 'unreadable Android hierarchy:', error, flush=True)
        else:
            nodes = [node for node in tree.iter('node') if node.get('package') == package]
            for node in nodes:
                if not matches(node, label):
                    continue
                print(marker, package, label, node.get('bounds'), flush=True)
                if tap:
                    bounds = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds', ''))
                    if not bounds:
                        continue
                    left, top, right, bottom = map(int, bounds.groups())
                    if right <= left or bottom <= top:
                        continue
                    adb('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))
                return
            if attempt == 9:
                print(marker, 'Observed app labels:',
                      [(n.get('text'), n.get('content-desc')) for n in nodes], flush=True)
        time.sleep(0.5)
    (OUT / 'failed.png').write_bytes(adb('exec-out', 'screencap', '-p'))
    raise RuntimeError('Android UI not found: ' + package + ' ' + label)


def launch():
    adb('shell', 'am', 'start', '-W', '-n', package + '/' + BASE + '.IslandsActivity')


for flavor in ('debug', 'demo'):
    step = 0
    package = BASE + '.' + flavor
    file = 'dist/android/guild-isles-' + flavor + '.apk'
    adb('install', file)
    launch()
    find('1/22')
    (OUT / (flavor + '-first.png')).write_bytes(adb('exec-out', 'screencap', '-p'))
    find('Пропуск', tap=True)
    find('2/22')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find('Продолжить', tap=True)
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
    time.sleep(2)
    launch()
    find('Продолжить', tap=True)
    adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0')
    adb('shell', 'settings', 'put', 'system', 'user_rotation', '1')
    time.sleep(2)
    find('2/22')
    (OUT / (flavor + '-landscape.png')).write_bytes(adb('exec-out', 'screencap', '-p'))
    adb('shell', 'settings', 'put', 'system', 'user_rotation', '0')
    adb('shell', 'am', 'force-stop', package)
    launch()
    find('2/22')
    adb('install', '-r', file)
    launch()
    find('2/22')
    print(flavor, 'Android launch, move, back, background, rotation, cold start and reinstall OK')
