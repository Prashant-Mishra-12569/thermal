const { withGradleProperties } = require('expo/config-plugins')

/**
 * Sets values in android/gradle.properties, so they survive a clean prebuild.
 * cmakeObjectPathMax=0 lets CMake shorten long object paths: the SDK's ninja fails above 260 characters on Windows.
 */
module.exports = function withCustomGradleProperties(config, properties) {
  return withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(properties)) {
      cfg.modResults = cfg.modResults.filter((item) => !(item.type === 'property' && item.key === key))
      cfg.modResults.push({ type: 'property', key, value: String(value) })
    }
    return cfg
  })
}
