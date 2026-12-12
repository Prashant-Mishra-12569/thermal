import type { Context } from 'hono';
import type { z } from 'zod';
import { ApiError } from './errors.js';

/** Parse and validate a JSON body. Zod errors become a 400 in the app error handler. */
export async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch (err) {
    if (err instanceof SyntaxError) throw new ApiError(400, 'BAD_REQUEST', 'Body must be valid JSON');
    throw err;
  }
  return schema.parse(raw);
}
