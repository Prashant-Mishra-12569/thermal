import type { BuyEvent, ScopeWallet, Tier } from '@thermal/shared';
import type { Db } from './types.js';

export interface RoomRow {
  id: string;
  code: string;
  name: string;
  endsAt: number;
  /** Everyone who joined, whether they count in the heat or not. */
  members: number;
  /** The asking wallet is in it. */
  joined: boolean;
  /** The asking wallet made it. */
  host: boolean;
}

type RawRoom = {
  id: string;
  code: string;
  name: string | null;
  ends_at: string | number | null;
  members: number;
  joined: boolean;
  host: boolean;
};

const toRoom = (r: RawRoom): RoomRow => ({
  id: r.id,
  code: r.code,
  name: r.name ?? '',
  endsAt: Number(r.ends_at ?? 0),
  members: r.members,
  joined: r.joined,
  host: r.host,
});

/** $1 is the asking wallet. */
const SELECT_ROOM = `
  SELECT r.id, r.code, r.name, r.ends_at,
    (SELECT count(*)::int FROM room_members m WHERE m.room_id = r.id) AS members,
    EXISTS (SELECT 1 FROM room_members m WHERE m.room_id = r.id AND m.wallet = $1) AS joined,
    r.created_by IS NOT DISTINCT FROM $1 AS host
  FROM rooms r`;

export async function findRoom(db: Db, wallet: string, by: { code: string } | { id: string }): Promise<RoomRow | undefined> {
  const [column, value] = 'code' in by ? ['code', by.code] : ['id', by.id];
  const [row] = await db.query<RawRoom>(`${SELECT_ROOM} WHERE r.${column} = $2`, [wallet, value]);
  return row && toRoom(row);
}

/** The room this wallet is in, if it has not ended. */
export async function currentRoom(db: Db, wallet: string, nowSec: number): Promise<RoomRow | undefined> {
  const [row] = await db.query<RawRoom>(
    `${SELECT_ROOM} JOIN room_members me ON me.room_id = r.id AND me.wallet = $1
     WHERE r.ends_at > $2 ORDER BY me.joined_at DESC LIMIT 1`,
    [wallet, nowSec],
  );
  return row && toRoom(row);
}

/** False when the code is taken. */
export async function createRoom(
  db: Db,
  r: { id: string; code: string; name: string; wallet: string; endsAt: number; nowSec: number },
): Promise<boolean> {
  const rows = await db.query(
    `INSERT INTO rooms (id, code, name, created_by, ends_at, created_at) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (code) DO NOTHING RETURNING id`,
    [r.id, r.code, r.name, r.wallet, r.endsAt, r.nowSec],
  );
  return rows.length > 0;
}

/**
 * People are in one room at a time, so this leaves any other room. Also marks the user active, so their
 * trades are read. `limit` is the most people a room can hold.
 */
export async function joinRoom(
  db: Db,
  { wallet, roomId, limit, nowSec }: { wallet: string; roomId: string; limit: number; nowSec: number },
): Promise<'joined' | 'full' | 'no_user' | 'no_room'> {
  return db.transaction(async (tx) => {
    // Both rows are locked, so two people cannot take the last place and the user cannot be deleted meanwhile.
    const user = await tx.query('UPDATE users SET last_active = GREATEST(last_active, $2) WHERE wallet = $1 RETURNING wallet', [
      wallet,
      nowSec,
    ]);
    if (!user.length) return 'no_user';
    const room = await tx.query('SELECT id FROM rooms WHERE id = $1 AND ends_at > $2 FOR UPDATE', [roomId, nowSec]);
    if (!room.length) return 'no_room';
    const [others] = await tx.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM room_members WHERE room_id = $1 AND wallet <> $2',
      [roomId, wallet],
    );
    if ((others?.n ?? 0) >= limit) return 'full';
    await tx.query('DELETE FROM room_members WHERE wallet = $1 AND room_id <> $2', [wallet, roomId]);
    await tx.query(
      'INSERT INTO room_members (room_id, wallet, joined_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [roomId, wallet, nowSec],
    );
    return 'joined';
  });
}

export async function leaveRoom(db: Db, wallet: string, roomId: string): Promise<void> {
  await db.query('DELETE FROM room_members WHERE room_id = $1 AND wallet = $2', [roomId, wallet]);
}

export interface RoomPeople {
  wallets: ScopeWallet[];
  buys: BuyEvent[];
}

/**
 * Members who count, wherever they are, and what they bought after `since`. Not ghosts, not explorers.
 * Holds wallet ids: never put it in a response.
 */
export async function loadRoomPeople(db: Db, roomId: string, since: number): Promise<RoomPeople> {
  const counted = `FROM room_members m JOIN users u ON u.wallet = m.wallet
    WHERE m.room_id = $1 AND u.ghost = FALSE AND u.tier <> 'explorer'`;
  const [wallets, buys] = await Promise.all([
    db.query<{ wallet: string; tier: Tier }>(`SELECT u.wallet, u.tier ${counted}`, [roomId]),
    db.query<{ wallet: string; token_mint: string; block_ts: string | number }>(
      `SELECT wallet, token_mint, block_ts FROM trades
       WHERE block_ts > $2 AND wallet IN (SELECT u.wallet ${counted})`,
      [roomId, since],
    ),
  ]);
  return {
    wallets: wallets.map(({ wallet, tier }) => ({ wallet, tier })),
    buys: buys.map((b) => ({ wallet: b.wallet, mint: b.token_mint, ts: Number(b.block_ts) })),
  };
}
