set -x
adb install -r apk/app-debug.apk
adb logcat -c
adb shell am start -W -n com.terit.app/.MainActivity
sleep 12
adb exec-out screencap -p > and-1.png
node .github/native-test/android.cjs
adb shell dumpsys activity activities | grep -m4 -i "ResumedActivity" || true
adb shell dumpsys package com.google.android.webview | grep -m1 versionName || true
adb logcat -d | grep -iE "Capacitor|chromium.*(CONSOLE|ERROR)" | sed -E 's/key=[^&" ]*/key=…/Ig' | tail -40 || true
