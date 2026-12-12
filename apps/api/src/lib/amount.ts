/** Base units to an exact decimal string without trailing zeros: 1500000 with 6 decimals is "1.5". */
export function fromBaseUnits(units: bigint, decimals: number): string {
  const digits = units.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

/** Same, rounded up to `places` decimals. For "you need X more", where rounding down would be wrong. */
export function ceilUnits(units: bigint, decimals: number, places: number): string {
  if (places >= decimals) return fromBaseUnits(units, decimals);
  const step = 10n ** BigInt(decimals - places);
  return fromBaseUnits(((units + step - 1n) / step) * step, decimals);
}
