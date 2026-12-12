import { createElement, useImperativeHandle, type ReactNode, type Ref } from 'react'
import { FlatList, ScrollView, View } from 'react-native'
import { vi } from 'vitest'

export const snapToIndex = vi.fn()

function Sheet({ ref, children }: { ref?: Ref<unknown>; children?: ReactNode }) {
  useImperativeHandle(ref, () => ({ snapToIndex }))
  return createElement(View, null, children)
}

/** Stands in for the native sheet: always open, with plain lists inside. */
export const bottomSheetMock = {
  default: Sheet,
  BottomSheetFlatList: FlatList,
  BottomSheetScrollView: ScrollView,
}
