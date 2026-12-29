-- The new mechanic, for a new job and for each change of a mechanic. NULL also means that the job has
-- no named mechanic. No earlier job can have one, because the app could not save it.
ALTER TABLE job_event ADD COLUMN mechanic_id INTEGER REFERENCES staff (id);
