import type { NewJob, QueueJob, TakeNextRequest } from "../shared/job.ts";
import { jobsToTake } from "../shared/queue-rules.ts";
import type { StaffMember, StaffName } from "../shared/staff.ts";

const queueJob = `SELECT id, plate, customer_name AS customerName, problem, status,
  named_mechanic_id AS namedMechanicId,
  (SELECT name FROM staff WHERE staff.id = named_mechanic_id) AS namedMechanicName,
  repair_mechanic_id AS repairMechanicId,
  (SELECT name FROM staff WHERE staff.id = repair_mechanic_id) AS repairMechanicName
  FROM job`;
const isOpen = "status NOT IN ('collected', 'cancelled')";
const openJobsInOrder = `${queueJob} WHERE ${isOpen} ORDER BY id`;
/** ?1 is the plate, and ?2 is the list of the request numbers of earlier tries of the same form. */
const isOfEarlierTry = `id IN (
  SELECT job_id FROM job_event WHERE request_number IN (SELECT value FROM json_each(?2)))`;
/** The person did not see that an earlier try is saved, and possibly corrected its plate. */
const isSameMotorcycle = `${isOpen} AND (plate = ?1 OR ${isOfEarlierTry})`;

interface JobRow extends Omit<QueueJob, "namedMechanic" | "repairMechanic"> {
  readonly namedMechanicId: number | null;
  readonly namedMechanicName: string | null;
  readonly repairMechanicId: number | null;
  readonly repairMechanicName: string | null;
}

export interface AddJobResult {
  /** "earlier_try_saved": the job has the first text of the form, and not the text of this request. */
  readonly outcome: "saved" | "plate_has_open_job" | "earlier_try_saved";
  /** The saved job, or the open job that is possibly the same motorcycle. */
  readonly job: QueueJob;
}

const stateOfNewJob = { status: "waiting", repairMechanic: null } as const;

/** All open jobs in queue order. */
export async function listOpenJobs(db: D1Database): Promise<readonly QueueJob[]> {
  const { results } = await db.prepare(openJobsInOrder).all<JobRow>();
  return results.map(readRow);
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
    const sameJob = await findJobOfRequest(db, input.requestNumber, stateOfNewJob);
    if (sameJob === null) throw error;
    return { outcome: "saved", job: sameJob };
  }

  const savedJob = await findJobOfRequest(db, input.requestNumber, stateOfNewJob);
  if (savedJob !== null) return { outcome: "saved", job: savedJob };

  const openJob = await db
    .prepare(
      `SELECT open_job.*, ${isOfEarlierTry} AS isOfEarlierTry
       FROM (${queueJob} WHERE ${isSameMotorcycle}) AS open_job
       ORDER BY isOfEarlierTry DESC, id LIMIT 1`,
    )
    .bind(input.plate, earlierRequestNumbers)
    .first<JobRow & { readonly isOfEarlierTry: number }>();
  if (openJob === null) throw new Error("The new job is not in the database");
  return {
    outcome: openJob.isOfEarlierTry === 1 ? "earlier_try_saved" : "plate_has_open_job",
    job: readRow(openJob),
  };
}

export type TakeNextResult =
  | { readonly outcome: "taken" | "has_job_in_repair"; readonly job: QueueJob }
  /** All open jobs, because the list on the phone was too old to show this. */
  | { readonly outcome: "no_job_waits"; readonly jobs: readonly QueueJob[] };

/** Gives the mechanic the oldest waiting job that has their name, or that has no named mechanic. */
export async function takeNext(
  db: D1Database,
  { requestNumber, acceptsOneMore }: TakeNextRequest,
  mechanic: StaffMember,
  now: Date,
): Promise<TakeNextResult> {
  const { id, name } = mechanic;
  const stateOfTakenJob = { status: "in_repair", repairMechanic: { id, name } } as const;
  let jobs: readonly QueueJob[];
  try {
    // One batch is one transaction, so two mechanics never get the same job.
    const [, , openJobs] = await db.batch<JobRow>([
      // The queue rule. A test compares it with the function `jobsToTake`.
      db
        .prepare(
          `INSERT INTO job_event (job_id, staff_id, time, change, request_number)
           SELECT id, ?1, ?2, 'in_repair', ?3 FROM job
           WHERE status = 'waiting' AND (named_mechanic_id IS NULL OR named_mechanic_id = ?1)
             AND (?4 OR NOT EXISTS (
               SELECT 1 FROM job WHERE status = 'in_repair' AND repair_mechanic_id = ?1))
           ORDER BY id LIMIT 1`,
        )
        .bind(id, now.toISOString(), requestNumber, acceptsOneMore ? 1 : 0),
      db
        .prepare(
          `UPDATE job SET status = 'in_repair', repair_mechanic_id = ?
           WHERE changes() = 1 AND id = (SELECT job_id FROM job_event WHERE request_number = ?)`,
        )
        .bind(id, requestNumber),
      db.prepare(openJobsInOrder),
    ]);
    jobs = (openJobs?.results ?? []).map(readRow);
  } catch (error) {
    // A request that comes again fails, because its number is already in the history.
    const sameJob = await findJobOfRequest(db, requestNumber, stateOfTakenJob);
    if (sameJob === null) throw error;
    return { outcome: "taken", job: sameJob };
  }

  const takenJob = await findJobOfRequest(db, requestNumber, stateOfTakenJob);
  if (takenJob !== null) return { outcome: "taken", job: takenJob };
  // Without a waiting job, the question about the job in repair makes no sense.
  const jobInRepair = jobs.find(
    ({ status, repairMechanic }) => status === "in_repair" && repairMechanic?.id === id,
  );
  return jobInRepair === undefined || jobsToTake(id, jobs).length === 0
    ? { outcome: "no_job_waits", jobs }
    : { outcome: "has_job_in_repair", job: jobInRepair };
}

/**
 * The job that this request changed, or `null` if it changed nothing. A request that comes again gets
 * the same answer, so the job shows the state that it had directly after the change.
 */
async function findJobOfRequest(
  db: D1Database,
  requestNumber: string,
  firstState: Pick<QueueJob, "status" | "repairMechanic">,
): Promise<QueueJob | null> {
  const row = await db
    .prepare(`${queueJob} WHERE id = (SELECT job_id FROM job_event WHERE request_number = ?)`)
    .bind(requestNumber)
    .first<JobRow>();
  return row === null ? null : { ...readRow(row), ...firstState };
}

function readRow(row: JobRow): QueueJob {
  return {
    id: row.id,
    plate: row.plate,
    customerName: row.customerName,
    problem: row.problem,
    status: row.status,
    namedMechanic: readStaffName(row.namedMechanicId, row.namedMechanicName),
    repairMechanic: readStaffName(row.repairMechanicId, row.repairMechanicName),
  };
}

function readStaffName(id: number | null, name: string | null): StaffName | null {
  return id === null || name === null ? null : { id, name };
}
