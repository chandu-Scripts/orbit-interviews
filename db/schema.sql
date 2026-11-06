-- Orbit Interviews schema (PostgreSQL). Safe to run repeatedly.
-- Timestamps are stored as UTC epoch milliseconds in BIGINT columns.
-- Row Level Security is enabled with no policies, so Supabase's public API
-- (anon / authenticated roles) can read nothing. Only the server's direct
-- database connection (table owner) can access these tables.

CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY,
  sub TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'candidate',
  status TEXT NOT NULL DEFAULT 'pending',
  created BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS interviews(
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  company TEXT NOT NULL,
  round TEXT NOT NULL,
  start BIGINT NOT NULL,
  "end" BIGINT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  deleted INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  updated BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS interviews_window ON interviews(start, "end");

CREATE TABLE IF NOT EXISTS settings(
  id INTEGER PRIMARY KEY CHECK(id = 1),
  capacity INTEGER NOT NULL
);
INSERT INTO settings VALUES(1, 1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS audit(
  id BIGSERIAL PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  detail TEXT NOT NULL,
  created BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  csrf TEXT NOT NULL,
  expires BIGINT NOT NULL
);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
