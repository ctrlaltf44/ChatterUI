const IS_DEV = process.env.APP_VARIANT === 'development'
// CI release builds set these so every build is a newer version for Obtainium.
const BUILD_NUMBER = Number.parseInt(process.env.CHATTERUI_BUILD_NUMBER ?? '', 10)
const BASE_VERSION = '0.9.10'
const VERSION = Number.isSafeInteger(BUILD_NUMBER)
    ? `${BASE_VERSION}-bb.${BUILD_NUMBER}`
    : BASE_VERSION
const VERSION_CODE = Number.isSafeInteger(BUILD_NUMBER) ? 1000 + BUILD_NUMBER : 11

module.exports = {
    expo: {
        name: IS_DEV ? 'ChatterUI (DEV)' : 'ChatterUI',
        newArchEnabled: true,
        slug: 'ChatterUI',
        version: VERSION,
        orientation: 'default',
        icon: './assets/images/icon.png',
        scheme: 'chatterui',
        userInterfaceStyle: 'automatic',
        assetBundlePatterns: ['**/*'],
        ios: {
            icon: {
                dark: './assets/images/ios-dark.png',
                light: './assets/images/ios-light.png',
                tinted: './assets/images/icon.png',
            },
            supportsTablet: true,
            package: IS_DEV ? 'com.BB.chatterui.dev' : 'com.BB.chatterui',
            bundleIdentifier: IS_DEV ? 'com.BB.chatterui.dev' : 'com.BB.chatterui',
        },
        android: {
            versionCode: VERSION_CODE,
            adaptiveIcon: {
                foregroundImage: './assets/images/adaptive-icon-foreground.png',
                backgroundImage: './assets/images//adaptive-icon-background.png',
                monochromeImage: './assets/images/adaptive-icon-foreground.png',
                backgroundColor: '#000',
            },
            edgeToEdgeEnabled: true,
            package: IS_DEV ? 'com.BB.chatterui.dev' : 'com.BB.chatterui',
            userInterfaceStyle: 'dark',
            permissions: [
                'android.permission.FOREGROUND_SERVICE',
                'android.permission.WAKE_LOCK',
                'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
            ],
        },
        web: {
            bundler: 'metro',
            output: 'static',
            favicon: './assets/images/adaptive-icon.png',
        },
        plugins: [
            [
                'expo-asset',
                {
                    assets: ['./assets/models/aibot.raw'],
                },
            ],
            [
                'expo-build-properties',
                {
                    android: {
                        largeHeap: true,
                        // LAN backends (koboldcpp etc.) need plain HTTP; see network_security_config.
                        usesCleartextTraffic: true,
                        enableProguardInReleaseBuilds: true,
                        enableShrinkResourcesInReleaseBuilds: true,
                        useLegacyPackaging: true,
                    },
                },
            ],
            [
                'expo-splash-screen',
                {
                    backgroundColor: '#000000',
                    image: './assets/images/adaptive-icon.png',
                    imageWidth: 200,
                },
            ],
            [
                'expo-notifications',
                {
                    icon: './assets/images/notification.png',
                },
            ],
            [
                './expo-build-plugins/androidattributes.plugin.js',
                {
                    'android:largeHeap': true,
                    'android:allowBackup': false,
                    'android:fullBackupContent': false,
                    'android:killAfterRestore': true,
                },
            ],
            ['@vali98/react-native-process-text', { label: 'Ask In ChatterUi' }],
            [
                'expo-camera',
                {
                    cameraPermission: 'Allow ChatterUI to access your camera',
                },
            ],
            ['expo-sqlite', { withSQLiteVecExtension: true }],
            'expo-localization',
            'expo-secure-store',
            'expo-router',
            'expo-font',
            'expo-image',
            './expo-build-plugins/bgactions.plugin.js',
            './expo-build-plugins/usercert.plugin.js',
            './expo-build-plugins/releasesigning.plugin.js',
        ],
        experiments: {
            typedRoutes: true,
            reactCompiler: true,
        },
        extra: {
            router: {
                origin: false,
            },
            eas: {
                projectId: 'd588a96a-5eb0-457a-85bc-e21acfdc60e9',
            },
        },
    },
}
