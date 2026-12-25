CREATE TABLE fixed_manuscripts (
  release_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('personal', 'compatibility-day', 'compatibility-month')),
  locale TEXT NOT NULL CHECK (locale IN ('ko', 'en', 'ja')),
  relationship TEXT NOT NULL CHECK (relationship IN ('', 'lovers', 'friends', 'workplace')),
  lookup_key TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body)),
  PRIMARY KEY (release_id, kind, locale, relationship, lookup_key)
);

CREATE TABLE fixed_manuscript_release (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  release_id TEXT NOT NULL
);
