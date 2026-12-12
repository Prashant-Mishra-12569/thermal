const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
config.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

// Pure logic shared with the API. It uses this app's packages, so nothing is bundled twice.
config.watchFolders = [path.join(__dirname, '../../packages/shared/src')]
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')]

module.exports = config
