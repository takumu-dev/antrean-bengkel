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

**Cancelled**: The end of a job that the shop does not complete. It is not a
status.

**Open job**: A job that is not collected and not cancelled.

**Closed job**: A job that is collected or cancelled.

**Completed job**: A job that is ready or collected. A job that goes back to an
earlier status is not completed any more.

**Job history**: The list of changes to a job: who, what and when.

## Queue

**Queue order**: The order in which the server saved the jobs. The clock of a
phone has no effect.

**Number in front**: The number of waiting jobs that must start before this job.

**Named mechanic**: The mechanic that the front desk gives a job to, for example
because the customer asked for them. A job can have no named mechanic.

**Repair mechanic**: The mechanic who does the repair. The job gets this name
when a mechanic takes it. This is not always the named mechanic.

## Addresses

**Customer link**: A private address that shows one job.

**TV address**: A private address that shows the page for the waiting room.
