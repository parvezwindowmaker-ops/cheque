import type { DatabaseSync } from 'node:sqlite';

export const MAX_FAILURES = 5;
export const LOCK_MS = 60_000;

type Row = { count: number; last_failure: number } | undefined;

const read = (db: DatabaseSync, username: string) =>
  db.prepare('SELECT count, last_failure FROM login_failures WHERE username = ?').get(username) as Row;

/** Seconds the username must still wait, or 0 when it may try now. */
export function lockedForSeconds(db: DatabaseSync, username: string, now: number): number {
  const row = read(db, username);
  if (!row || row.count < MAX_FAILURES) return 0;
  const left = LOCK_MS - (now - row.last_failure);
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

export function recordFailure(db: DatabaseSync, username: string, now: number): void {
  const row = read(db, username);
  // A lock that has run out starts a fresh count.
  const count = row && row.count < MAX_FAILURES ? row.count + 1 : 1;
  db.prepare(
    `INSERT INTO login_failures (username, count, last_failure) VALUES (?, ?, ?)
     ON CONFLICT(username) DO UPDATE SET count = excluded.count, last_failure = excluded.last_failure`,
  ).run(username, count, now);
}

export function clearFailures(db: DatabaseSync, username: string): void {
  db.prepare('DELETE FROM login_failures WHERE username = ?').run(username);
}
