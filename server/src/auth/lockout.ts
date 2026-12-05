import type { DatabaseSync } from 'node:sqlite';

export const MAX_FAILURES = 5;
export const LOCK_MS = 60_000;

// Failures are counted per username and per computer (`ip`), so wrong guesses on one computer
// lock that username on that computer only.
type Row = { count: number; last_failure: number } | undefined;

const read = (db: DatabaseSync, username: string, ip: string) =>
  db.prepare('SELECT count, last_failure FROM login_failures WHERE username = ? AND ip = ?').get(username, ip) as Row;

/** Seconds the username must still wait on this computer, or 0 when it may try now. */
export function lockedForSeconds(db: DatabaseSync, username: string, ip: string, now: number): number {
  const row = read(db, username, ip);
  if (!row || row.count < MAX_FAILURES) return 0;
  const left = LOCK_MS - (now - row.last_failure);
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

export function recordFailure(db: DatabaseSync, username: string, ip: string, now: number): void {
  const row = read(db, username, ip);
  // A lock that has run out starts a fresh count.
  const count = row && row.count < MAX_FAILURES ? row.count + 1 : 1;
  db.prepare(
    `INSERT INTO login_failures (username, ip, count, last_failure) VALUES (?, ?, ?, ?)
     ON CONFLICT(username, ip) DO UPDATE SET count = excluded.count, last_failure = excluded.last_failure`,
  ).run(username, ip, count, now);
}

/** A correct password clears the count on this computer only; a lock elsewhere stays. */
export function clearFailures(db: DatabaseSync, username: string, ip: string): void {
  db.prepare('DELETE FROM login_failures WHERE username = ? AND ip = ?').run(username, ip);
}
