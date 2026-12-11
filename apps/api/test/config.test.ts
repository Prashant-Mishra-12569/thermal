import { describe, expect, it } from 'vitest';
import { describeConfig, loadConfig } from '../src/config.js';

describe('config', () => {
  it('applies defaults and treats empty strings as unset', () => {
    const cfg = loadConfig({ PORT: '', DATABASE_URL: '', COINGECKO_API_KEY: '' });
    expect(cfg.PORT).toBe(8787);
    expect(cfg.APP_DOMAIN).toBe('thermal-app.pages.dev');
    expect(cfg.CG_BASE).toBe('https://pro-api.coingecko.com/api/v3');
    expect(cfg.DATABASE_URL).toBeUndefined();
    expect(cfg.COINGECKO_API_KEY).toBeUndefined();
  });

  it('parses PORT', () => {
    expect(loadConfig({ PORT: '3000' }).PORT).toBe(3000);
  });

  it('rejects an invalid PORT without echoing values', () => {
    expect(() => loadConfig({ PORT: 'abc', JWT_SECRET: 'supersecret' })).toThrow(/PORT/);
    try {
      loadConfig({ PORT: '99999', JWT_SECRET: 'supersecret' });
    } catch (err) {
      expect(String(err)).not.toContain('supersecret');
      expect(String(err)).not.toContain('99999');
    }
  });

  it('describeConfig shows presence of secrets, never values', () => {
    const summary = describeConfig(loadConfig({ JWT_SECRET: 'supersecret', HELIUS_RPC_URL: 'https://x/?api-key=k' }));
    expect(summary.JWT_SECRET).toBe(true);
    expect(summary.COINGECKO_API_KEY).toBe(false);
    expect(JSON.stringify(summary)).not.toContain('supersecret');
    expect(JSON.stringify(summary)).not.toContain('api-key');
  });
});
