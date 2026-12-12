import { COPY } from './copy';
import { SOL_DECIMALS } from './mints';
import { toNumber } from './parse';

type Numeric = number | string | null | undefined;

// No Intl here: output must be the same on Node and Hermes.

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Drops trailing zeros but keeps at least `min` decimals. */
function trimZeros(fixed: string, min = 0): string {
  const [whole = '0', fraction = ''] = fixed.split('.');
  let end = fraction.length;
  while (end > min && fraction[end - 1] === '0') end--;
  return end > 0 ? `${whole}.${fraction.slice(0, end)}` : whole;
}

/** "$1,234.56", "$0.1234", "$0.00001234". Never uses exponent form. */
export function formatPrice(value: Numeric): string {
  const n = toNumber(value);
  if (n === null || n < 0) return COPY.noValue;
  if (n === 0) return '$0';
  if (n >= 1e15) return compactUsd(n);
  if (n < 1e-15) return '<$0.000000000000001';
  if (n >= 1) {
    const [whole = '0', cents = '00'] = n.toFixed(2).split('.');
    return `$${groupThousands(whole)}.${cents}`;
  }
  if (n >= 0.01) return `$${trimZeros(n.toFixed(4), 2)}`;
  // Four significant digits for tiny prices.
  return `$${trimZeros(n.toFixed(3 - Math.floor(Math.log10(n))), 2)}`;
}

/** Value is in percentage points: 12.34 gives "12.3%". `signed` adds "+" to gains. */
export function formatPct(value: Numeric, options: { signed?: boolean } = {}): string {
  const n = toNumber(value);
  if (n === null) return COPY.noValue;
  const abs = Math.abs(n);
  if (abs === 0) return '0%';
  const sign = n < 0 ? '-' : options.signed ? '+' : '';
  if (abs < 0.05) return '<0.1%';
  return `${sign}${groupThousands(trimZeros(abs.toFixed(abs >= 100 ? 0 : 1)))}%`;
}

const UNITS = ['', 'k', 'M', 'B', 'T'];

/** "999", "1.2k", "12k", "3.4M". One decimal below ten units. */
export function compactCount(value: Numeric): string {
  const n = toNumber(value);
  if (n === null) return COPY.noValue;
  let unit = 0;
  let abs = Math.abs(n);
  const rounded = () =>
    unit > 0 && abs < 9.95 ? Math.round(abs * 10) / 10 : Math.round(abs);
  while (rounded() >= 1000 && unit < UNITS.length - 1) {
    abs /= 1000;
    unit++;
  }
  const shown = rounded();
  return shown === 0 ? '0' : `${n < 0 ? '-' : ''}${shown}${UNITS[unit]}`;
}

/** "$12k", "$1.2M". */
export function compactUsd(value: Numeric): string {
  const n = toNumber(value);
  if (n === null || n < 0) return COPY.noValue;
  return `$${compactCount(n)}`;
}

/** "4 min ago", "5 hours ago". Both arguments are unix seconds. */
export function timeAgo(now: number, ts: number): string {
  const sec = Math.max(0, Math.floor(now - ts));
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86400) return plural(Math.floor(sec / 3600), 'hour');
  const days = Math.floor(sec / 86400);
  if (days < 30) return plural(days, 'day');
  if (days < 365) return plural(Math.min(11, Math.floor(days / 30)), 'month');
  return plural(Math.floor(days / 365), 'year');
}

/** Built from text: some bundlers rewrite `**` to Math.pow, which breaks bigint. */
function powerOfTen(n: number): bigint {
  return BigInt(`1${'0'.repeat(n)}`);
}

/** Lamports to "1.25 SOL", up to 4 decimals. */
export function formatSol(lamports: bigint | number): string {
  const value = BigInt(lamports);
  if (value === 0n) return '0 SOL';
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const step = powerOfTen(SOL_DECIMALS - 4);
  if (abs < step) return '<0.0001 SOL';
  const rounded = (abs + step / 2n) / step;
  const whole = groupThousands((rounded / 10000n).toString());
  const fraction = (rounded % 10000n).toString().padStart(4, '0');
  return `${sign}${trimZeros(`${whole}.${fraction}`)} SOL`;
}

/** Exact decimal as digits / 10^scale. */
function parseDecimal(value: number | string): { digits: bigint; scale: number } {
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d{1,3}))?$/i.exec(String(value).trim());
  if (!match) throw new RangeError('Expected a decimal number, 0 or more');
  const [, whole = '', fraction = '', exponent = '0'] = match;
  const digits = BigInt(whole + fraction);
  const scale = fraction.length - Number(exponent);
  return scale < 0 ? { digits: digits * powerOfTen(-scale), scale: 0 } : { digits, scale };
}

/** Dollars to token base units, rounded down so it never spends more than asked. */
export function usdToBaseUnits(
  usd: number | string,
  priceUsd: number | string,
  decimals: number,
): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new RangeError('Decimals must be a whole number from 0 to 18');
  }
  const amount = parseDecimal(usd);
  const price = parseDecimal(priceUsd);
  if (price.digits === 0n) throw new RangeError('Price must be more than 0');
  return (
    (amount.digits * powerOfTen(decimals + price.scale)) / (price.digits * powerOfTen(amount.scale))
  );
}

/** "So11…1112". */
export function truncateAddress(address: string): string {
  return address.length <= 9 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}
