import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const path = resolve(process.env.PORTAL_DB || 'data/portal.sqlite');
mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS admin (id INTEGER PRIMARY KEY CHECK(id=1), password TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
    court TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL, password TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS updates (
    id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id),
    date TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS updates_case_date ON updates(case_id, date DESC, id DESC);
`);

const derive = promisify(scrypt);
export async function hash(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password, salt, 64)).toString('hex');
}
export async function verify(password, stored) {
  const [salt, digest] = stored.split(':');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(digest, 'hex'));
}
