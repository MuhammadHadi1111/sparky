-- Sparky memory table for the D1 database sparky-db.
CREATE TABLE IF NOT EXISTS memory (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Connected app tokens (Gmail refresh token). Read only apps.
CREATE TABLE IF NOT EXISTS app_tokens (
  provider TEXT PRIMARY KEY,
  refresh_token TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
