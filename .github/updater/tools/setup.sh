#!/usr/bin/env bash
set -euo pipefail
cd "$RUNNER_TEMP"
echo "JAVA_HOME=$JAVA_HOME_21_X64" >> "$GITHUB_ENV"
echo "$JAVA_HOME_21_X64/bin" >> "$GITHUB_PATH"
curl --fail --silent --show-error --retry 3 --max-time 60 -o protoc https://repo.maven.apache.org/maven2/com/google/protobuf/protoc/4.33.5/protoc-4.33.5-linux-x86_64.exe
curl --fail --silent --show-error --retry 3 --max-time 60 -o apksig.jar https://dl.google.com/dl/android/maven2/com/android/tools/build/apksig/9.5.3/apksig-9.5.3.jar
echo "e8d496f7dacade5bf42a11f4fbeb61e9bdfddd494fd292f5f1881ddc169e69cf  protoc" | sha256sum -c -
echo "7ae2e5980c77d853e3513074ee7c822bbdcdcde1668889d17faa7fe8bc8aa821  apksig.jar" | sha256sum -c -
chmod u+x protoc
aapt=$(find "$ANDROID_HOME/build-tools" -name aapt2 -type f | sort -V | tail -1)
test -x "$aapt"
echo "AAPT=$aapt" >> "$GITHUB_ENV"
echo "PROTOC=$RUNNER_TEMP/protoc" >> "$GITHUB_ENV"
echo "APK_SIGNER=$RUNNER_TEMP/apksig.jar" >> "$GITHUB_ENV"
