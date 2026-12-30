# Runs inside the Android emulator job: install the emulator-test APK and run the persona tests.
set -x
adb install -r apk-emu/app-debug.apk
adb logcat -c
timeout 40m node .github/app-test/run.cjs android
adb logcat -d | grep -iE "Capacitor|chromium|AndroidRuntime|FATAL|terit" | sed -E 's/key=[^&" ]*/key=…/Ig' | tail -150 > test-out/android-logcat.txt || true
echo "----- logcat (last lines) -----"; tail -80 test-out/android-logcat.txt | cut -c1-300 || true
