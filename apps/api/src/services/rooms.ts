import { randomInt, randomUUID } from 'node:crypto';
import { K_ANON } from '@thermal/shared';
import { createRoom, currentRoom, findRoom, joinRoom, leaveRoom, type RoomRow } from '../db/rooms.js';
import type { Db } from '../db/types.js';
import { ApiError } from '../lib/errors.js';

/** Without characters that look alike: 0 O, 1 I L. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 6;
export const ROOM_CODE = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`);
const MAX_MEMBERS = 1000;

export const newRoomCode = (): string =>
  Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Codes are typed by hand too: any case, with spaces or dashes. */
export const cleanRoomCode = (typed: string): string => typed.replace(/[\s-]/g, '').toUpperCase();

export interface Room {
  id: string;
  code: string;
  name: string;
  /** Unix seconds. */
  endsAt: number;
  /** For the QR code and for sharing. */
  joinUrl: string;
  /** Null when fewer than 3. */
  members: number | null;
  joined: boolean;
  host: boolean;
}

export interface RoomService {
  create(wallet: string, name: string, hours: number): Promise<Room>;
  find(wallet: string, code: string): Promise<Room>;
  join(wallet: string, code: string): Promise<Room>;
  leave(wallet: string, roomId: string): Promise<void>;
  current(wallet: string): Promise<Room | null>;
  /** The room, when the wallet is in it and it has not ended. Throws otherwise. */
  requireMember(wallet: string, roomId: string): Promise<Room>;
}

export interface RoomDeps {
  db: Db;
  appDomain: string;
  /** Epoch ms. */
  now: () => number;
  /** Starts background work after someone joined. Must not throw. */
  onJoin: (wallet: string) => void;
  newCode?: () => string;
}

const notFound = () => new ApiError(404, 'ROOM_NOT_FOUND', 'No room has this code.');
const ended = () => new ApiError(410, 'ROOM_ENDED', 'This room has ended.');

export function createRooms({ db, appDomain, now, onJoin, newCode = newRoomCode }: RoomDeps): RoomService {
  const nowSec = () => Math.floor(now() / 1000);
  const toRoom = ({ members, ...room }: RoomRow): Room => ({
    ...room,
    joinUrl: `https://${appDomain}/r/${room.code}`,
    members: members >= K_ANON ? members : null,
  });

  async function open(wallet: string, by: { code: string } | { id: string }): Promise<RoomRow> {
    const room = await findRoom(db, wallet, by);
    if (!room) throw notFound();
    if (room.endsAt <= nowSec()) throw ended();
    return room;
  }

  async function enter(wallet: string, roomId: string): Promise<Room> {
    const result = await joinRoom(db, { wallet, roomId, limit: MAX_MEMBERS, nowSec: nowSec() });
    if (result === 'no_user') throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
    if (result === 'no_room') throw ended();
    if (result === 'full') throw new ApiError(409, 'ROOM_FULL', 'This room is full.');
    onJoin(wallet);
    return toRoom(await open(wallet, { id: roomId }));
  }

  return {
    async create(wallet, name, hours) {
      const id = randomUUID();
      const t = nowSec();
      for (let attempt = 0; attempt < 5; attempt++) {
        const room = { id, code: newCode(), name, wallet, endsAt: t + hours * 3600, nowSec: t };
        if (await createRoom(db, room)) return enter(wallet, id);
      }
      throw new Error('no free room code');
    },
    find: async (wallet, code) => toRoom(await open(wallet, { code })),
    join: async (wallet, code) => enter(wallet, (await open(wallet, { code })).id),
    leave: (wallet, roomId) => leaveRoom(db, wallet, roomId),
    async current(wallet) {
      const room = await currentRoom(db, wallet, nowSec());
      return room ? toRoom(room) : null;
    },
    async requireMember(wallet, roomId) {
      const room = await open(wallet, { id: roomId });
      // The same answer as for a room that does not exist.
      if (!room.joined) throw notFound();
      return toRoom(room);
    },
  };
}
