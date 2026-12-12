import { Segmented } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { useApp } from '@/src/state/app-store'

const WINDOWS = (['1h', '24h', '7d'] as const).map((value) => ({
  value,
  label: value,
  accessibilityLabel: copy.heat.windowLabel[value],
}))

/** How far back the map looks. */
export function WindowPicker() {
  const window = useApp((s) => s.window)
  const setWindow = useApp((s) => s.setWindow)
  return <Segmented onChange={setWindow} options={WINDOWS} value={window} />
}
