import { z } from 'zod';

// Lenient on purpose: unknown fields pass, and a bad field becomes null
// so one odd value never hides the rest of the response.
const text = z.string().nullish().catch(null);
const numeric = z.union([z.string(), z.number()]).nullish().catch(null);
const flag = z.union([z.boolean(), z.string()]).nullish().catch(null);

export const tokenInfoSchema = z.looseObject({
  address: text,
  name: text,
  symbol: text,
  decimals: z.number().nullish().catch(null),
  image_url: text,
  is_honeypot: flag,
  mint_authority: flag,
  freeze_authority: flag,
  gt_score: numeric,
  developer_holding_percentage: numeric,
  holders: z
    .looseObject({
      count: numeric,
      distribution_percentage: z.looseObject({ top_10: numeric }).nullish().catch(null),
    })
    .nullish()
    .catch(null),
});

export const poolSchema = z.looseObject({
  address: text,
  name: text,
  reserve_in_usd: numeric,
  pool_created_at: text,
});

export const topHolderSchema = z.looseObject({
  rank: z.number().nullish().catch(null),
  address: text,
  /** "LP" marks a trading pool. Most accounts have none. */
  label: text,
  percentage: numeric,
});

export const liquidityEventSchema = z.looseObject({
  kind: text,
  block_timestamp: text,
  volume_in_usd: numeric,
});

export const walletTradeSchema = z.looseObject({
  tx_hash: text,
  block_timestamp: text,
  pool_address: text,
  kind: text,
  from_token_address: text,
  to_token_address: text,
  from_token_amount: numeric,
  to_token_amount: numeric,
  price_to_in_usd: numeric,
  volume_in_usd: numeric,
  is_anomalous: z.boolean().nullish().catch(null),
});

const item = <T extends z.ZodType>(attributes: T) => z.looseObject({ attributes });
const pageMeta = z.looseObject({ next_cursor: text }).nullish().catch(null);

export const tokenInfoResponseSchema = z.looseObject({ data: item(tokenInfoSchema) });
export const poolResponseSchema = z.looseObject({ data: item(poolSchema) });
export const topHoldersResponseSchema = z.looseObject({
  data: item(z.looseObject({ holders: z.array(topHolderSchema) })),
});
export const liquidityEventsResponseSchema = z.looseObject({
  data: z.array(item(liquidityEventSchema)),
  meta: pageMeta,
});
export const walletTradesResponseSchema = z.looseObject({
  data: z.array(item(walletTradeSchema)),
  meta: pageMeta,
});

export type TokenInfo = z.infer<typeof tokenInfoSchema>;
export type Pool = z.infer<typeof poolSchema>;
export type TopHolder = z.infer<typeof topHolderSchema>;
export type LiquidityEvent = z.infer<typeof liquidityEventSchema>;
export type WalletTrade = z.infer<typeof walletTradeSchema>;
