import type { Logger } from '../../src/lib/logger.js';

/** Logger that keeps every line as JSON text. */
export function captureLogger(): { logger: Logger; text: () => string } {
  const lines: string[] = [];
  const push = (msg: string, fields?: Record<string, unknown>) => void lines.push(JSON.stringify({ msg, ...fields }));
  return { logger: { info: push, warn: push, error: push }, text: () => lines.join('\n') };
}
