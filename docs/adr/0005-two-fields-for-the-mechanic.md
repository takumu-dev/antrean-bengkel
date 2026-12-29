# Two fields for the mechanic: named mechanic and repair mechanic

Some customers ask for one mechanic. The front desk then gives the job to this
person, and nobody else can take it. Later, a mechanic takes the job and repairs
it. These two facts look like one ("the mechanic of the job"), but they answer
different questions:

- **Named mechanic**: who is permitted to take this job? The queue rule and the
  number in front use this field. It is empty if each mechanic can take the job.
- **Repair mechanic**: who does the repair? The daily report uses this field. It
  is empty as long as the job waits.

A job has both fields. Which one is important depends on the status:

| Status                       | Field that can change | Can it be empty? |
| ---------------------------- | --------------------- | ---------------- |
| Waiting                      | Named mechanic        | Yes              |
| In repair, waiting for parts | Repair mechanic       | No               |
| Ready, collected, cancelled  | None                  | -                |

The same rule finds the jobs that need another mechanic after the owner stops or
removes a person, and it decides which field a move changes.

## Options that we did not choose

- **One field.** When a mechanic takes a job without a name, the field gets their
  name. If the front desk then corrects the job to waiting, nobody knows if the
  customer asked for this person. The job would wait for one mechanic without a
  reason, or a wish of the customer would be lost.
- **A list of all mechanics of a job.** It can show who started a repair and who
  completed it. The shop counts a repair only for the person who completed it,
  and the history of the job already shows each change.

## Results

- One request changes the mechanic in all cases (`POST /api/jobs/<id>/mechanic`).
  The server selects the field from the status, so a page cannot change the wrong
  one.
- The condition that the new mechanic can sign in is part of the SQL statement
  that changes the job. A removal at the same moment thus cannot leave a new job
  with the removed person.
- Each row of the history has the new mechanic of the change. The server can thus
  give the same answer to a request that comes again, also after a later change.
- A move is for the field in the table only. The front desk can also correct a
  mistake, and then one request can change both fields
  (`POST /api/jobs/<id>/correction`).
- The repair counts only for the last repair mechanic, also if another person did
  most of the work.
