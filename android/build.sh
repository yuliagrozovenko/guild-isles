#!/usr/bin/env bash
# Локальная CLI-сборка: Android SDK 36.0.0, JDK 21, Linux.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
SDK=${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Android SDK is required}}
export PATH="$SDK/build-tools/36.0.0:$PATH"
JAR="$SDK/platforms/android-36/android.jar"
test -f "$JAR"
OUT=dist/android
mkdir -p "$OUT"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
base=ru.yuliagrozovenko.guildisles
mode=${1:-alpha}
if [[ "$mode" == alpha ]]; then
  export ALPHA_PASS=$(openssl rand -hex 21)
  keytool -genkeypair -keystore "$work/local.p12" -storetype PKCS12 \
    -storepass:env ALPHA_PASS -keypass:env ALPHA_PASS -alias alpha -dname CN=GuildIslesLocalQA \
    -validity 30 -keyalg RSA -keysize 2048 >/dev/null
  builds=(debug demo)
elif [[ "$mode" == unsigned ]]; then
  [[ ${RUSTORE_APPLICATION_ID:-} == "$base" && ${RUSTORE_VERSION_CODE:-} =~ ^[1-9][0-9]{0,8}$ ]] || {
    echo 'Confirm the app ID and next version code before building an unsigned candidate.' >&2
    exit 2
  }
  builds=(unsigned)
else
  exit 2
fi
for flavor in "${builds[@]}"; do
  dir="$work/$flavor"
  mkdir -p "$dir"/{res/drawable-nodpi,gen,classes,dex}
  cp -r android/res/values "$dir/res/"
  cp promo/icon.png "$dir/res/drawable-nodpi/islands.png"
  app="$base.$flavor"
  assets=dist/rustore
  code=1
  if [[ "$flavor" == unsigned ]]; then
    app=$base
    code=$RUSTORE_VERSION_CODE
  else
    sed -i "s|Острова гильдий|Острова гильдий · $flavor|" "$dir/res/values/strings.xml"
    if [[ "$flavor" == demo ]]; then assets=dist/rustore-demo; fi
  fi
  sed -e "s|$base.debug|$app|" -e "s|versionCode=\"1\"|versionCode=\"$code\"|" \
    android/AndroidManifest.xml > "$dir/AndroidManifest.xml"
  aapt2 compile --dir "$dir/res" -o "$dir/res.zip"
  aapt2 link -I "$JAR" --manifest "$dir/AndroidManifest.xml" --custom-package "$base" \
    --java "$dir/gen" -A "$assets" -o "$dir/base.apk" "$dir/res.zip"
  javac -source 8 -target 8 -classpath "$JAR" -encoding UTF-8 -d "$dir/classes" \
    android/java/IslandsActivity.java "$dir/gen/ru/yuliagrozovenko/guildisles/R.java"
  jar --create --file "$dir/classes.jar" -C "$dir/classes" .
  d8 --min-api 26 --lib "$JAR" --output "$dir/dex" "$dir/classes.jar"
  zip -qj "$dir/base.apk" "$dir/dex/classes.dex"
  zipalign -f 4 "$dir/base.apk" "$dir/aligned.apk"
  apk="$OUT/guild-isles-$flavor.apk"
  if [[ "$flavor" == unsigned ]]; then
    cp "$dir/aligned.apk" "$apk"
  else
    apksigner sign --ks "$work/local.p12" --ks-pass env:ALPHA_PASS --key-pass env:ALPHA_PASS \
      --v4-signing-enabled false --out "$apk" "$dir/aligned.apk"
    apksigner verify --verbose "$apk"
  fi
  zipalign -c 4 "$apk"
  unzip -tq "$apk"
  unzip -p "$apk" assets/index.html | cmp - "$assets/index.html"
  test "$(unzip -Z1 "$apk" 'assets/*')" = assets/index.html
  aapt dump badging "$apk" > "$dir/manifest.txt"
  grep -F "package: name='$app' versionCode='$code'" "$dir/manifest.txt"
  grep -F "sdkVersion:'26'" "$dir/manifest.txt"
  grep -F "targetSdkVersion:'36'" "$dir/manifest.txt"
  grep -F "launchable-activity: name='$base.IslandsActivity'" "$dir/manifest.txt"
  if grep -Eq '^uses-permission|^application-debuggable' "$dir/manifest.txt"; then exit 1; fi
  sha256sum "$apk"
done
