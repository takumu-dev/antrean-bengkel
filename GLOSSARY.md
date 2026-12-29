# Glossary

Code, tests and documents use these words with these meanings.

## Jobs

**Job**: One visit of one motorcycle to the shop. The same plate can have many
jobs over time. _Avoid_: order, repair.

**Plate**: The number plate of a motorcycle. The database keeps only capital
letters and digits, for example `B1234XYZ`. The screens show `B 1234 XYZ`.

**Status**: One of the five states of a job.

| Status            | In the code         | On the screens       |
| ----------------- | ------------------- | -------------------- |
| Waiting           | `waiting`           | Menunggu             |
| In repair         | `in_repair`         | Dikerjakan           |
| Waiting for parts | `waiting_for_parts` | Menunggu suku cadang |
| Ready             | `ready`             | Siap diambil         |
| Collected         | `collected`         | Sudah diambil        |

**Cancelled**: The end of a job that the shop does not complete. It is not one of
the five statuses. The front desk can return the job on the same day.

**Return**: The change that opens a cancelled job again. The job gets its old
status and its old place in the queue. The code also uses this word for a
collected job that goes back to ready.

**Open job**: A job that is not collected and not cancelled.

**Closed job**: A job that is collected or cancelled.

**Completed job**: A job that is ready or collected. A job that goes back to an
earlier status is not completed any more.

**Job history**: The list of changes to a job: who, what and when.

## Queue

**Queue order**: The order in which the server saved the jobs. The clock of a
phone has no effect.

**Number in front**: The number of older waiting jobs that can make this job
wait longer.

**Named mechanic**: The mechanic that the front desk gives a job to, for example
because the customer asked for them. A job can have no named mechanic.

**Repair mechanic**: The mechanic who does the repair. The job gets this name
when a mechanic takes it. This is not always the named mechanic.

**Available mechanic**: An active mechanic who can sign in. Only an available
mechanic can get a job.

**Job to move**: A job that needs another mechanic, because its mechanic is
stopped or removed. This is a waiting job with that named mechanic, or a job in
repair or waiting for parts with that repair mechanic.

## Access

**Staff member**: A person who works in the shop and can sign in. Each one has
one or more roles: owner, front desk, mechanic.

**Active staff member**: A staff member whom the owner did not remove. A person
whose sign-in is stopped is still active.

**Stop sign-in**: The end of all sign-ins of one person. The old PIN does not work
any more, until the owner sets a new one. The code calls the result
`accessStopped`.

**Removal**: The access of the person stops, and the name leaves the lists of
active staff. It is complete when no job to move is left.

**PIN**: The 6 digits that a staff member types to sign in.

**Sign-in**: The permission of one phone or laptop to work as one staff member.
It ends after 30 days, or when the person signs out. The code calls it a
`session`. _Avoid_: login.

**Lock**: The time of 15 minutes in which the server refuses each PIN for one
name, or each sign-in from one internet address, after too many wrong tries. A
new PIN opens the lock of the name.

**Setup code**: A code that gives an owner a PIN. The operator makes it with a
command. It works one time and stops after 24 hours.

**Operator**: The person who runs the server of the app. This is not the owner of
the shop.

## Addresses

**Customer link**: A private address that shows one job.

**TV address**: A private address that shows the page for the waiting room.
