/** Number from a number or decimal string; null when missing or not finite. */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Unix seconds from an ISO timestamp. No time zone means UTC. */
export function isoToUnix(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(value);
  const ms = Date.parse(value.includes('T') && !hasZone ? `${value}Z` : value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/** Plain code-unit order, so sorting does not depend on the device locale. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
