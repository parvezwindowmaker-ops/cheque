import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { upgradeFrontFields } from '@chequeleaf/shared';
import { seedStandardLayouts } from './layouts/seed.js';

/**
 * Schema changes in order. Each entry runs once per database and is never edited after release;
 * a later change is a new entry at the end. An entry is SQL, or a function for a change SQL cannot express.
 */
export const migrations: (string | ((db: DatabaseSync) => void))[] = [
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
  `CREATE TABLE layouts (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     is_default INTEGER NOT NULL,
     width_mm REAL NOT NULL,
     height_mm REAL NOT NULL,
     font TEXT NOT NULL,
     offset_x_mm REAL NOT NULL,
     offset_y_mm REAL NOT NULL,
     front TEXT NOT NULL,
     back TEXT NOT NULL,
     front_image TEXT,
     back_image TEXT,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX layouts_account ON layouts(account_id);`,
  `CREATE TABLE parties (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     name_key TEXT NOT NULL,
     beneficiary TEXT NOT NULL,
     UNIQUE (account_id, name_key)
   );
   CREATE TABLE cheques (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     party_id INTEGER NOT NULL REFERENCES parties(id),
     date TEXT NOT NULL,
     party_name TEXT NOT NULL,
     amount_paise INTEGER NOT NULL,
     cheque_no TEXT NOT NULL,
     crossing TEXT NOT NULL,
     purpose TEXT NOT NULL,
     is_rtgs INTEGER NOT NULL,
     bill_no TEXT NOT NULL,
     beneficiary TEXT NOT NULL,
     layout_id INTEGER REFERENCES layouts(id),
     status TEXT NOT NULL,
     printed_at TEXT,
     import_id INTEGER,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX cheques_account_date ON cheques(account_id, date);
   CREATE INDEX cheques_account_no ON cheques(account_id, cheque_no);`,
  `CREATE TABLE imports (
     id INTEGER PRIMARY KEY,
     account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
     file_name TEXT NOT NULL,
     created_at TEXT NOT NULL,
     row_count INTEGER NOT NULL
   );
   CREATE INDEX cheques_import ON cheques(import_id);`,
  // Accounts made before ready-made layouts existed get the standard cheque layout, once. New accounts get theirs on sign-up.
  (db) => seedStandardLayouts(db, Date.now()),
  // Wrong passwords are counted per username and computer, so guessing on one computer cannot lock the owner out
  // on another. Counts in progress when this runs are dropped; at worst a lock ends early, once.
  `DROP TABLE login_failures;
   CREATE TABLE login_failures (
     username TEXT NOT NULL COLLATE NOCASE,
     ip TEXT NOT NULL,
     count INTEGER NOT NULL,
     last_failure INTEGER NOT NULL,
     PRIMARY KEY (username, ip)
   );`,
  // The printed design shown behind a layout's front on screen. Every layout so far started from the standard positions.
  `ALTER TABLE layouts ADD COLUMN design TEXT NOT NULL DEFAULT 'standard';`,
  // Combine the old first-digit and last-digit date boxes into one eight-cell date strip, keeping every digit where it was.
  (db) => {
    const rows = db.prepare('SELECT id, width_mm, height_mm, front FROM layouts').all() as {
      id: number; width_mm: number; height_mm: number; front: string;
    }[];
    const update = db.prepare('UPDATE layouts SET front = ? WHERE id = ?');
    for (const row of rows) {
      const next = JSON.stringify(upgradeFrontFields(JSON.parse(row.front), row.width_mm, row.height_mm));
      if (next !== row.front) update.run(next, row.id);
    }
  },
  // Repair any existing cheques where `status` and `printed_at` got out of step or had non-standard casing.
  `UPDATE cheques
      SET status = CASE
        WHEN lower(trim(status)) = 'cancelled' THEN 'cancelled'
        WHEN lower(trim(status)) = 'printed' OR (printed_at IS NOT NULL AND trim(printed_at) <> '') THEN 'printed'
        ELSE 'not_printed'
      END;
   UPDATE cheques
      SET printed_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at / 1000.0, 'unixepoch')
    WHERE status = 'printed' AND (printed_at IS NULL OR trim(printed_at) = '');`,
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
      const step = migrations[n];
      if (typeof step === 'string') db.exec(step); else step(db);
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
