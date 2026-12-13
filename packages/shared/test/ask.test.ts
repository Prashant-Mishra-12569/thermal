import { describe, expect, it } from 'vitest';
import { cluesToText, findClues, hasClues } from '../src/index';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const PUMP = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr';
const POOL = '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9';

describe('findClues', () => {
  it('finds the address in every kind of link people share', () => {
    for (const text of [
      BONK,
      `buy now!! ${BONK}.`,
      `CA:${BONK}`,
      `https://pump.fun/coin/${BONK}`,
      `pump.fun/${BONK}`,
      `https://birdeye.so/token/${BONK}?chain=solana`,
      `https://birdeye.so/solana/token/${BONK}`,
      `https://jup.ag/swap/SOL-${BONK}`,
      `https://jup.ag/tokens/${BONK}`,
      `https://jup.ag/swap?sell=abc&buy=${BONK}`,
      `https://solscan.io/token/${BONK}#holders`,
      `https://www.geckoterminal.com/solana/pools/${BONK}?utm_source=x`,
      `(https://solscan.io/token/${BONK})`,
    ]) {
      expect(findClues(text).addresses, text).toEqual([BONK]);
    }
  });

  it('keeps DexScreener apart, because it writes addresses in small letters', () => {
    const clues = findClues(`https://dexscreener.com/solana/${POOL.toLowerCase()}`);
    expect(clues).toMatchObject({ dexscreener: [POOL.toLowerCase()], addresses: [] });
  });

  it('reads coin pages, posts and short links, and cleans them up', () => {
    const clues = findClues(
      'look https://x.com/some_one/status/1234567890?s=46&t=abc and https://t.me/s/channel/55 https://t.co/AbC123xyz ' +
        'https://www.coingecko.com/en/coins/bonk?utm=1 https://mobile.twitter.com/a/status/9',
    );
    expect(clues.posts).toEqual(['https://x.com/some_one/status/1234567890', 'https://t.me/channel/55']);
    expect(clues.shortLinks).toEqual(['https://t.co/AbC123xyz']);
    expect(clues.coinIds).toEqual(['bonk']);
  });

  it('reads tickers, but not prices', () => {
    expect(findClues('$BONK to $1 or $5.50? ($wif) US$JUP $TOOLONGTICKERNAME').tickers).toEqual(['BONK', 'WIF']);
  });

  it('survives anything', () => {
    for (const text of ['', '%', 'https://%', 'http://[', '$', 'a'.repeat(50_000), 'https://pump.fun/%E0%A4%A']) {
      expect(() => findClues(text), text.slice(0, 20)).not.toThrow();
    }
    expect(hasClues(findClues('see you at 8, bring cake'))).toBe(false);
    expect(findClues(Array.from({ length: 50 }, (_, i) => BONK.slice(0, -2) + String.fromCharCode(65 + (i % 8)) + '1').join(' ')).addresses.length).toBeLessThanOrEqual(8);
  });

  it('is not fooled by a link that only looks like a known site', () => {
    const clues = findClues('https://x.com.evil.test/a/status/1 https://x.com@evil.test/a/status/1 https://evil.test/x.com/a/status/1');
    expect(clues.posts).toEqual([]);
    expect(clues.shortLinks).toEqual([]);
  });
});

it('sends on only the clues, never the message around them', () => {
  const secret = `Mum, my PIN is 4471. Sell ${PUMP} and $BONK, see https://x.com/a/status/1?s=2`;
  const sent = cluesToText(findClues(secret));
  expect(sent).toBe(`${PUMP} https://x.com/a/status/1 $BONK`);
  expect(findClues(sent)).toEqual(findClues(secret));
});
