import { describe, expect, it } from 'vitest'
import { formatAmount, formatUsd, parseUsd } from './amount'

describe('parseUsd', () => {
  it.each([
    ['1', 1],
    ['10', 10],
    [' 7.50 ', 7.5],
    ['7,5', 7.5],
    ['12.', 12],
    ['$15', 15],
    ['007', 7],
    ['100', 100],
    ['99.99', 99.99],
  ])('reads "%s" as %d', (text, usd) => {
    expect(parseUsd(text)).toEqual({ usd })
  })

  it.each([
    ['', 'empty'],
    ['$', 'empty'],
    ['.', 'invalid'],
    ['1,000', 'invalid'],
    ['1.234', 'invalid'],
    ['1.2.3', 'invalid'],
    ['-5', 'invalid'],
    ['1e2', 'invalid'],
    ['ten', 'invalid'],
    ['0', 'tooSmall'],
    ['0.99', 'tooSmall'],
    ['.5', 'tooSmall'],
    ['100.01', 'tooLarge'],
    ['9999999', 'tooLarge'],
  ])('refuses "%s" as %s', (text, error) => {
    expect(parseUsd(text)).toEqual({ usd: null, error })
  })
})

it('writes dollars the way people do', () => {
  expect([5, 7.5, 12.34].map(formatUsd)).toEqual(['$5', '$7.50', '$12.34'])
})

it.each([
  ['1234.56789', '1,234.56'],
  ['1234567', '1,234,567'],
  ['999.999', '999.99'],
  ['11.87', '11.87'],
  ['1.23456789', '1.2345'],
  ['0.00001234567', '0.00001234'],
  ['0.0199999', '0.01999'],
  ['1.5000', '1.5'],
  ['10.00001', '10'],
  ['0', '0'],
  ['0.000', '0'],
])('shows %s as %s, never more than there is', (exact, shown) => {
  expect(formatAmount(exact)).toBe(shown)
})
