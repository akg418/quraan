#!/usr/bin/env bash
# Build the signed Android APK and publish it as frontend/public/quraan.apk.
# Bump versionCode in android/app/build.gradle for each release, so phones accept it as an update.
set -euo pipefail
cd "$(dirname "$0")/../android"
export JAVA_HOME="${JAVA_HOME:-$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$(brew --prefix)/share/android-commandlinetools}"
export PATH="$JAVA_HOME/bin:$PATH"

# SDK pieces the build needs (no-ops once installed)
yes | sdkmanager --sdk_root="$ANDROID_HOME" --licenses >/dev/null || true
sdkmanager --sdk_root="$ANDROID_HOME" "platforms;android-36" "build-tools;36.0.0" "platform-tools" >/dev/null
echo "sdk.dir=$ANDROID_HOME" > local.properties

# signing key: made once, then reused for every update (keep a backup!)
if [ ! -f release.keystore ]; then
  pass=$(openssl rand -hex 16)
  keytool -genkeypair -keystore release.keystore -storetype PKCS12 -alias quraan -keyalg RSA -keysize 4096 \
    -validity 36500 -storepass "$pass" -keypass "$pass" -dname "CN=Quraan, O=Quraan, C=EG"
  printf 'storeFile=release.keystore\nalias=quraan\npassword=%s\n' "$pass" > keystore.properties
  echo "Created android/release.keystore — back it up together with android/keystore.properties."
fi

gradle --no-daemon -q assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../frontend/public/quraan.apk
ls -la ../frontend/public/quraan.apk
