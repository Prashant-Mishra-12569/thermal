/** What in a shared text could lead to a coin. Pure text work: nothing is looked up here. */
export interface AskClues {
  /** Could be a token, a pool or somebody's wallet. Only a lookup can tell. */
  addresses: string[];
  /** DexScreener writes pool addresses in small letters, so they need its own lookup. */
  dexscreener: string[];
  /** CoinGecko's own id, like "bonk", from a coin page. */
  coinIds: string[];
  /** Public posts that may name a coin. */
  posts: string[];
  /** Short links inside posts. */
  shortLinks: string[];
  /** "$BONK" without the dollar sign. Anyone can copy a name, so these come last. */
  tickers: string[];
}

const MAX_TEXT = 4000;
const MAX_EACH = 8;

const BASE58 = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
const LINK = /https?:\/\/[^\s<>"']+|\b(?:pump\.fun|dexscreener\.com|birdeye\.so|jup\.ag|solscan\.io|t\.co|x\.com|t\.me)\/[^\s<>"']+/gi;
const TICKER = /(?:^|[\s([{"'“,])\$([A-Za-z][A-Za-z0-9]{1,11})(?![\w.])/g;
const POST_ON_X = /^(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter)\.com$/;

const first = (items: Iterable<string>): string[] => [...new Set(items)].slice(0, MAX_EACH);

function parse(link: string): URL | null {
  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

export function findClues(input: string): AskClues {
  const text = input.slice(0, MAX_TEXT);
  const dexscreener: string[] = [];
  const coinIds: string[] = [];
  const posts: string[] = [];
  const shortLinks: string[] = [];

  const rest = text.replace(LINK, (link) => {
    const url = parse(link.replace(/[).,!?]+$/, ''));
    if (!url) return ' ';
    const host = url.hostname.toLowerCase();
    const path = url.pathname;
    const xPost = POST_ON_X.test(host) && /^\/(\w{1,15})\/status\/(\d{1,20})/.exec(path);
    const telegram = /^(?:www\.)?(?:t|telegram)\.me$/.test(host) && /^\/(?:s\/)?(\w{4,32})\/(\d{1,10})/.exec(path);
    const dex = host.endsWith('dexscreener.com') && /^\/solana\/([a-z0-9]{32,44})/i.exec(path);
    const coin = host.endsWith('coingecko.com') && /\/coins\/([a-z0-9][a-z0-9-]{0,80})/.exec(path);
    if (xPost) posts.push(`https://x.com/${xPost[1]}/status/${xPost[2]}`);
    else if (telegram) posts.push(`https://t.me/${telegram[1]}/${telegram[2]}`);
    else if (dex) dexscreener.push(dex[1]!);
    else if (coin) coinIds.push(coin[1]!);
    else if (host === 't.co' && /^\/\w{4,20}$/.test(path)) shortLinks.push(`https://t.co${path}`);
    // Left in place, so everything stays in the order it was written.
    else return ` ${(decoded(path + url.search).match(BASE58) ?? []).join(' ')} `;
    return ' ';
  });
  const tickers = [...rest.matchAll(TICKER)].map((m) => m[1]!.toUpperCase());

  return {
    addresses: first(rest.match(BASE58) ?? []),
    dexscreener: first(dexscreener),
    coinIds: first(coinIds),
    posts: first(posts).slice(0, 2),
    shortLinks: first(shortLinks).slice(0, 3),
    tickers: first(tickers).slice(0, 3),
  };
}

/** As it is when it was not encoded properly. */
function decoded(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export const hasClues = (clues: AskClues): boolean => Object.values(clues).some((list) => list.length > 0);

/**
 * The same clues as short text. The phone sends this and not what was shared: a message can hold private things
 * next to a coin, and they are nobody's business.
 */
export function cluesToText({ addresses, dexscreener, coinIds, posts, shortLinks, tickers }: AskClues): string {
  return [
    ...addresses,
    ...dexscreener.map((a) => `https://dexscreener.com/solana/${a}`),
    ...coinIds.map((id) => `https://www.coingecko.com/en/coins/${id}`),
    ...posts,
    ...shortLinks,
    ...tickers.map((t) => `$${t}`),
  ].join(' ');
}
