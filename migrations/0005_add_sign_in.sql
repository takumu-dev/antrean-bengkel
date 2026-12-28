-- Without a PIN, a person cannot sign in.
ALTER TABLE staff ADD COLUMN pin_hash TEXT;
ALTER TABLE staff ADD COLUMN pin_salt TEXT;
-- People sign in with their name, and capital letters make no difference.
CREATE UNIQUE INDEX staff_name ON staff (name COLLATE NOCASE);

CREATE TABLE session (
  token_hash TEXT PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff (id),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX session_staff ON session (staff_id);

CREATE TABLE sign_in_failure (
  -- A keyed hash of a typed name or of an internet address. A person can type the PIN into the field
  -- for the name, so the typed text must not be here.
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  first_time TEXT NOT NULL,
  -- NULL if there is no lock.
  lock_end TEXT
) STRICT, WITHOUT ROWID;

CREATE TABLE setup_code (
  code_hash TEXT PRIMARY KEY,
  end_time TEXT NOT NULL,
  used_time TEXT
) STRICT, WITHOUT ROWID;
