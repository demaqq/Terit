# Runs inside the Android emulator job: install the emulator-test APK and run the persona tests.
set -x
adb install -r apk-emu/app-debug.apk
adb logcat -c
(adb logcat -v time > test-out/android-logcat-full.txt 2>&1 &)
timeout 40m node .github/app-test/run.cjs android
echo "----- device state -----"; adb devices; free -m; uptime
echo "----- logcat (app, WebView, crashes) -----"
grep -iE "has died|FATAL|Fatal signal|WATCHDOG KILLING|ANR in|lowmemorykiller.*Kill|Start proc.*terit|Force stopping|backtrace|Abort message|system_server|AndroidRuntime: (Shutting|FATAL)|zygote.*died|Restarting" test-out/android-logcat-full.txt | sed -E 's/key=[^&" ]*/key=…/Ig' | head -80 | cut -c1-300 || true
