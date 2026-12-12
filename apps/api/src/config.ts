import { z } from 'zod';

export const DEFAULT_APP_DOMAIN = 'thermal-app.pages.dev';

// Empty strings (e.g. copied from .env.example) count as unset.
const optionalString = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().optional(),
);

const withDefault = (fallback: string) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().default(fallback));

const schema = z.object({
  PORT: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.coerce.number().int().min(1).max(65535).default(8787),
  ),
  DATABASE_URL: optionalString,
  APP_DOMAIN: withDefault(DEFAULT_APP_DOMAIN),
  CG_BASE: withDefault('https://pro-api.coingecko.com/api/v3'),
  COINGECKO_API_KEY: optionalString,
  JUPITER_API_KEY: optionalString,
  HELIUS_RPC_URL: optionalString,
  JWT_SECRET: optionalString,
  EXPO_ACCESS_TOKEN: optionalString,
});

export type Config = z.infer<typeof schema>;

const SECRET_KEYS = [
  'DATABASE_URL',
  'COINGECKO_API_KEY',
  'JUPITER_API_KEY',
  'HELIUS_RPC_URL',
  'JWT_SECRET',
  'EXPO_ACCESS_TOKEN',
] as const;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Report only which keys are invalid, never their values.
    const keys = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ');
    throw new Error(`Invalid configuration: ${keys}`);
  }
  return parsed.data;
}

/** Safe summary for startup logs: which secrets are set, not what they are. */
export function describeConfig(config: Config): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {
    port: config.PORT,
    appDomain: config.APP_DOMAIN,
    cgBase: config.CG_BASE,
  };
  for (const key of SECRET_KEYS) out[key] = config[key] !== undefined;
  return out;
}
