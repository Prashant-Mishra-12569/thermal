import { createElement, useImperativeHandle, type ReactNode, type Ref } from 'react'
import { View } from 'react-native'
import { vi } from 'vitest'

/** What the app asked of the map, in order. */
export const camera = { jumpTo: vi.fn(), flyTo: vi.fn(), easeTo: vi.fn() }
export const clearAmbientCache = vi.fn(async () => undefined)

interface Props {
  children?: ReactNode
  id?: string
}

/** Stands in for the native map: every part is a plain view that keeps its props. */
export const mapMock = {
  Map: ({ children, ...props }: Props) => createElement(View, { testID: 'map', ...props }, children),
  GeoJSONSource: ({ children, id, ...props }: Props) =>
    createElement(View, { testID: `source-${id}`, ...props }, children),
  Layer: ({ id, ...props }: Props) => createElement(View, { testID: `layer-${id}`, ...props }),
  Camera: ({ ref, ...props }: Props & { ref?: Ref<unknown> }) => {
    useImperativeHandle(ref, () => camera)
    return createElement(View, { testID: 'camera', ...props })
  },
  OfflineManager: { clearAmbientCache },
}
