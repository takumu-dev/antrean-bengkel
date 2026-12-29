-- The two numbers of a correction of the plate. NULL for each other change.
ALTER TABLE job_event ADD COLUMN old_plate TEXT;
ALTER TABLE job_event ADD COLUMN new_plate TEXT;

-- The list of closed jobs that can come back is a part of each update of the queue. Without this index,
-- each update would read all old jobs.
CREATE INDEX job_closing_time ON job (closing_time);
