-- No version is released, so the old table has only the sample job.
DROP TABLE job;

CREATE TABLE staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  -- A JSON list, for example ["mechanic","front_desk"].
  roles TEXT NOT NULL CHECK (json_type(roles) = 'array')
) STRICT;

-- The id gives the queue order. AUTOINCREMENT never uses a number again.
CREATE TABLE job (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plate TEXT NOT NULL,
  -- NULL after the deletion of the name.
  customer_name TEXT,
  problem TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('waiting', 'in_repair', 'waiting_for_parts', 'ready', 'collected', 'cancelled')
  ),
  created_time TEXT NOT NULL
) STRICT;

CREATE INDEX job_plate ON job (plate);

CREATE TABLE job_event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES job (id),
  staff_id INTEGER NOT NULL REFERENCES staff (id),
  time TEXT NOT NULL,
  change TEXT NOT NULL,
  -- The phone makes this number. If it sends a request again, the change happens one time only.
  request_number TEXT NOT NULL UNIQUE
) STRICT;
