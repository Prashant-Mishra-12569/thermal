const { withAndroidManifest, withMainActivity, AndroidConfig } = require('expo/config-plugins')

const SEND = 'android.intent.action.SEND'
const SELECT = 'android.intent.action.PROCESS_TEXT'
const MARK = 'private fun asLink('

const filter = (action, label) => ({
  ...(label ? { $: { 'android:label': label } } : {}),
  action: [{ $: { 'android:name': action } }],
  category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
  data: [{ $: { 'android:mimeType': 'text/plain' } }],
})

const CODE = `
  /**
   * Text that was shared with us, or selected in another app, opens like a link to the Ask screen. The app then
   * needs no native module for it, and it works the same whether the app was open or not.
   */
  private fun asLink(intent: Intent): Intent {
    val text = when (intent.action) {
      Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)
      Intent.ACTION_PROCESS_TEXT -> intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
      else -> null
    } ?: return intent
    val link = Uri.parse("thermal://ask?text=" + Uri.encode(text.take(4000)))
    return Intent(Intent.ACTION_VIEW, link, this, MainActivity::class.java)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(asLink(intent))
  }
`

/** Puts Thermal in Android's share menu, and "Ask the Seekers" in the menu of selected text, in every app. */
module.exports = function withShare(config) {
  config = withAndroidManifest(config, (cfg) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults)
    const others = (activity['intent-filter'] ?? []).filter(
      (f) => !f.action?.some(({ $ }) => [SEND, SELECT].includes($['android:name'])),
    )
    activity['intent-filter'] = [...others, filter(SEND, 'Ask the Seekers'), filter(SELECT, 'Ask the Seekers')]
    return cfg
  })
  return withMainActivity(config, (cfg) => {
    let code = cfg.modResults.contents
    if (code.includes(MARK)) return cfg
    const create = '    super.onCreate(null)\n  }\n'
    if (!code.includes(create) || code.includes('onNewIntent')) {
      throw new Error('with-share: MainActivity has changed, update this plugin')
    }
    code = code.replace(
      'import android.os.Build\n',
      'import android.content.Intent\nimport android.net.Uri\nimport android.os.Build\n',
    )
    // Before anything reads the link the app was opened with.
    code = code.replace(create, `    setIntent(asLink(intent))\n${create}${CODE}`)
    cfg.modResults.contents = code
    return cfg
  })
}
