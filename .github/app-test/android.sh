# Runs inside the Android emulator job: install the emulator-test APK and run the persona tests.
set -x
adb install -r apk-emu/app-debug.apk
adb logcat -c
node .github/app-test/run.cjs android
adb logcat -d | grep -iE "Capacitor|chromium.*(CONSOLE|ERROR)|AndroidRuntime" | sed -E 's/key=[^&" ]*/key=…/Ig' | tail -80 > test-out/android-logcat.txt || true
