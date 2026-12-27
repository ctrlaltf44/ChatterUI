/**
 * Signs release builds with a private keystore when these env vars are set:
 *   CHATTERUI_KEYSTORE           absolute path to the .jks file
 *   CHATTERUI_KEYSTORE_PASSWORD  store and key password
 *   CHATTERUI_KEY_ALIAS          key alias (default: chatterui)
 * Without them, release builds keep the debug key so local builds still work.
 */

const { withAppBuildGradle } = require('expo/config-plugins')

const MARKER = '// chatterui-release-signing'

const signingBlock = `
        release {
            ${MARKER}
            if (System.getenv('CHATTERUI_KEYSTORE')) {
                storeFile file(System.getenv('CHATTERUI_KEYSTORE'))
                storePassword System.getenv('CHATTERUI_KEYSTORE_PASSWORD')
                keyAlias System.getenv('CHATTERUI_KEY_ALIAS') ?: 'chatterui'
                keyPassword System.getenv('CHATTERUI_KEYSTORE_PASSWORD')
            }
        }`

const applySigning = (gradle) => {
    if (gradle.includes(MARKER)) return gradle

    const debugConfig = /(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/
    if (!debugConfig.test(gradle)) throw new Error('releasesigning: signingConfigs.debug not found')
    gradle = gradle.replace(debugConfig, `$1${signingBlock}`)

    const releaseType =
        /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/
    if (!releaseType.test(gradle))
        throw new Error('releasesigning: release signingConfig not found')
    return gradle.replace(
        releaseType,
        "$1signingConfig System.getenv('CHATTERUI_KEYSTORE') ? signingConfigs.release : signingConfigs.debug"
    )
}

module.exports = (config) =>
    withAppBuildGradle(config, (config) => {
        config.modResults.contents = applySigning(config.modResults.contents)
        return config
    })

module.exports.applySigning = applySigning
