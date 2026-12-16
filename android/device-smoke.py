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


def find(label, tap=False):
    for _ in range(10):
        payload = adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
        start = payload.find(b'<?xml')
        end = payload.find(b'</hierarchy>')
        if start >= 0 and end > start:
            tree = ElementTree.fromstring(payload[start:end + len(b'</hierarchy>')])
            for node in tree.iter('node'):
                if label in (node.get('text'), node.get('content-desc')):
                    if tap:
                        left, top, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
                        adb('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))
                    return
        time.sleep(0.5)
    (OUT / 'failed.png').write_bytes(adb('exec-out', 'screencap', '-p'))
    raise RuntimeError('Android UI not found: ' + label)


def launch():
    adb('shell', 'am', 'start', '-W', '-n', package + '/' + BASE + '.IslandsActivity')


for flavor in ('debug', 'demo'):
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
