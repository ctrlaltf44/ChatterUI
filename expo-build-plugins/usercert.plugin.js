/**
 * Installs the restrictive network security policy. Despite the legacy file
 * name, user-installed certificate authorities are deliberately not trusted.
 */

const { Paths } = require('@expo/config-plugins/build/android')
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins')
const fs = require('fs')
const path = require('path')
const fsPromises = fs.promises

const { getMainApplicationOrThrow } = AndroidConfig.Manifest

const withTrustLocalCerts = (config) => {
    return withAndroidManifest(config, async (config) => {
        config.modResults = await setCustomConfigAsync(config, config.modResults)
        return config
    })
}

async function setCustomConfigAsync(config, androidManifest) {
    const src_file_pat = path.join(
        config.modRequest.projectRoot,
        'assets',
        'xml',
        'network_security_config.xml'
    )
    const res_file_path = path.join(
        await Paths.getResourceFolderAsync(config.modRequest.projectRoot),
        'xml',
        'network_security_config.xml'
    )

    const res_dir = path.resolve(res_file_path, '..')

    if (!fs.existsSync(res_dir)) {
        await fsPromises.mkdir(res_dir, { recursive: true })
    }

    try {
        await fsPromises.copyFile(src_file_pat, res_file_path)
    } catch (e) {
        throw e
    }

    const mainApplication = getMainApplicationOrThrow(androidManifest)
    mainApplication.$['android:networkSecurityConfig'] = '@xml/network_security_config'
    mainApplication.$['android:usesCleartextTraffic'] = 'true'
    mainApplication.$['android:allowBackup'] = 'false'
    mainApplication.$['android:fullBackupContent'] = 'false'
    mainApplication.$['android:killAfterRestore'] = 'true'

    return androidManifest
}

module.exports = withTrustLocalCerts
