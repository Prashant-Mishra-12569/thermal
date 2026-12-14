import type { Db } from './types.js';

/** Opening the nearby map counts you there for this long, and turning sharing off closes it for as long. */
export const MAP_PASS = 24 * 3600;

export type MapLock =
  /** Not signed in, a ghost, or no recent check-in. */
  | 'share'
  /** Sharing, but has not opened the map since agreeing to be counted. */
  | 'notice'
  /** Turned sharing off while counted: closed until `until`. */
  | 'paused';

export type MapAccess = { open: true; until: number } | { open: false; reason: MapLock; until: number | null };

interface AccessRow {
  [column: string]: unknown;
  ghost: boolean;
  ghost_at: string | number | null;
  map_pass_at: string | number | null;
  share_off_at: string | number | null;
  checked_in: string | number | null;
}

const num = (v: string | number | null) => (v === null ? null : Number(v));

/** Whether a wallet may see the map and what is bought near anyone. `presentSince`: the oldest check-in that counts. */
export async function getMapAccess(db: Db, wallet: string | undefined, nowSec: number, presentSince: number): Promise<MapAccess> {
  if (!wallet) return { open: false, reason: 'share', until: null };
  const [row] = await db.query<AccessRow>(
    `SELECT u.ghost, u.ghost_at, u.map_pass_at, u.share_off_at, p.updated_at AS checked_in
     FROM users u LEFT JOIN presence p ON p.wallet = u.wallet WHERE u.wallet = $1`,
    [wallet],
  );
  if (!row) return { open: false, reason: 'share', until: null };
  const offAt = num(row.share_off_at);
  if (offAt !== null && offAt > nowSec - MAP_PASS) return { open: false, reason: 'paused', until: offAt + MAP_PASS };
  const checkedIn = num(row.checked_in);
  if (row.ghost || row.ghost_at !== null || checkedIn === null || checkedIn <= presentSince) {
    return { open: false, reason: 'share', until: null };
  }
  const passAt = num(row.map_pass_at);
  if (passAt !== null && passAt > nowSec - MAP_PASS) return { open: true, until: passAt + MAP_PASS };
  return { open: false, reason: 'notice', until: null };
}

/** The user agreed and opened the map: they are counted for the next 24 hours, from now. */
export async function openMap(db: Db, wallet: string, nowSec: number, presentSince: number): Promise<MapAccess> {
  const access = await getMapAccess(db, wallet, nowSec, presentSince);
  if (!access.open && access.reason !== 'notice') return access;
  await db.query('UPDATE users SET map_pass_at = $2 WHERE wallet = $1', [wallet, nowSec]);
  return { open: true, until: nowSec + MAP_PASS };
}

/** Ghost mode that was asked for while counted starts once the 24 hours are over. */
export async function finishGhosts(db: Db, nowSec: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE users SET ghost = TRUE, ghost_at = NULL
       WHERE ghost_at IS NOT NULL AND (map_pass_at IS NULL OR map_pass_at <= $1)`,
      [nowSec - MAP_PASS],
    );
    await tx.query('DELETE FROM presence p USING users u WHERE p.wallet = u.wallet AND u.ghost = TRUE');
  });
}
