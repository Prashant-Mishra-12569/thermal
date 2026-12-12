const { withAppBuildGradle } = require('expo/config-plugins')

const DEBUG_SIGNED = /(release \{[^}]*?)signingConfig signingConfigs\.debug/

/**
 * Signs release builds with our own key. THERMAL_KEYSTORE_PROPERTIES points to a file outside the repo with
 * storeFile, storePassword, keyAlias and keyPassword. Without it, release builds use the debug key.
 */
module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents
    if (gradle.includes('THERMAL_KEYSTORE_PROPERTIES')) return cfg
    if (!DEBUG_SIGNED.test(gradle) || !gradle.includes('    signingConfigs {\n')) {
      throw new Error('with-release-signing: build.gradle has changed, update this plugin')
    }
    gradle = gradle.replace(
      '    signingConfigs {\n',
      `    def releaseKeyFile = System.getenv('THERMAL_KEYSTORE_PROPERTIES')
    signingConfigs {
        if (releaseKeyFile) {
            release {
                def key = new Properties()
                file(releaseKeyFile).withInputStream { key.load(it) }
                storeFile file(key['storeFile'])
                storePassword key['storePassword']
                keyAlias key['keyAlias']
                keyPassword key['keyPassword']
            }
        }
`,
    )
    cfg.modResults.contents = gradle.replace(
      DEBUG_SIGNED,
      '$1signingConfig releaseKeyFile ? signingConfigs.release : signingConfigs.debug',
    )
    return cfg
  })
}
