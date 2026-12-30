# Runs inside the Android emulator job: install the emulator-test APK and run the persona tests.
set -x
adb install -r apk-emu/app-debug.apk
adb logcat -c
(adb logcat -v time > test-out/android-logcat-full.txt 2>&1 &)
timeout 40m node .github/app-test/run.cjs android
echo "----- device state -----"; adb devices; free -m; uptime
echo "----- logcat (app, WebView, crashes) -----"
grep -iE "Capacitor|chromium|AndroidRuntime|FATAL|terit|lowmemory|ANR|watchdog" test-out/android-logcat-full.txt | sed -E 's/key=[^&" ]*/key=…/Ig' | tail -120 | cut -c1-300 || true
