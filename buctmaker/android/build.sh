#!/bin/sh
set -eu
: "${ANDROID_SDK_ROOT:?Set ANDROID_SDK_ROOT to an Android SDK with Platform 35 and Build Tools 35.0.0}"
T="$ANDROID_SDK_ROOT/build-tools/35.0.0"
PLATFORM="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
buildjava(){ javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$PLATFORM" "$@"; }
mkdir -p out/test out/classes out/dex dist
python3 app/make-icon.py
buildjava -d out/test app/src/com/pkusi/buctmaker/Scope.java app/ScopeTest.java
java -cp out/test com.pkusi.buctmaker.ScopeTest
"$T/aapt2" compile --dir app/res -o out/res.zip
"$T/aapt2" link -o out/shell.apk -I "$PLATFORM" --manifest app/AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 35 out/res.zip
buildjava -d out/classes app/src/com/pkusi/buctmaker/*.java
"$T/d8" --release --min-api 26 --lib "$PLATFORM" --output out/dex out/classes/com/pkusi/buctmaker/*.class
(cd out/dex; zip -q -X -0 ../shell.apk classes.dex)
"$T/zipalign" -f -P 16 4 out/shell.apk out/ready.apk
if [ -n "${BUCT_SIGN_KEYSTORE:-}" ]; then
 : "${BUCT_SIGN_PASSWORD_FILE:?Set BUCT_SIGN_PASSWORD_FILE to an external private file}"
 "$T/apksigner" sign --ks "$BUCT_SIGN_KEYSTORE" --ks-key-alias "${BUCT_SIGN_KEY_ALIAS:-buctmaker}" --ks-pass "file:$BUCT_SIGN_PASSWORD_FILE" --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled true --out dist/buctmaker-android.apk out/ready.apk
 "$T/apksigner" verify --verbose dist/buctmaker-android.apk
else
 cp out/ready.apk dist/buctmaker-unsigned.apk
 printf '%s\n' 'Unsigned APK generated; it cannot install until release-signed.'
fi
