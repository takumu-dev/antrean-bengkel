import type {
  JobEvent,
  JobWithHistory,
  NewJob,
  QueueJob,
  StaffJob,
  StatusChangeRequest,
  TakeNextRequest,
} from "../shared/job.ts";
import { jobsInRepairOf, jobsToTake } from "../shared/queue-rules.ts";
import { isFrontDesk, type StaffMember, type StaffName } from "../shared/staff.ts";
import { needsQuestion, permittedChanges, statusAfter } from "../shared/status-rules.ts";

const staffJob = `SELECT id, plate, customer_name AS customerName, problem, status, version,
  named_mechanic_id AS namedMechanicId,
  (SELECT name FROM staff WHERE staff.id = named_mechanic_id) AS namedMechanicName,
  repair_mechanic_id AS repairMechanicId,
  (SELECT name FROM staff WHERE staff.id = repair_mechanic_id) AS repairMechanicName
  FROM job`;
const isOpen = "status NOT IN ('collected', 'cancelled')";
const openJobsInOrder = `${staffJob} WHERE ${isOpen} ORDER BY id`;
/** ?1 is the plate, and ?2 is the list of the request numbers of earlier tries of the same form. */
const isOfEarlierTry = `id IN (
  SELECT job_id FROM job_event WHERE request_number IN (SELECT value FROM json_each(?2)))`;
/** The person did not see that an earlier try is saved, and possibly corrected its plate. */
const isSameMotorcycle = `${isOpen} AND (plate = ?1 OR ${isOfEarlierTry})`;

interface JobRow<Status = StaffJob["status"]> extends Omit<
  StaffJob,
  "status" | "namedMechanic" | "repairMechanic"
> {
  readonly status: Status;
  readonly namedMechanicId: number | null;
  readonly namedMechanicName: string | null;
  readonly repairMechanicId: number | null;
  readonly repairMechanicName: string | null;
}

type OpenJobRow = JobRow<QueueJob["status"]>;

export interface AddJobResult {
  /** "earlier_try_saved": the job has the first text of the form, and not the text of this request. */
  readonly outcome: "saved" | "plate_has_open_job" | "earlier_try_saved";
  /** The saved job, or the open job that is possibly the same motorcycle. */
  readonly job: QueueJob;
}

const stateOfNewJob = { status: "waiting", repairMechanic: null } as const;

/** All open jobs in queue order. */
export async function listOpenJobs(db: D1Database): Promise<readonly QueueJob[]> {
  const { results } = await db.prepare(openJobsInOrder).all<OpenJobRow>();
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
       FROM (${staffJob} WHERE ${isSameMotorcycle}) AS open_job
       ORDER BY isOfEarlierTry DESC, id LIMIT 1`,
    )
    .bind(input.plate, earlierRequestNumbers)
    .first<OpenJobRow & { readonly isOfEarlierTry: number }>();
  if (openJob === null) throw new Error("The new job is not in the database");
  return {
    outcome: openJob.isOfEarlierTry === 1 ? "earlier_try_saved" : "plate_has_open_job",
    job: readRow(openJob),
  };
}

export type TakeNextResult =
  | { readonly outcome: "taken"; readonly job: QueueJob }
  /** All jobs that the mechanic has in repair. */
  | { readonly outcome: "has_job_in_repair"; readonly jobs: readonly QueueJob[] }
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
    const [, , openJobs] = await db.batch<OpenJobRow>([
      // The queue rule. A test compares it with the function `jobsToTake`.
      db
        .prepare(
          `INSERT INTO job_event (job_id, staff_id, time, change, request_number, job_version)
           SELECT id, ?1, ?2, 'in_repair', ?3, version + 1 FROM job
           WHERE status = 'waiting' AND (named_mechanic_id IS NULL OR named_mechanic_id = ?1)
             AND (?4 OR NOT EXISTS (
               SELECT 1 FROM job WHERE status = 'in_repair' AND repair_mechanic_id = ?1))
           ORDER BY id LIMIT 1`,
        )
        .bind(id, now.toISOString(), requestNumber, acceptsOneMore ? 1 : 0),
      db
        .prepare(
          `UPDATE job SET status = 'in_repair', repair_mechanic_id = ?, version = version + 1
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
  // Without a waiting job, the question about the jobs in repair makes no sense.
  const jobsInRepair = jobsInRepairOf(id, jobs);
  return jobsInRepair.length === 0 || jobsToTake(id, jobs).length === 0
    ? { outcome: "no_job_waits", jobs }
    : { outcome: "has_job_in_repair", jobs: jobsInRepair };
}

/** Returns `null` if no job has this number. */
export async function findJob(db: D1Database, jobId: number): Promise<JobWithHistory | null> {
  const row = await db.prepare(`${staffJob} WHERE id = ?`).bind(jobId).first<JobRow>();
  return row === null ? null : addHistory(db, readRow(row));
}

export type ChangeJobResult =
  | { readonly outcome: "changed" | "job_changed"; readonly job: JobWithHistory }
  | { readonly outcome: "has_job_in_repair"; readonly jobs: readonly QueueJob[] }
  | { readonly outcome: "not_permitted" | "unknown_job" | "wrong_data" };

/** Makes one of the normal changes of section 5.1 of the specification. */
export async function changeJob(
  db: D1Database,
  jobId: number,
  request: StatusChangeRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult> {
  let refusal: ChangeJobResult | undefined;
  try {
    refusal = await tryChange(db, jobId, request, sender, now);
  } catch (error) {
    // The number of the request is already in the history of a different job.
    if ((await findJobOfRequest(db, request.requestNumber, {})) === null) throw error;
    refusal = { outcome: "wrong_data" };
  }
  // The server can already have done this request: before, or at the same moment. Then this try was
  // refused, because the job has a new version.
  const changedJob = await findChangedJob(db, jobId, request);
  if (changedJob !== null) return { outcome: "changed", job: changedJob };
  if (refusal !== undefined) return refusal;
  const job = await findJob(db, jobId);
  return job === null ? { outcome: "unknown_job" } : { outcome: "job_changed", job };
}

/** Returns `undefined` if the job is changed, or if another person changed it first. */
async function tryChange(
  db: D1Database,
  jobId: number,
  { requestNumber, change, version, acceptsOneMore }: StatusChangeRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult | undefined> {
  const row = await db.prepare(`${staffJob} WHERE id = ?`).bind(jobId).first<JobRow>();
  if (row === null) return { outcome: "unknown_job" };
  if (row.version !== version) return undefined;
  const job = readRow(row);
  const person = { id: sender.id, isFrontDesk: isFrontDesk(sender) };
  if (!permittedChanges(job, person).includes(change)) return { outcome: "not_permitted" };

  const mustAsk = !acceptsOneMore && needsQuestion(change, job, sender.id);
  const time = now.toISOString();
  // One batch is one transaction. The checks above are correct for this version of the job only, so
  // the version is in the statement too.
  const [, , openJobs] = await db.batch<OpenJobRow>([
    db
      .prepare(
        `INSERT INTO job_event (job_id, staff_id, time, change, request_number, job_version)
         SELECT id, ?1, ?2, ?3, ?4, version + 1 FROM job
         WHERE id = ?5 AND version = ?6
           AND NOT (?7 AND EXISTS (
             SELECT 1 FROM job WHERE status = 'in_repair' AND repair_mechanic_id = ?1))`,
      )
      .bind(sender.id, time, change, requestNumber, jobId, version, mustAsk ? 1 : 0),
    db
      .prepare(
        `UPDATE job SET status = ?1, version = version + 1,
           ready_time = CASE ?2 WHEN 'ready' THEN ?3 WHEN 'ready_undone' THEN NULL ELSE ready_time END,
           closing_time = CASE ?2 WHEN 'collected' THEN ?3 ELSE closing_time END
         WHERE changes() = 1 AND id = ?4`,
      )
      .bind(statusAfter(change), change, time, jobId),
    db.prepare(openJobsInOrder),
  ]);
  if (!mustAsk) return undefined;
  const jobs = (openJobs?.results ?? []).map(readRow);
  const isSameVersion = jobs.some((other) => other.id === jobId && other.version === version);
  const jobsInRepair = jobsInRepairOf(sender.id, jobs);
  return isSameVersion && jobsInRepair.length > 0
    ? { outcome: "has_job_in_repair", jobs: jobsInRepair }
    : undefined;
}

/** The job directly after this request changed it, or `null` if the request changed nothing. */
async function findChangedJob(
  db: D1Database,
  jobId: number,
  { requestNumber, change }: StatusChangeRequest,
): Promise<JobWithHistory | null> {
  const job = await findJobOfRequest(db, requestNumber, { status: statusAfter(change) });
  return job?.id === jobId ? addHistory(db, job) : null;
}

/** The history until this version of the job. A newer change can come between two reads. */
async function addHistory(db: D1Database, job: StaffJob): Promise<JobWithHistory> {
  const { results } = await db
    .prepare(
      `SELECT time, change, (SELECT name FROM staff WHERE staff.id = staff_id) AS staffName
       FROM job_event WHERE job_id = ? AND job_version <= ? ORDER BY id`,
    )
    .bind(job.id, job.version)
    .all<JobEvent>();
  return { ...job, history: results };
}

/**
 * The job that this request changed, or `null` if it changed nothing. A request that comes again gets
 * the same answer, so the job shows the state that it had directly after the change.
 */
async function findJobOfRequest<State extends Partial<StaffJob>>(
  db: D1Database,
  requestNumber: string,
  firstState: State,
): Promise<(StaffJob & State) | null> {
  const row = await db
    .prepare(
      `SELECT changed_job.*, job_version AS jobVersion
       FROM job_event JOIN (${staffJob}) AS changed_job ON changed_job.id = job_id
       WHERE request_number = ?`,
    )
    .bind(requestNumber)
    .first<JobRow & { readonly jobVersion: number }>();
  return row === null ? null : { ...readRow(row), version: row.jobVersion, ...firstState };
}

function readRow<Status>(row: JobRow<Status>): Omit<StaffJob, "status"> & { status: Status } {
  return {
    id: row.id,
    plate: row.plate,
    customerName: row.customerName,
    problem: row.problem,
    status: row.status,
    namedMechanic: readStaffName(row.namedMechanicId, row.namedMechanicName),
    repairMechanic: readStaffName(row.repairMechanicId, row.repairMechanicName),
    version: row.version,
  };
}

function readStaffName(id: number | null, name: string | null): StaffName | null {
  return id === null || name === null ? null : { id, name };
}
