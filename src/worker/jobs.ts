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
  const earlierJob = await findJobOfRequest(db, input.requestNumber);
  if (earlierJob !== null) return { outcome: "saved", job: earlierJob };

  if (!input.acceptsSecondJob) {
    const openJob = await db
      .prepare(`${queueJob} WHERE plate = ? AND ${isOpen} ORDER BY id LIMIT 1`)
      .bind(input.plate)
      .first<QueueJob>();
    if (openJob !== null) return { outcome: "plate_has_open_job", job: openJob };
  }

  const time = now.toISOString();
  try {
    // One batch is one transaction: the job and its history are saved together, or not at all.
    await db.batch([
      db
        .prepare(
          `INSERT INTO job (plate, customer_name, problem, status, created_time)
           VALUES (?, ?, ?, 'waiting', ?)`,
        )
        .bind(input.plate, input.customerName, input.problem, time),
      db
        .prepare(
          `INSERT INTO job_event (job_id, staff_id, time, change, request_number)
           VALUES (last_insert_rowid(), ?, ?, 'added', ?)`,
        )
        .bind(staffId, time, input.requestNumber),
    ]);
  } catch (error) {
    // The same request can arrive two times at the same moment. Then the second one fails here.
    const sameJob = await findJobOfRequest(db, input.requestNumber);
    if (sameJob === null) throw error;
    return { outcome: "saved", job: sameJob };
  }

  const job = await findJobOfRequest(db, input.requestNumber);
  if (job === null) throw new Error("The new job is not in the database");
  return { outcome: "saved", job };
}

function findJobOfRequest(db: D1Database, requestNumber: string): Promise<QueueJob | null> {
  return db
    .prepare(`${queueJob} WHERE id = (SELECT job_id FROM job_event WHERE request_number = ?)`)
    .bind(requestNumber)
    .first<QueueJob>();
}
