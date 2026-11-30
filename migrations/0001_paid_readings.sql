CREATE TABLE paid_readings (
  purchase_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  reading_input TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'generating', 'failed', 'published')),
  lease TEXT,
  lease_until INTEGER,
  runs INTEGER NOT NULL DEFAULT 0,
  attempt_history TEXT NOT NULL DEFAULT '[]',
  audit TEXT,
  published TEXT,
  published_at TEXT
);
