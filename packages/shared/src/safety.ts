import { COPY } from './copy';
import { compactUsd, formatPct, timeAgo } from './format';
import { isoToUnix, toNumber } from './parse';
import type { LiquidityEvent, Pool, TokenInfo } from './schemas';

export type Verdict = 'healthy' | 'careful' | 'red';
export type CheckLevel = 'ok' | 'warn' | 'risk';

export const SAFETY_CHECK_IDS = [
  'honeypot',
  'mint_authority',
  'freeze_authority',
  'top_holders',
  'liquidity',
  'pool_age',
  'price_move',
  'gt_score',
  'liquidity_pull',
  'creator_share',
  'unusual_trading',
] as const;
export type SafetyCheckId = (typeof SAFETY_CHECK_IDS)[number];

/** Without these, a card with only green lines would promise more than was checked. */
const NEEDED_FOR_HEALTHY: readonly SafetyCheckId[] = ['mint_authority', 'freeze_authority', 'top_holders', 'liquidity'];

export interface SafetyCheck {
  id: SafetyCheckId;
  level: CheckLevel;
  /** The finding as a full sentence. */
  text: string;
  /** The same as a short question and answer, for a list. */
  label: string;
  value: string;
  /** Why it matters. Null when it is fine. */
  why: string | null;
}

export interface SafetyCard {
  verdict: Verdict;
  verdictLabel: string;
  checks: SafetyCheck[];
  /** True when at least one check had no data and was left out. */
  someUnavailable: boolean;
}

/** Who owns the ten largest accounts, in percent of the supply. */
export interface HolderSplit {
  /** Ordinary wallets, opened with a private key. Exchanges are in here too. */
  wallets: number;
  /** Accounts run by a program: staking, locked supply, shared team vaults. Trading pools are left out. */
  vaults: number;
}

/** What the token's own settings allow. */
export interface TokenPowers {
  /** It cannot be sent, or new accounts start frozen. */
  untradeable: boolean;
  /** Someone can move or burn tokens out of any wallet. */
  canTakeBack: boolean;
  /** Custom code runs on every transfer. */
  transferHook: boolean;
  /** Percent taken from every transfer. */
  transferFeePct: number;
}

/** A live price for selling a little of the token right now. */
export type TestSale = { usd: number; backUsd: number } | 'no_route';

/** Pass null for any part that failed to load. */
export interface SafetyInput {
  /** Unix seconds. */
  now: number;
  tokenInfo?: TokenInfo | null;
  holders?: HolderSplit | null;
  powers?: TokenPowers | null;
  sale?: TestSale | null;
  /** Percent; 12.3 means +12.3%. */
  change24h?: number | null;
  /** The token's main pool. */
  pool?: Pool | null;
  /** Events of the main pool covering the last 24 h. An empty list means none happened. */
  liquidityEvents?: readonly LiquidityEvent[] | null;
  /** Counts from a trade sample that includes anomalous rows. */
  trades?: { total: number; anomalous: number } | null;
}

type Result = Pick<SafetyCheck, 'level' | 'text' | 'value'> | null;
type Maybe<T> = T | null | undefined;

const ok = (text: string, value: string): Result => ({ level: 'ok', text, value });
const warn = (text: string, value: string): Result => ({ level: 'warn', text, value });
const risk = (text: string, value: string): Result => ({ level: 'risk', text, value });
const { safety, answer } = COPY;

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

const dollars = (value: number) => `$${value.toFixed(2).replace('.00', '')}`;

/**
 * CoinGecko says "unknown" for practically every Solana token (212 of 217 checked on 12 Dec 2026), so this
 * also looks at what the token itself allows and at a live price for selling.
 */
function checkSelling({ tokenInfo, powers, sale }: SafetyInput): Result {
  const listed = String(tokenInfo?.is_honeypot ?? '').trim().toLowerCase();
  if (listed === 'true' || listed === 'yes') return risk(safety.honeypot, answer.blocked);
  if (powers?.untradeable) return risk(safety.untradeable, answer.blocked);
  if (powers?.canTakeBack) return risk(safety.canTakeBack, answer.canTakeBack);
  const fee = wholePct(powers?.transferFeePct ?? 0);
  if (powers && powers.transferFeePct >= 10) return risk(safety.transferFee(fee), answer.fee(fee));
  if (sale === 'no_route') return warn(safety.noBuyer, answer.noBuyer);

  const back = sale && sale.usd > 0 ? (sale.backUsd / sale.usd) * 100 : null;
  const text = sale && back !== null ? [dollars(sale.usd), dollars(sale.backUsd)] as const : null;
  if (text && back! < 70) return risk(safety.sellLoses(...text), answer.back(text[1]));
  if (powers?.transferHook) return warn(safety.transferHook, answer.extraCode);
  if (powers && powers.transferFeePct >= 1) return warn(safety.transferFee(fee), answer.fee(fee));
  // Needs both: a price alone does not show what the token's settings allow.
  if (text && powers) return (back! < 90 ? warn : ok)(safety.testSale(...text), answer.back(text[1]));
  return listed === 'false' || listed === 'no' ? ok(safety.canSell, answer.works) : null;
}

function checkMint(info: Maybe<TokenInfo>): Result {
  const state = authorityState(info?.mint_authority);
  if (state === 'unknown') return null;
  return state === 'none' ? ok(safety.mintLocked, answer.no) : warn(safety.mintOpen, answer.yes);
}

function checkFreeze(info: Maybe<TokenInfo>): Result {
  const state = authorityState(info?.freeze_authority);
  if (state === 'unknown') return null;
  return state === 'none' ? ok(safety.freezeNone, answer.no) : risk(safety.freezeOpen, answer.yes);
}

/** Old and deep enough that a few big wallets are a smaller danger. */
function isEstablished(pool: Maybe<Pool>, now: number): boolean {
  const created = isoToUnix(pool?.pool_created_at);
  return created !== null && now - created > 30 * DAY && (positive(pool?.reserve_in_usd) ?? 0) > 250_000;
}

/**
 * Judged by ordinary wallets. The plain top-10 share put 38 of 60 established Solana tokens over 60%, mostly
 * because of staking and locked supply. Vaults are still named, because a team may control them.
 */
function checkHolders(holders: Maybe<HolderSplit>, established: boolean): Result {
  const wallets = positive(holders?.wallets);
  const vaults = positive(holders?.vaults);
  if (wallets === null || vaults === null) return null;
  const held = wholePct(wallets);
  const text = vaults >= 5 ? safety.holderSplit(held, wholePct(vaults)) : safety.topHolders(held);
  const value = vaults >= 5 ? answer.holderSplit(held, wholePct(vaults)) : held;
  if (wallets > 60) return (established ? warn : risk)(text, value);
  return (wallets >= 30 || vaults > 50 ? warn : ok)(text, value);
}

function checkLiquidity(pool: Maybe<Pool>): Result {
  const reserve = positive(pool?.reserve_in_usd);
  if (reserve === null) return null;
  const usd = compactUsd(reserve);
  if (reserve < 50_000) return risk(safety.liquidityLow(usd), usd);
  return (reserve <= 250_000 ? warn : ok)(safety.liquidity(usd), usd);
}

function checkAge(pool: Maybe<Pool>, now: number): Result {
  const created = isoToUnix(pool?.pool_created_at);
  if (created === null) return null;
  const age = now - created;
  const ago = timeAgo(now, created);
  return (age < DAY ? risk : age <= 7 * DAY ? warn : ok)(safety.age(ago), ago);
}

/** Doubled, halved or worse within a day. */
function checkMove(change24h: Maybe<number>): Result {
  if (change24h === null || change24h === undefined || !Number.isFinite(change24h)) return null;
  const pct = `${Math.round(Math.abs(change24h))}%`;
  const value = formatPct(change24h, { signed: true });
  if (change24h <= -80) return risk(safety.fell(pct), value);
  if (change24h <= -50) return warn(safety.fell(pct), value);
  return change24h >= 100 ? warn(safety.jumped(pct), value) : ok(safety.steady, value);
}

function checkScore(info: Maybe<TokenInfo>): Result {
  const score = positive(info?.gt_score);
  if (score === null) return null;
  // Rounded down so the number shown always matches the level.
  const shown = Math.floor(score);
  return (score < 40 ? risk : score < 70 ? warn : ok)(safety.gtScore(shown), answer.score(shown));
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
  const value = wholePct(biggest * 100);
  if (biggest > 0.5) return risk(safety.pullBig, value);
  // An unreadable event could be a bigger pull, so do not guess.
  if (incomplete) return null;
  return biggest > 0.2 ? warn(safety.pullSome, value) : ok(safety.pullNone, answer.noPull);
}

function checkCreator(info: Maybe<TokenInfo>): Result {
  const share = positive(info?.developer_holding_percentage);
  if (share === null) return null;
  const pct = wholePct(share);
  return (share > 15 ? risk : share >= 5 ? warn : ok)(safety.creatorShare(pct), pct);
}

function checkTrading(trades: SafetyInput['trades']): Result {
  const total = positive(trades?.total);
  const anomalous = positive(trades?.anomalous);
  if (total === null || anomalous === null || total === 0) return null;
  const pct = (anomalous * 100) / total;
  const value = wholePct(pct);
  if (pct > 30) return risk(safety.tradingUnusual, value);
  return pct >= 10 ? warn(safety.tradingSomeUnusual, value) : ok(safety.tradingNormal, value);
}

/**
 * Any red is "red"; two or more amber is "careful". A token that doubled or halved today is never "healthy",
 * however good the rest looks. Nor is one that could not be checked at all.
 */
export function verdictFor(checks: readonly (Pick<SafetyCheck, 'level'> & { id?: SafetyCheckId })[]): Verdict {
  if (checks.some((c) => c.level === 'risk')) return 'red';
  const ambers = checks.filter((c) => c.level === 'warn');
  const wild = ambers.some((c) => c.id === 'price_move');
  return ambers.length >= 2 || wild || checks.length === 0 ? 'careful' : 'healthy';
}

export function buildSafetyCard(input: SafetyInput): SafetyCard {
  const { now, tokenInfo, holders, pool, liquidityEvents, trades, change24h } = input;
  const results: Record<SafetyCheckId, Result> = {
    honeypot: checkSelling(input),
    mint_authority: checkMint(tokenInfo),
    freeze_authority: checkFreeze(tokenInfo),
    top_holders: checkHolders(holders, isEstablished(pool, now)),
    liquidity: checkLiquidity(pool),
    pool_age: checkAge(pool, now),
    price_move: checkMove(change24h),
    gt_score: checkScore(tokenInfo),
    liquidity_pull: checkPull(liquidityEvents, pool, now),
    creator_share: checkCreator(tokenInfo),
    unusual_trading: checkTrading(trades),
  };

  const checks: SafetyCheck[] = [];
  for (const id of SAFETY_CHECK_IDS) {
    const result = results[id];
    if (result) checks.push({ id, ...result, label: COPY.label[id], why: result.level === 'ok' ? null : COPY.why[id] });
  }
  const complete = NEEDED_FOR_HEALTHY.every((id) => results[id]);
  // Ten accounts with most of the supply decide the price between them, locked or not.
  const concentrated = (holders?.wallets ?? 0) + (holders?.vaults ?? 0) > 75;
  const judged = verdictFor(checks);
  const verdict = judged === 'healthy' && (!complete || concentrated) ? 'careful' : judged;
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
