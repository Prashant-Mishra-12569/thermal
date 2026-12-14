import { finishGhosts } from '../db/map.js';
import type { Db } from '../db/types.js';

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Drop what is no longer needed: check-ins after 24 h, trades after 8 days, rooms 7 days after they end. */
export async function deleteOldData(db: Db, nowSec: number): Promise<void> {
  await finishGhosts(db, nowSec);
  await db.query('DELETE FROM presence WHERE updated_at <= $1', [nowSec - DAY]);
  await db.query('DELETE FROM trades WHERE block_ts <= $1', [nowSec - 8 * DAY]);
  await db.query('DELETE FROM pulse_trades WHERE block_ts <= $1', [nowSec - 8 * DAY]);
  await db.query('DELETE FROM sells WHERE block_ts <= $1', [nowSec - 8 * DAY]);
  await db.query('DELETE FROM pulse_sells WHERE block_ts <= $1', [nowSec - 8 * DAY]);
  await db.query('DELETE FROM holdings WHERE checked_at <= $1', [nowSec - DAY]);
  await db.query('DELETE FROM rooms WHERE ends_at <= $1', [nowSec - 7 * DAY]);
}
