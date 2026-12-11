import { existsSync } from 'node:fs';

/** Load .env for local dev if present. Real environment variables take precedence. */
export function loadDotEnv(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}
