PRAGMA busy_timeout = 2000;
PRAGMA foreign_keys = ON;
-- One account for each role, and two for Operations: seat 0 and seat 1 are its two handlers.
CREATE TABLE IF NOT EXISTS users (
  account TEXT PRIMARY KEY, role TEXT NOT NULL, seat INTEGER NOT NULL DEFAULT 0 CHECK(seat IN (0,1)),
  salt TEXT NOT NULL, digest TEXT NOT NULL,
  UNIQUE(role, seat), CHECK(seat = 0 OR role = 'ops')
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES users(account) ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scenario (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL, body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS receipts (
  actor TEXT NOT NULL, request_id TEXT NOT NULL, request TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(actor,request_id)
);
CREATE TABLE IF NOT EXISTS postings (
  id INTEGER PRIMARY KEY, day INTEGER NOT NULL, event TEXT NOT NULL, debit TEXT NOT NULL, credit TEXT NOT NULL,
  kobo INTEGER NOT NULL CHECK(kobo>0), CHECK(debit<>credit)
);
-- handler: the Operations handler who made the decision, where one did.
CREATE TABLE IF NOT EXISTS audit (
  seq INTEGER PRIMARY KEY, actor TEXT NOT NULL, event TEXT NOT NULL, day INTEGER NOT NULL, recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  handler TEXT
);
PRAGMA user_version = 2;
