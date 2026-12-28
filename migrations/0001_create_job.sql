CREATE TABLE job (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plate TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'in_repair'))
) STRICT;
