import { describe, expect, it } from 'vitest'
import { readRoomCode, showRoomCode } from './code'

describe('readRoomCode', () => {
  it('reads codes the way people type them, and our own links', () => {
    for (const text of [
      'ABC234',
      ' abc-234 ',
      'abc 234',
      'https://getthermal.pages.dev/r/ABC234',
      'https://getthermal.pages.dev/r/abc234/?utm=x',
      'thermal://r/ABC234',
      'thermal:///r/ABC234',
    ]) {
      expect(readRoomCode(text), text).toBe('ABC234')
    }
  })

  it('refuses everything else, also other sites', () => {
    for (const text of [
      undefined,
      ['ABC234'],
      '',
      'ABC23',
      'ABC2345',
      'ABCO10',
      'https://evil.test/r/ABC234',
      'https://getthermal.pages.dev.evil.test/r/ABC234',
      'http://getthermal.pages.dev/r/ABC234',
      'https://getthermal.pages.dev/privacy',
    ]) {
      expect(readRoomCode(text), String(text)).toBeNull()
    }
  })

  it('shows it in two groups', () => expect(showRoomCode('ABC234')).toBe('ABC 234'))
})
