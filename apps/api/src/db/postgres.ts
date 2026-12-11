import postgres from 'postgres';
import type { Db, Row } from './types.js';

type Queryable = postgres.Sql | postgres.TransactionSql;

/** `root` is null inside a transaction (kept flat so behaviour matches PGlite in tests). */
function wrap(sql: Queryable, root: postgres.Sql | null, close: () => Promise<void>): Db {
  return {
    async query<T extends Row = Row>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as postgres.ParameterOrJSON<never>[]);
      return [...rows] as unknown as T[];
    },
    async exec(text: string) {
      await sql.unsafe(text).simple();
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (!root) throw new Error('Nested transactions are not supported');
      const noClose = async () => {
        throw new Error('Cannot close a transaction handle');
      };
      const result = await root.begin((tx) => fn(wrap(tx, null, noClose)));
      return result as T;
    },
    close,
  };
}

export function createPostgresDb(databaseUrl: string, options: { max?: number } = {}): Db {
  const sql = postgres(databaseUrl, {
    max: options.max ?? 10,
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
  });
  return wrap(sql, sql, () => sql.end({ timeout: 5 }));
}
