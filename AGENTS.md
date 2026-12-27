# ChatterUI Build Notes

- For local phone builds, prioritize build speed over APK size.
- Build only ARM64 and limit load: `nice -n 10 ./android/gradlew -p android :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=4 --no-parallel`.
- Keep the project's normal release minification/resource settings; disabling them caused UI and navigation regressions.
- Preserve Gradle/Metro caches and use incremental builds.
- Never run `expo prebuild --clean` unless a native configuration change actually requires regenerating the Android project.
- Install without clearing app data: `adb install -r android/app/build/outputs/apk/release/app-release.apk`.
- Stop Gradle afterward if memory pressure matters: `./android/gradlew -p android --stop`.
