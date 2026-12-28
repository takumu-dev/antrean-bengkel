import type { NewJob, QueueJob } from "../shared/job.ts";

const queueJob = "SELECT id, plate, customer_name AS customerName, problem, status FROM job";
const isOpen = "status NOT IN ('collected', 'cancelled')";
/** ?1 is the plate, and ?2 is the list of the request numbers of earlier tries of the same form. */
const isOfEarlierTry = `id IN (
  SELECT job_id FROM job_event WHERE request_number IN (SELECT value FROM json_each(?2)))`;
/** The person did not see that an earlier try is saved, and possibly corrected its plate. */
const isSameMotorcycle = `${isOpen} AND (plate = ?1 OR ${isOfEarlierTry})`;

export interface AddJobResult {
  /** "earlier_try_saved": the job has the first text of the form, and not the text of this request. */
  readonly outcome: "saved" | "plate_has_open_job" | "earlier_try_saved";
  /** The saved job, or the open job that is possibly the same motorcycle. */
  readonly job: QueueJob;
}

/** All open jobs in queue order. */
export async function listOpenJobs(db: D1Database): Promise<readonly QueueJob[]> {
  const { results } = await db.prepare(`${queueJob} WHERE ${isOpen} ORDER BY id`).all<QueueJob>();
  return results;
}

/** The new job gets the next place in the queue order. */
export async function addJob(
  db: D1Database,
  input: NewJob,
  staffId: number,
  now: Date,
): Promise<AddJobResult> {
  const time = now.toISOString();
  const earlierRequestNumbers = JSON.stringify(input.earlierRequestNumbers);
  try {
    // One batch is one transaction: the job and its history are saved together, or not at all. The
    // check for an open job is in it too, because two people can add the same plate at one moment.
    await db.batch([
      db
        .prepare(
          `INSERT INTO job (plate, customer_name, problem, status, created_time)
           SELECT ?1, ?3, ?4, 'waiting', ?5
           WHERE ?6 OR NOT EXISTS (SELECT 1 FROM job WHERE ${isSameMotorcycle})`,
        )
        .bind(
          input.plate,
          earlierRequestNumbers,
          input.customerName,
          input.problem,
          time,
          input.acceptsSecondJob ? 1 : 0,
        ),
      db
        .prepare(
          `INSERT INTO job_event (job_id, staff_id, time, change, request_number)
           SELECT last_insert_rowid(), ?, ?, 'added', ? WHERE changes() = 1`,
        )
        .bind(staffId, time, input.requestNumber),
    ]);
  } catch (error) {
    // A request that comes again fails, because its number is already in the history.
    const sameJob = await findJobOfRequest(db, input.requestNumber);
    if (sameJob === null) throw error;
    return { outcome: "saved", job: sameJob };
  }

  const savedJob = await findJobOfRequest(db, input.requestNumber);
  if (savedJob !== null) return { outcome: "saved", job: savedJob };

  const openJob = await db
    .prepare(
      `SELECT open_job.*, ${isOfEarlierTry} AS isOfEarlierTry
       FROM (${queueJob} WHERE ${isSameMotorcycle}) AS open_job
       ORDER BY isOfEarlierTry DESC, id LIMIT 1`,
    )
    .bind(input.plate, earlierRequestNumbers)
    .first<QueueJob & { readonly isOfEarlierTry: number }>();
  if (openJob === null) throw new Error("The new job is not in the database");
  const { isOfEarlierTry: isEarlier, ...job } = openJob;
  return { outcome: isEarlier === 1 ? "earlier_try_saved" : "plate_has_open_job", job };
}

/**
 * The job that this request added. The status is the one that the first answer had, because a request
 * that comes again gets the same answer.
 */
function findJobOfRequest(db: D1Database, requestNumber: string): Promise<QueueJob | null> {
  return db
    .prepare(
      `SELECT id, plate, customer_name AS customerName, problem, 'waiting' AS status FROM job
       WHERE id = (SELECT job_id FROM job_event WHERE request_number = ?)`,
    )
    .bind(requestNumber)
    .first<QueueJob>();
}
