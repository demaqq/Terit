set -x
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.terit.app/.MainActivity
sleep 12
timeout 90 node .github/native-test/android.cjs
adb shell dumpsys activity activities | grep -m3 -i "ResumedActivity" || true
adb logcat -d | grep -iE "Credential|GoogleSignIn|FATAL|AndroidRuntime" | tail -30 || true
adb uninstall com.terit.app; adb install android/app/build/outputs/apk/release/app-release.apk
adb logcat -c; adb shell am start -W -n com.terit.app/.MainActivity; sleep 10; adb exec-out screencap -p > and-release.png
echo "RELEASE RUNNING $(adb shell pidof com.terit.app)"; adb logcat -d | grep -E "FATAL|AndroidRuntime" | head || true
