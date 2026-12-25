-- Sparky memory table for the D1 database sparky-db.
CREATE TABLE IF NOT EXISTS memory (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
