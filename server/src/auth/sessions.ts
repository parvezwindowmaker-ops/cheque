import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const SESSION_COOKIE = 'cl_session';
export const IDLE_LIMIT_MS = 12 * 60 * 60 * 1000;

export interface SessionInfo {
  tokenHash: string;
  csrf: string;
  accountId: number;
}

// Only a hash of the cookie value is stored, so a copy of the database cannot be used to log in.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSession(db: DatabaseSync, accountId: number, now: number): { token: string; csrf: string } {
  // Sessions left idle past the limit can never be used again. Clearing them here keeps the table small.
  db.prepare('DELETE FROM sessions WHERE last_seen < ?').run(now - IDLE_LIMIT_MS);
  const token = randomBytes(32).toString('hex');
  const csrf = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, csrf, account_id, last_seen) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), csrf, accountId, now);
  return { token, csrf };
}

/** Finds a live session and marks it as used now. An idle or unknown session gives null. */
export function touchSession(db: DatabaseSync, token: string | undefined, now: number): SessionInfo | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db.prepare('SELECT csrf, account_id, last_seen FROM sessions WHERE token_hash = ?').get(tokenHash) as
    | { csrf: string; account_id: number; last_seen: number }
    | undefined;
  if (!row) return null;
  if (now - row.last_seen > IDLE_LIMIT_MS) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(now, tokenHash);
  return { tokenHash, csrf: row.csrf, accountId: row.account_id };
}

export function deleteSession(db: DatabaseSync, tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteOtherSessions(db: DatabaseSync, accountId: number, keepTokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?').run(accountId, keepTokenHash);
}
