import type { NewJob, QueueJob } from "../shared/job.ts";

const queueJob = "SELECT id, plate, customer_name AS customerName, problem, status FROM job";
const isOpen = "status NOT IN ('collected', 'cancelled')";

export interface AddJobResult {
  readonly outcome: "saved" | "plate_has_open_job";
  /** The saved job, or the open job that has the same plate. */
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
  try {
    // One batch is one transaction: the job and its history are saved together, or not at all. The
    // check for an open job is in it too, because two people can add the same plate at one moment.
    await db.batch([
      db
        .prepare(
          `INSERT INTO job (plate, customer_name, problem, status, created_time)
           SELECT ?1, ?2, ?3, 'waiting', ?4
           WHERE ?5 OR NOT EXISTS (SELECT 1 FROM job WHERE plate = ?1 AND ${isOpen})`,
        )
        .bind(input.plate, input.customerName, input.problem, time, input.acceptsSecondJob ? 1 : 0),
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
    .prepare(`${queueJob} WHERE plate = ? AND ${isOpen} ORDER BY id LIMIT 1`)
    .bind(input.plate)
    .first<QueueJob>();
  if (openJob === null) throw new Error("The new job is not in the database");
  return { outcome: "plate_has_open_job", job: openJob };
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
