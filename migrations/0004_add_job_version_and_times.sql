-- The time when the job became ready. The daily report counts it. An undo removes it.
ALTER TABLE job ADD COLUMN ready_time TEXT;
-- The time when the job was collected or cancelled.
ALTER TABLE job ADD COLUMN closing_time TEXT;
-- Each change adds one. The server refuses a change of a job that another person changed first.
ALTER TABLE job ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
-- The version of the job after this change. The same request gets the same answer again.
ALTER TABLE job_event ADD COLUMN job_version INTEGER NOT NULL DEFAULT 1;

UPDATE job_event SET job_version = (
  SELECT count(*) FROM job_event AS earlier
  WHERE earlier.job_id = job_event.job_id AND earlier.id <= job_event.id
);
UPDATE job SET version = max(1, (SELECT count(*) FROM job_event WHERE job_id = job.id));

CREATE INDEX job_event_job ON job_event (job_id);
