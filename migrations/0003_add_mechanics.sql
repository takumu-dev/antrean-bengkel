-- The queue rule uses the named mechanic, and the report uses the repair mechanic. With one column, a
-- job that goes back to "waiting" would lose the mechanic that the customer asked for.
ALTER TABLE job ADD COLUMN named_mechanic_id INTEGER REFERENCES staff (id);
ALTER TABLE job ADD COLUMN repair_mechanic_id INTEGER REFERENCES staff (id);
