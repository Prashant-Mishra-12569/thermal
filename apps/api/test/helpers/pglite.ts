import { PGlite, type Transaction } from '@electric-sql/pglite';
import type { Db, Row } from '../../src/db/types.js';

type Conn = PGlite | Transaction;

function wrap(conn: Conn, close: () => Promise<void>, inTx: boolean): Db {
  return {
    async query<T extends Row = Row>(sql: string, params: readonly unknown[] = []) {
      const res = await conn.query<T>(sql, [...params]);
      return res.rows;
    },
    async exec(sql: string) {
      await conn.exec(sql);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (inTx || !('transaction' in conn)) throw new Error('Nested transactions are not supported');
      return conn.transaction((tx) =>
        fn(
          wrap(
            tx,
            async () => {
              throw new Error('Cannot close a transaction handle');
            },
            true,
          ),
        ),
      );
    },
    close,
  };
}

/** Fresh in-memory Postgres for one test file. */
export async function createTestDb(): Promise<{ db: Db; pg: PGlite }> {
  const pg = await PGlite.create();
  return { db: wrap(pg, () => pg.close(), false), pg };
}

/** A Db whose every call fails, to simulate an unreachable database. */
export const brokenDb: Db = {
  query: async () => {
    throw new Error('connection refused');
  },
  exec: async () => {
    throw new Error('connection refused');
  },
  transaction: async () => {
    throw new Error('connection refused');
  },
  close: async () => {},
};
