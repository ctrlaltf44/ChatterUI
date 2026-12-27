# ChatterUI

ChatterUI is a native mobile frontend for chatting with characters and assistants through remote LLM APIs. This fork is remote-only: on-device model inference and text-to-speech are not included.

> **Note:** This is a personal fork that split from upstream [Vali-98/ChatterUI](https://github.com/Vali-98/ChatterUI) in April 2026 (`839dab2`). It is not kept in sync and will likely stay behind upstream. The database schema, folder layout, lorebooks and macros differ, so upstream releases and backups are not interchangeable with this build. Selected upstream ideas may be ported by hand.

## Releases

Signed arm64 APKs are published on this repo's [releases page](https://github.com/ctrlaltf44/ChatterUI/releases). To get updates with [Obtainium](https://github.com/ImranR98/Obtainium), add `https://github.com/ctrlaltf44/ChatterUI` as an app. Builds use the app ID `com.BB.chatterui`, so they install alongside official ChatterUI.

Signing certificate SHA-256:
`90:66:E2:10:47:FF:D7:35:FD:15:FE:08:E4:63:72:8B:89:87:55:E3:0D:B4:61:AB:2D:3B:6B:D3:7B:95:C9:15`

To publish a build, run the **Release APK** workflow from the Actions tab.

## Features

-   Connect to commercial, self-hosted, and generic remote APIs.
-   Chat with characters using Character Card v2.
-   Create and manage multiple chats per character.
-   Customize sampler fields and instruct formatting.
-   Define providers with custom API templates.

## Installation

Download the latest Android APK from the [releases page](https://github.com/ctrlaltf44/ChatterUI/releases/latest).

iOS builds are not currently provided.

## Supported APIs

### Open-source backends

-   koboldcpp
-   text-generation-webui
-   Ollama

### Hosted providers

-   OpenAI
-   Claude (including proxy support)
-   Cohere
-   OpenRouter
-   Mancer
-   AI Horde

### Generic backends

-   Text Completions-compatible APIs
-   Chat Completions-compatible APIs

Providers such as Groq or Infermatic can be used when they expose compatible endpoints. Missing providers can be configured with ChatterUI's [custom API template system](https://github.com/Vali-98/ChatterUI/discussions/126).

## Development

### Requirements

-   Node.js 20.19.4 (the exact version in `.nvmrc` and `.node-version`; the supported range is recorded in `package.json`)
-   npm 10.9.2 (the exact version in the `packageManager` field)
-   Java 17 or 21
-   Android Studio and the Android SDK

Install the exact locked dependency set and start an Android development build:

```sh
git clone https://github.com/ctrlaltf44/ChatterUI.git
cd ChatterUI
npm ci
npm run dev:android
```

### Verification

Run the same fail-closed checks used by pull-request CI:

```sh
npm run verify
```

Individual checks are available as `npm test`, `npm run typecheck`, `npm run lint`, `npm run format-check`, `npm run doctor`, and `npm run version-check`. The version check also verifies the Node pins, npm pin, lockfile/app version, and that Android's `versionCode` is a positive integer. Increment `android.versionCode` in `app.config.js` for every Android store release; it is independent of the user-visible semantic version.

Production installs may use `npm ci --omit=dev`: `patch-package` is a runtime dependency because the postinstall step must still apply the checked-in patches.

### Local Android APK

1. Copy `eas.json.example` to `eas.json`.
2. Set `ANDROID_SDK_ROOT` in `eas.json` to the Android SDK directory.
3. Install the EAS CLI if needed, then build:

```sh
npm ci
npx eas-cli build --platform android --local
```
