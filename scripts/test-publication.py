"""Регрессии проверки досье: отдельно от действительных кабинетов."""
import csv
import json
import io
from contextlib import redirect_stdout, redirect_stderr
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import publication as kit


class Publication(unittest.TestCase):
    def setUp(self):
        out = io.StringIO()
        for stream in (redirect_stdout(out), redirect_stderr(out)):
            stream.__enter__()
            self.addCleanup(stream.__exit__, None, None, None)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.all = kit.config(list(kit.PLATFORMS), ['ru'], list(kit.DEVICES))

    def test_inventory(self):
        slots = list(kit.rules(self.all))
        self.assertEqual(len(slots), 64)
        self.assertEqual(len({s['path'] for s in slots}), 64)
        bilingual = list(kit.rules({**self.all, 'languages': ['ru', 'en']}))
        self.assertEqual(len(bilingual), 73)
        mobile = kit.config(['ok', 'yandex'], ['ru'], ['mobile'])
        self.assertIn('vk', mobile['channels'])
        self.assertFalse(any('/desktop/' in r['path'] for r in kit.rules(mobile)))
        for language in ['../ru', 'ru,de', '', 'ru/../a']:
            with self.assertRaises(ValueError):
                kit.config(['vk'], [language], list(kit.DEVICES))

    def test_do_not_clobber(self):
        folder = self.root / 'draft'
        kit.init(folder, self.all)
        kit.write(folder / 'release.md', 'мои пометки')
        with self.assertRaises(FileExistsError):
            kit.init(folder, self.all)
        self.assertEqual(kit.read(folder / 'release.md'), 'мои пометки')
        with self.assertRaises(ValueError):
            kit.paths(self.root / 'missing')
        (folder / 'photo').symlink_to(self.root)
        with self.assertRaises(ValueError):
            kit.paths(folder)

    def test_duplicate_bytes_are_one_frame(self):
        folder = self.root / 'draft'
        kit.init(folder, self.all)
        for i in range(3):
            kit.write(folder / 'rustore/phone' / f'{i}.jpg', 'один и тот же кадр')
        with patch('publication.SELECTED',{}), patch('publication.rules', return_value=[
            r for r in kit.rules(self.all) if r['path'].startswith('rustore/phone/')
        ]):
            self.assertFalse(kit.audit(folder))
        self.assertIn('Не хватает различных', kit.read(folder / 'report.tsv'))
        # Удаление клиентов и добавление неучтённых файлов не проходит даже вне чернового режима.
        with patch('publication.rules', return_value=[]):
            self.assertFalse(kit.audit(folder))

    def test_apk_is_never_inferred_from_qa(self):
        folder = self.root / 'android'
        settings = kit.config(['rustore'], ['ru'], list(kit.DEVICES))
        kit.init(folder, settings)
        apk = next(r for r in kit.rules(settings) if r['path'] == kit.APK)
        with patch('publication.SELECTED',{}), patch('publication.rules', return_value=[apk]), patch.dict('os.environ', {}, clear=True):
            self.assertFalse(kit.audit(folder))
            self.assertTrue(kit.audit(folder, draft=True))
            self.assertIn('Нет подписанного издателем APK', kit.read(folder / 'report.tsv'))
            kit.write(folder / 'rustore/build' / 'renamed.apk', 'not a release')
            self.assertFalse(kit.audit(folder, draft=True))

    def test_zip_content_and_crc(self):
        path = self.root / 'candidate.zip'
        for extra in ('index.HTML', '../hidden', '.env', 'a//b', 'server/api.js', 'a\\b', 'root/x.map'):
            with zipfile.ZipFile(path, 'w') as archive:
                archive.writestr('index.html', '<script src="/sdk.js"></script>')
                archive.writestr(extra, 'bad')
            with self.assertRaises(ValueError):
                kit.validate_zip(path, True)
        with zipfile.ZipFile(path, 'w') as archive:
            archive.writestr('index.html', '<script src="/sdk.js"></script>')
        kit.validate_zip(path, True)
        with self.assertRaises(ValueError):
            kit.validate_zip(path, False)
        path.write_bytes(path.read_bytes().replace(b'script src', b'script Src'))
        with self.assertRaises(ValueError):
            kit.validate_zip(path, True)

    def test_checkout_matrix(self):
        folder = self.root / 'commerce'
        kit.init(folder, self.all)
        kit.commerce(folder)
        with (folder / 'commerce/products.tsv').open(encoding='utf-8') as stream:
            products = list(csv.DictReader(stream, delimiter='\t'))
        keys = {(p['channel'], p['mode'], p['language'], p['sku']) for p in products}
        self.assertEqual(len(keys), 28)
        self.assertEqual(len(products), len(keys))
        self.assertTrue(all((folder / p['icon']).is_file() for p in products))
        for item in products:
            self.assertEqual(item['activation'], 'выключено')
            if item['channel'] == 'web':
                self.assertIn(item['sku'], ('royal_flag', 'pearl_fleet'))

    def test_animation(self):
        path = kit.DOC / 'materials/vk/launch/animated.json'
        self.assertLessEqual(path.stat().st_size, 24000)
        data = json.loads(kit.read(path))
        self.assertEqual((data['w'], data['h']), (96, 96))
        self.assertFalse(data['assets'])
        self.assertEqual(data['layers'][0]['ks']['r']['k'][-1]['s'], [360])


if __name__ == '__main__':
    unittest.main()
