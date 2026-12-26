"""Windows counterpart of build.sh alpha. Only the isolated QA application IDs are signed."""

from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import os
import secrets
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SDK = Path(os.environ.get('ANDROID_HOME') or os.environ['ANDROID_SDK_ROOT'])
TOOLS = SDK / 'build-tools/36.0.0'
PLATFORM = SDK / 'platforms/android-36/android.jar'
BASE = 'ru.yuliagrozovenko.guildisles'
OUT = ROOT / 'dist/android'
OUT.mkdir(parents=True, exist_ok=True)


def run(*argv, env=None):
    return subprocess.run(argv, env=env, check=True, encoding='utf8', stdout=subprocess.PIPE).stdout


def assemble(directory, flavor, signing):
    assert flavor in ('debug', 'demo')
    app = BASE + '.' + flavor
    assets = ROOT / 'dist' / ('rustore-demo' if flavor == 'demo' else 'rustore')
    work = directory / flavor
    for name in ('res/drawable-nodpi', 'gen', 'classes', 'dex'):
        (work / name).mkdir(parents=True)
    shutil.copytree(ROOT / 'android/res/values', work / 'res/values')
    shutil.copyfile(ROOT / 'promo/icon.png', work / 'res/drawable-nodpi/islands.png')
    strings = work / 'res/values/strings.xml'
    strings.write_text(strings.read_text('utf8').replace('Острова гильдий', 'Острова гильдий · ' + flavor),
                       encoding='utf8')
    manifest = work / 'AndroidManifest.xml'
    source = (ROOT / 'android/AndroidManifest.xml').read_text('utf8')
    manifest.write_text(source.replace(BASE + '.debug', app), encoding='utf8')

    aapt2 = TOOLS / 'aapt2.exe'
    run(aapt2, 'compile', '--dir', work / 'res', '-o', work / 'res.zip')
    run(aapt2, 'link', '-I', PLATFORM, '--manifest', manifest, '--custom-package', BASE,
        '--java', work / 'gen', '-A', assets, '-o', work / 'resources.apk', work / 'res.zip')
    run('javac', '--release', '8', '-classpath', PLATFORM, '-encoding', 'UTF-8', '-d', work / 'classes',
        ROOT / 'android/java/IslandsActivity.java', work / 'gen/ru/yuliagrozovenko/guildisles/R.java')
    run('jar', '--create', '--file', work / 'classes.jar', '-C', work / 'classes', '.')
    run('java', '-cp', TOOLS / 'lib/d8.jar', 'com.android.tools.r8.D8', '--min-api', '26',
        '--lib', PLATFORM, '--output', work / 'dex', work / 'classes.jar')
    with ZipFile(work / 'resources.apk') as resources, ZipFile(work / 'base.apk', 'w') as apk:
        for item in resources.infolist():
            apk.writestr(item.filename, resources.read(item), compress_type=item.compress_type)
        apk.write(work / 'dex/classes.dex', 'classes.dex', compress_type=ZIP_DEFLATED)
    run(TOOLS / 'zipalign.exe', '-f', '4', work / 'base.apk', work / 'aligned.apk')
    target = work / ('guild-isles-' + flavor + '.apk')
    signer = TOOLS / 'lib/apksigner.jar'
    run('java', '-jar', signer, 'sign', '--ks', directory / 'local.p12', '--ks-pass', 'env:ALPHA_PASS',
        '--key-pass', 'env:ALPHA_PASS', '--v4-signing-enabled', 'false', '--out', target, work / 'aligned.apk',
        env=signing)
    run('java', '-jar', signer, 'verify', '--verbose', target)
    run(TOOLS / 'zipalign.exe', '-c', '4', target)
    with ZipFile(target) as apk:
        assert apk.testzip() is None and apk.read('classes.dex').startswith(b'dex\n')
        assert [path for path in apk.namelist() if path.startswith('assets/')] == ['assets/index.html']
        assert apk.read('assets/index.html') == (assets / 'index.html').read_bytes()
    info = run(TOOLS / 'aapt.exe', 'dump', 'badging', target)
    for marker in ["package: name='" + app + "' versionCode='1'", "sdkVersion:'26'", "targetSdkVersion:'36'",
                   "launchable-activity: name='" + BASE + ".IslandsActivity'"]:
        if marker not in info:
            raise RuntimeError('Unexpected APK metadata: ' + marker)
    if 'application-debuggable' in info or 'uses-permission' in info:
        raise RuntimeError('Unexpected permissions or debug setting')
    shutil.copyfile(target, OUT / target.name)
    print(hashlib.sha256(target.read_bytes()).hexdigest(), target.name, flush=True)


if __name__ == '__main__':
    with TemporaryDirectory(dir=OUT) as temp:
        directory = Path(temp)
        signing = dict(os.environ, ALPHA_PASS=secrets.token_hex(21))
        run('keytool', '-genkeypair', '-keystore', directory / 'local.p12', '-storetype', 'PKCS12',
            '-storepass:env', 'ALPHA_PASS', '-keypass:env', 'ALPHA_PASS', '-alias', 'alpha',
            '-dname', 'CN=GuildIslesLocalQA', '-validity', '30', '-keyalg', 'RSA', '-keysize', '2048',
            env=signing)
        for flavor in ('debug', 'demo'):
            assemble(directory, flavor, signing)
