const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins')

const ACTION = 'android.nfc.action.NDEF_DISCOVERED'

/**
 * Opens the app when someone taps an NFC sticker that holds a room link. Android reads the sticker and hands us the
 * link, so the app needs no NFC permission and no NFC library.
 */
module.exports = function withNfcRooms(config, { host, pathPrefix }) {
  return withAndroidManifest(config, (cfg) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults)
    const others = (activity['intent-filter'] ?? []).filter(
      (filter) => !filter.action?.some(({ $ }) => $['android:name'] === ACTION),
    )
    activity['intent-filter'] = [
      ...others,
      {
        action: [{ $: { 'android:name': ACTION } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:scheme': 'https', 'android:host': host, 'android:pathPrefix': pathPrefix } }],
      },
    ]
    return cfg
  })
}
