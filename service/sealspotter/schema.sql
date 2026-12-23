-- One SQLite file holds everything people decide. Photos live in object storage.

CREATE TABLE IF NOT EXISTS seals (
  id          TEXT PRIMARY KEY,           -- 'HS-7K3QF': ours, permanent, and means nothing, so it can never be wrong
  register_id TEXT UNIQUE,                -- 'SSA:0030001', once github.com/salish-sea/animals lists this seal
  catalog     TEXT NOT NULL,              -- 'shilshole'; later 'burrows-pass', 'whatcom-creek'
  code        TEXT,                       -- the catalog's own number, 'SB-001'; null until its curators assign one
  name        TEXT NOT NULL,              -- memorable, from a marking people can spot
  pelage      TEXT CHECK (pelage IN ('dark', 'brown', 'mixed', 'light')),
  marks       TEXT NOT NULL DEFAULT '',   -- how people recognise this seal, in words
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (catalog, code)
);

CREATE TABLE IF NOT EXISTS photos (
  id          TEXT PRIMARY KEY,
  seal_id     TEXT REFERENCES seals (id), -- null until a reviewer confirms who it is
  side        TEXT NOT NULL CHECK (side IN ('left', 'right', 'front', 'other')),
  width       INTEGER NOT NULL,
  height      INTEGER NOT NULL,
  credit      TEXT NOT NULL DEFAULT '',
  license     TEXT NOT NULL DEFAULT 'cc-by',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS photos_seal ON photos (seal_id);

-- A seal, known, at a place on a day. Imported catalogs and confirmed sightings both end up here.
CREATE TABLE IF NOT EXISTS encounters (
  id          TEXT PRIMARY KEY,
  seal_id     TEXT NOT NULL REFERENCES seals (id),
  observed_on TEXT,                       -- YYYY-MM-DD
  place       TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  sighting_id TEXT REFERENCES sightings (id)
);
CREATE INDEX IF NOT EXISTS encounters_seal ON encounters (seal_id);

-- One uploaded photo of one seal, from upload to a reviewer's decision.
CREATE TABLE IF NOT EXISTS sightings (
  id           TEXT PRIMARY KEY,
  photo_id     TEXT NOT NULL REFERENCES photos (id),
  token_hash   TEXT NOT NULL,             -- lets the uploader, who has no account, add their answer
  observed_on  TEXT,
  place        TEXT NOT NULL DEFAULT '',
  source       TEXT NOT NULL DEFAULT 'person' CHECK (source IN ('person', 'camera-trap')),
  contributor  TEXT NOT NULL DEFAULT '',
  comment      TEXT NOT NULL DEFAULT '',
  proposal     TEXT CHECK (proposal IN ('match', 'new', 'unsure')),
  proposed_seal_id TEXT REFERENCES seals (id),
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'matched', 'new', 'unresolved', 'rejected')),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS sightings_status ON sightings (status, created_at);

-- What the matcher suggested at the time, so its record can be scored against reviewers later.
CREATE TABLE IF NOT EXISTS suggestions (
  sighting_id TEXT NOT NULL REFERENCES sightings (id),
  rank        INTEGER NOT NULL,
  seal_id     TEXT NOT NULL REFERENCES seals (id),
  photo_id    TEXT NOT NULL REFERENCES photos (id),
  score       REAL NOT NULL,
  probability REAL,
  matcher     TEXT NOT NULL,
  PRIMARY KEY (sighting_id, rank)
);

-- Every reviewer decision, kept even when a later one replaces it.
CREATE TABLE IF NOT EXISTS reviews (
  id          INTEGER PRIMARY KEY,
  sighting_id TEXT NOT NULL REFERENCES sightings (id),
  reviewer    TEXT NOT NULL,
  decision    TEXT NOT NULL,
  seal_id     TEXT REFERENCES seals (id),
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
