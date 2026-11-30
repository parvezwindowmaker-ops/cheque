import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Schema changes in order. Each entry runs once per database and is never edited after release;
 * a later change is a new entry at the end.
 */
export const migrations: string[] = [
  `CREATE TABLE accounts (
     id INTEGER PRIMARY KEY,
     business_name TEXT NOT NULL,
     username TEXT NOT NULL COLLATE NOCASE UNIQUE,
     password_hash TEXT NOT NULL,
     settings TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     csrf TEXT NOT NULL,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     last_seen INTEGER NOT NULL
   );
   CREATE TABLE login_failures (
     username TEXT PRIMARY KEY COLLATE NOCASE,
     count INTEGER NOT NULL,
     last_failure INTEGER NOT NULL
   );`,
];

export function openDb(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'chequeleaf.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number | null };
  for (let n = row.v ?? 0; n < migrations.length; n++) {
    db.exec('BEGIN');
    try {
      db.exec(migrations[n]);
      db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(n + 1);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return db;
}

/** Runs `work` inside one transaction; any throw rolls everything back. */
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
