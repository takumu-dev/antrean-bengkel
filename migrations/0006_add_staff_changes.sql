-- NULL for active staff. A removed person keeps the row, because old jobs and reports need the name.
ALTER TABLE staff ADD COLUMN removed_time TEXT;
-- The phone of the owner makes this number. If it sends a request again, the person is added one time
-- only. NULL for a person who came with a setup code.
ALTER TABLE staff ADD COLUMN request_number TEXT;
CREATE UNIQUE INDEX staff_request_number ON staff (request_number);

-- The name of a removed person is free for a new one.
DROP INDEX staff_name;
CREATE UNIQUE INDEX staff_name ON staff (name COLLATE NOCASE) WHERE removed_time IS NULL;
