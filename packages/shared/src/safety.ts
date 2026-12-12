import { COPY } from './copy';
import { compactUsd, timeAgo } from './format';
import { isoToUnix, toNumber } from './parse';
import type { LiquidityEvent, Pool, TokenInfo, TopHolder } from './schemas';

export type Verdict = 'healthy' | 'careful' | 'red';
export type CheckLevel = 'ok' | 'warn' | 'risk';

export const SAFETY_CHECK_IDS = [
  'honeypot',
  'mint_authority',
  'freeze_authority',
  'top_holders',
  'liquidity',
  'pool_age',
  'gt_score',
  'liquidity_pull',
  'creator_share',
  'unusual_trading',
] as const;
export type SafetyCheckId = (typeof SAFETY_CHECK_IDS)[number];

export interface SafetyCheck {
  id: SafetyCheckId;
  level: CheckLevel;
  text: string;
}

export interface SafetyCard {
  verdict: Verdict;
  verdictLabel: string;
  checks: SafetyCheck[];
  /** True when at least one check had no data and was left out. */
  someUnavailable: boolean;
}

/** Pass null for any part that failed to load. */
export interface SafetyInput {
  /** Unix seconds. */
  now: number;
  tokenInfo?: TokenInfo | null;
  /** Used only when token info has no top_10 share. */
  topHolders?: readonly TopHolder[] | null;
  /** The token's main pool. */
  pool?: Pool | null;
  /** Events of the main pool covering the last 24 h. An empty list means none happened. */
  liquidityEvents?: readonly LiquidityEvent[] | null;
  /** Counts from a trade sample that includes anomalous rows. */
  trades?: { total: number; anomalous: number } | null;
}

type Result = Omit<SafetyCheck, 'id'> | null;
type Maybe<T> = T | null | undefined;

const ok = (text: string): Result => ({ level: 'ok', text });
const warn = (text: string): Result => ({ level: 'warn', text });
const risk = (text: string): Result => ({ level: 'risk', text });

const DAY = 86400;
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** "no" means not set; "yes" or an address means set. Anything else is unknown. */
function authorityState(value: unknown): 'none' | 'set' | 'unknown' {
  if (value === null || value === undefined) return 'unknown';
  const v = String(value).trim();
  if (/^(no|none|false)$/i.test(v)) return 'none';
  if (/^(yes|true)$/i.test(v) || ADDRESS.test(v)) return 'set';
  return 'unknown';
}

/** A number that is 0 or more, else null. */
function positive(value: unknown): number | null {
  const n = toNumber(value);
  return n === null || n < 0 ? null : n;
}

function wholePct(value: number): string {
  if (value > 0 && value < 1) return 'less than 1%';
  return `${Math.round(Math.min(100, value))}%`;
}

function checkHoneypot(info: Maybe<TokenInfo>): Result {
  const value = info?.is_honeypot;
  if (value === null || value === undefined) return null;
  const v = String(value).trim().toLowerCase();
  if (v === 'true' || v === 'yes') return risk(COPY.safety.honeypot);
  if (v === 'false' || v === 'no') return ok(COPY.safety.canSell);
  return warn(COPY.safety.sellUnknown);
}

function checkMint(info: Maybe<TokenInfo>): Result {
  const state = authorityState(info?.mint_authority);
  if (state === 'unknown') return null;
  return state === 'none' ? ok(COPY.safety.mintLocked) : warn(COPY.safety.mintOpen);
}

function checkFreeze(info: Maybe<TokenInfo>): Result {
  const state = authorityState(info?.freeze_authority);
  if (state === 'unknown') return null;
  return state === 'none' ? ok(COPY.safety.freezeNone) : risk(COPY.safety.freezeOpen);
}

function topTenShare(info: Maybe<TokenInfo>, holders: SafetyInput['topHolders']): number | null {
  const direct = positive(info?.holders?.distribution_percentage?.top_10);
  if (direct !== null) return direct;
  if (!holders || holders.length === 0) return null;
  const shares: number[] = [];
  for (const holder of holders) {
    const share = positive(holder.percentage);
    // A gap would make the total look safer than it is.
    if (share === null) return null;
    shares.push(share);
  }
  return shares
    .sort((a, b) => b - a)
    .slice(0, 10)
    .reduce((sum, s) => sum + s, 0);
}

function checkHolders(share: number | null): Result {
  if (share === null) return null;
  const text = COPY.safety.topHolders(wholePct(share));
  return share > 60 ? risk(text) : share >= 30 ? warn(text) : ok(text);
}

function checkLiquidity(pool: Maybe<Pool>): Result {
  const reserve = positive(pool?.reserve_in_usd);
  if (reserve === null) return null;
  const usd = compactUsd(reserve);
  if (reserve < 50_000) return risk(COPY.safety.liquidityLow(usd));
  return reserve <= 250_000 ? warn(COPY.safety.liquidity(usd)) : ok(COPY.safety.liquidity(usd));
}

function checkAge(pool: Maybe<Pool>, now: number): Result {
  const created = isoToUnix(pool?.pool_created_at);
  if (created === null) return null;
  const age = now - created;
  const text = COPY.safety.age(timeAgo(now, created));
  return age < DAY ? risk(text) : age <= 7 * DAY ? warn(text) : ok(text);
}

function checkScore(info: Maybe<TokenInfo>): Result {
  const score = positive(info?.gt_score);
  if (score === null) return null;
  // Rounded down so the number shown always matches the level.
  const text = COPY.safety.gtScore(Math.floor(score));
  return score < 40 ? risk(text) : score < 70 ? warn(text) : ok(text);
}

/** Biggest single removal in 24 h, as a share of the pool before that removal. */
function checkPull(events: SafetyInput['liquidityEvents'], pool: Maybe<Pool>, now: number): Result {
  const reserve = positive(pool?.reserve_in_usd);
  if (!events || reserve === null) return null;
  let biggest = 0;
  let incomplete = false;
  for (const event of events) {
    const kind = event.kind?.toLowerCase();
    const ts = isoToUnix(event.block_timestamp);
    if (kind === 'add' || (ts !== null && ts <= now - DAY)) continue;
    const removed = positive(event.volume_in_usd);
    if (kind !== 'remove' || ts === null || removed === null) incomplete = true;
    else if (removed > 0) biggest = Math.max(biggest, removed / (reserve + removed));
  }
  if (biggest > 0.5) return risk(COPY.safety.pullBig);
  // An unreadable event could be a bigger pull, so do not guess.
  if (incomplete) return null;
  return biggest > 0.2 ? warn(COPY.safety.pullSome) : ok(COPY.safety.pullNone);
}

function checkCreator(info: Maybe<TokenInfo>): Result {
  const share = positive(info?.developer_holding_percentage);
  if (share === null) return null;
  const text = COPY.safety.creatorShare(wholePct(share));
  return share > 15 ? risk(text) : share >= 5 ? warn(text) : ok(text);
}

function checkTrading(trades: SafetyInput['trades']): Result {
  const total = positive(trades?.total);
  const anomalous = positive(trades?.anomalous);
  if (total === null || anomalous === null || total === 0) return null;
  const pct = (anomalous * 100) / total;
  if (pct > 30) return risk(COPY.safety.tradingUnusual);
  return pct >= 10 ? warn(COPY.safety.tradingSomeUnusual) : ok(COPY.safety.tradingNormal);
}

/** Any red is "red"; two or more amber is "careful". No data at all is never called healthy. */
export function verdictFor(checks: readonly Pick<SafetyCheck, 'level'>[]): Verdict {
  if (checks.some((c) => c.level === 'risk')) return 'red';
  const ambers = checks.filter((c) => c.level === 'warn').length;
  return ambers >= 2 || checks.length === 0 ? 'careful' : 'healthy';
}

export function buildSafetyCard(input: SafetyInput): SafetyCard {
  const { now, tokenInfo, topHolders, pool, liquidityEvents, trades } = input;
  const results: Record<SafetyCheckId, Result> = {
    honeypot: checkHoneypot(tokenInfo),
    mint_authority: checkMint(tokenInfo),
    freeze_authority: checkFreeze(tokenInfo),
    top_holders: checkHolders(topTenShare(tokenInfo, topHolders)),
    liquidity: checkLiquidity(pool),
    pool_age: checkAge(pool, now),
    gt_score: checkScore(tokenInfo),
    liquidity_pull: checkPull(liquidityEvents, pool, now),
    creator_share: checkCreator(tokenInfo),
    unusual_trading: checkTrading(trades),
  };

  const checks: SafetyCheck[] = [];
  for (const id of SAFETY_CHECK_IDS) {
    const result = results[id];
    if (result) checks.push({ id, ...result });
  }
  const verdict = verdictFor(checks);
  return {
    verdict,
    verdictLabel: COPY.verdict[verdict],
    checks,
    someUnavailable: checks.length < SAFETY_CHECK_IDS.length,
  };
}

export interface BuyGuard {
  holdMs: 800 | 2000;
  /** Replaces the normal "Hold to buy" label when set. */
  buttonLabel: string | null;
  /** Shown above the button when set. */
  warning: string | null;
}

export function buyGuard(verdict: Verdict): BuyGuard {
  return verdict === 'red'
    ? { holdMs: 2000, buttonLabel: COPY.buy.anyway, warning: COPY.buy.redWarning }
    : { holdMs: 800, buttonLabel: null, warning: null };
}
