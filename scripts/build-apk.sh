#!/usr/bin/env bash
# Build the signed Android APK and publish it as frontend/public/quraan.apk.
# The APK carries the site and the API so it works offline (see MainActivity).
# Bump versionCode in android/app/build.gradle for each release, so phones accept it as an update.
set -euo pipefail
cd "$(dirname "$0")/../android"
# on a Mac both come from Homebrew; elsewhere set JAVA_HOME (JDK 17) and ANDROID_HOME (the SDK with its cmdline-tools)
if command -v brew >/dev/null; then
  JAVA_HOME="${JAVA_HOME:-$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home}"
  ANDROID_HOME="${ANDROID_HOME:-$(brew --prefix)/share/android-commandlinetools}"
fi
export JAVA_HOME="${JAVA_HOME:?set it to a JDK 17}"
export ANDROID_HOME="${ANDROID_HOME:?set it to the Android SDK}"
export PATH="$JAVA_HOME/bin:$PATH:$ANDROID_HOME/cmdline-tools/latest/bin"
for tool in sdkmanager gradle go npm; do
  command -v "$tool" >/dev/null || { echo "build-apk: $tool is not installed or not on PATH" >&2; exit 1; }
done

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

# offline copy: the site (without the APK itself) and the Go API built for the phone's CPUs
(cd ../frontend && npm run build >/dev/null)
rm -rf app/src/main/assets/web app/src/main/jniLibs
mkdir -p app/src/main/assets/web
cp -R ../frontend/dist/. app/src/main/assets/web/
rm -rf app/src/main/assets/web/quraan.apk app/src/main/assets/web/about/mushaf app/src/main/assets/web/voice # the pictures of the site are not for the app, and the speech model is downloaded on demand, as in the browser
# the 1441 print's page fonts and the two books of public/books stay in it: a phone reads with them from the first opening
for abi in arm64-v8a:arm64 armeabi-v7a:arm; do
  mkdir -p "app/src/main/jniLibs/${abi%%:*}"
  (cd .. && CGO_ENABLED=0 GOOS=linux GOARCH="${abi##*:}" GOARM=7 go build -trimpath -ldflags="-s -w" \
    -o "android/app/src/main/jniLibs/${abi%%:*}/libquraanapi.so" ./backend/offline)
done
[ -f app/src/main/assets/tafsir-16.json ] || (cd .. && node scripts/fetch-tafsir.mjs 16)

gradle --no-daemon -q assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../frontend/public/quraan.apk
# the site's update notice only offers a version that this file says is really published, and the download page shows its name and size
code=$(sed -n 's/.*versionCode \([0-9]*\).*/\1/p' app/build.gradle)
name=$(sed -n "s/.*versionName '\(.*\)'.*/\1/p" app/build.gradle)
printf '{"version":%s,"name":"%s","size":%s}\n' "$code" "$name" "$(wc -c < ../frontend/public/quraan.apk | tr -d ' ')" > ../frontend/public/quraan-apk.json
ls -la ../frontend/public/quraan.apk
