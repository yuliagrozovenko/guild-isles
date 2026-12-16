#!/usr/bin/env bash
# Ни пользовательских телефонов, ни постоянных AVD. Только наш временный эмулятор CI.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_AVD_HOME=$(mktemp -d "$RUNNER_TEMP/guild-avd.XXXXXX")
mkdir -p dist/android/emulator
echo no | avdmanager create avd -n guildQA -k 'system-images;android-35;google_apis;x86_64' -d pixel_5
emulator -avd guildQA -port 5564 -no-boot-anim -no-window -no-audio -no-snapshot -gpu swiftshader_indirect \
  >dist/android/emulator/boot.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
export ANDROID_SERIAL=emulator-5564
timeout 240s adb wait-for-device
for attempt in {1..120}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
  sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
[[ "$(adb emu avd name | head -n1 | tr -d '\r')" == guildQA ]]
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb shell svc data disable
adb shell settings get global airplane_mode_on | grep -q '^1'
python3 android/device-smoke.py
