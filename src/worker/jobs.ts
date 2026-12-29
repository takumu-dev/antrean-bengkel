import {
  type CancellationRequest,
  type CorrectionRequest,
  type HistoryChange,
  isOpenState,
  isStatusChange,
  type JobEvent,
  type JobWithHistory,
  type MechanicChangeRequest,
  type NewJob,
  type PlatesOfChange,
  type QueueJob,
  type ReturnRequest,
  type StaffJob,
  type StatusChangeRequest,
  type TakeNextRequest,
} from "../shared/job.ts";
import {
  jobsInRepairOf,
  jobsToTake,
  neededMechanic,
  type MechanicField,
} from "../shared/queue-rules.ts";
import { isFrontDesk, type StaffMember, type StaffName } from "../shared/staff.ts";
import {
  canReturn,
  correctionTimeMs,
  needsQuestion,
  permittedChanges,
  statusAfter,
} from "../shared/status-rules.ts";
import { availableMechanics } from "./access.ts";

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

interface ClosedJobRow extends JobRow {
  /** `null` for an open job. */
  readonly closingTime: string | null;
}

export type AddJobResult =
  | {
      /** "earlier_try_saved": the job has the first text of the form, and not the text of this request. */
      readonly outcome: "saved" | "plate_has_open_job" | "earlier_try_saved";
      /** The saved job, or the open job that is possibly the same motorcycle. */
      readonly job: QueueJob;
    }
  | { readonly outcome: "mechanic_unavailable" };

const stateOfNewJob = { status: "waiting", repairMechanic: null } as const;

/** All open jobs in queue order. */
export async function listOpenJobs(db: D1Database): Promise<readonly QueueJob[]> {
  const { results } = await db.prepare(openJobsInOrder).all<OpenJobRow>();
  return results.map(readRow);
}

/** The closed jobs that the front desk can open again. The newest one is first. */
export async function listReturnableJobs(db: D1Database, now: Date): Promise<readonly StaffJob[]> {
  // The day of a cancellation is never longer than the time for a correction of "collected".
  const { results } = await db
    .prepare(
      `SELECT returnable.*, closing_time AS closingTime
       FROM (${staffJob}) AS returnable JOIN job USING (id)
       WHERE closing_time > ? ORDER BY closing_time DESC, id DESC`,
    )
    .bind(new Date(now.getTime() - correctionTimeMs).toISOString())
    .all<ClosedJobRow>();
  return results.filter((row) => canReturn(readClosing(row), now)).map(readRow);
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
    // checks are in it too, because two people can add the same plate at one moment, and the owner can
    // stop the mechanic.
    await db.batch([
      db
        .prepare(
          `INSERT INTO job (plate, customer_name, problem, status, created_time, named_mechanic_id)
           SELECT ?1, ?3, ?4, 'waiting', ?5, ?7
           WHERE (?6 OR NOT EXISTS (SELECT 1 FROM job WHERE ${isSameMotorcycle}))
             AND (?7 IS NULL OR ?7 IN (SELECT id FROM (${availableMechanics})))`,
        )
        .bind(
          input.plate,
          earlierRequestNumbers,
          input.customerName,
          input.problem,
          time,
          input.acceptsSecondJob ? 1 : 0,
          input.namedMechanicId,
        ),
      db
        .prepare(
          `INSERT INTO job_event (job_id, staff_id, time, change, request_number, mechanic_id)
           SELECT last_insert_rowid(), ?, ?, 'added', ?, ? WHERE changes() = 1`,
        )
        .bind(staffId, time, input.requestNumber, input.namedMechanicId),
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
  if (openJob?.isOfEarlierTry === 1) {
    return { outcome: "earlier_try_saved", job: readRow(openJob) };
  }
  // Before the question about the open job, because "yes" to that question would not help.
  if (input.namedMechanicId !== null && !(await isAvailable(db, input.namedMechanicId))) {
    return { outcome: "mechanic_unavailable" };
  }
  if (openJob === null) throw new Error("The new job is not in the database");
  return { outcome: "plate_has_open_job", job: readRow(openJob) };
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
export function changeStatus(
  db: D1Database,
  jobId: number,
  request: StatusChangeRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult> {
  const stateAfter = { status: statusAfter(request.change) };
  return changeJob(db, jobId, request, stateAfter, (job) =>
    tryStatusChange(db, job, request, sender, now),
  );
}

/**
 * Gives a waiting job to a named mechanic, or removes the name. A job in repair or waiting for parts
 * gets a different repair mechanic, if its mechanic has no access any more.
 */
export function changeMechanic(
  db: D1Database,
  jobId: number,
  request: MechanicChangeRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult | { readonly outcome: "mechanic_unavailable" }> {
  return changeJob(db, jobId, request, {}, (job) =>
    tryMechanicChange(db, job, request, sender, now),
  );
}

/** The reasons to refuse a correction or a return, in addition to those of each change. */
export type FrontDeskRefusal =
  /** The front desk must choose a different person for this field. */
  | { readonly outcome: "mechanic_unavailable"; readonly field: MechanicField }
  /** The plate has this other open job. */
  | { readonly outcome: "plate_has_open_job"; readonly job: QueueJob }
  /** The time for the return is over. */
  | { readonly outcome: "too_late" };

/** Corrects an open job. The front desk can set each open status. */
export function correctJob(
  db: D1Database,
  jobId: number,
  request: CorrectionRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult | FrontDeskRefusal> {
  return changeJob<ChangeJobResult | FrontDeskRefusal>(db, jobId, request, {}, async (job) => {
    if (!isOpenState(job.status)) return { outcome: "not_permitted" };
    const { status, plate, customerName, problem, namedMechanicId, repairMechanicId } = request;
    // Each status except "waiting" needs a repair mechanic.
    if ((status === "waiting") !== (repairMechanicId === null)) return { outcome: "wrong_data" };
    const old = stateOf(job);
    const corrected = { plate, customerName, problem, status, namedMechanicId, repairMechanicId };
    const rows: HistoryRow[] = [];
    if (plate !== old.plate) {
      rows.push({ change: "plate_corrected", oldPlate: old.plate, newPlate: plate });
    }
    if (customerName !== old.customerName) rows.push({ change: "name_corrected" });
    if (problem !== old.problem) rows.push({ change: "corrected" });
    if (namedMechanicId !== old.namedMechanicId) {
      rows.push({ change: "named_mechanic_changed", mechanicId: namedMechanicId });
    }
    // The change to "waiting" also says that nobody does the repair any more.
    if (repairMechanicId !== null && repairMechanicId !== old.repairMechanicId) {
      rows.push({ change: "repair_mechanic_changed", mechanicId: repairMechanicId });
    }
    if (status !== old.status) rows.push({ change: status });
    // The person opened the form and changed nothing.
    if (rows.length === 0) return { outcome: "changed", job: await addHistory(db, job) };
    return saveState(db, job, corrected, rows, request, sender, now);
  });
}

/** The end of a job that the shop does not complete. The question "Are you sure?" is on the page. */
export function cancelJob(
  db: D1Database,
  jobId: number,
  request: CancellationRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult | FrontDeskRefusal> {
  return changeJob<ChangeJobResult | FrontDeskRefusal>(db, jobId, request, {}, async (job) => {
    if (!isOpenState(job.status)) return { outcome: "not_permitted" };
    const cancelled = { ...stateOf(job), status: "cancelled" } as const;
    return saveState(db, job, cancelled, [{ change: "cancelled" }], request, sender, now);
  });
}

/**
 * Opens a closed job again. A cancelled job gets the status before the cancellation, and a collected
 * job is ready.
 */
export function returnJob(
  db: D1Database,
  jobId: number,
  request: ReturnRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult | FrontDeskRefusal> {
  return changeJob<ChangeJobResult | FrontDeskRefusal>(db, jobId, request, {}, async (job) => {
    if (isOpenState(job.status)) return { outcome: "not_permitted" };
    const closed = await db
      .prepare("SELECT status, closing_time AS closingTime FROM job WHERE id = ? AND version = ?")
      .bind(job.id, job.version)
      .first<Pick<ClosedJobRow, "status" | "closingTime">>();
    // Another person returned the job at the same moment. It is not too late.
    if (closed === null) return undefined;
    if (!canReturn(readClosing(closed), now)) return { outcome: "too_late" };

    const isCancelled = job.status === "cancelled";
    // The cancellation is the last change of a cancelled job.
    const status = isCancelled ? (await readOldState(db, job, job.version - 1)).status : "ready";
    const rows: HistoryRow[] = [{ change: isCancelled ? "returned" : "ready" }];
    let returned: JobData = { ...stateOf(job), status };
    const { mechanicId } = request;
    if (mechanicId !== undefined) {
      const needed = neededMechanic(status);
      // Somebody must complete a repair.
      if (needed === undefined || (needed === "repairMechanic" && mechanicId === null)) {
        return { outcome: "wrong_data" };
      }
      if (mechanicId !== (job[needed]?.id ?? null)) {
        returned = { ...returned, [idOf[needed]]: mechanicId };
        rows.push({ change: mechanicChanges[needed].change, mechanicId });
      }
    }
    return saveState(db, job, returned, rows, request, sender, now);
  });
}

/**
 * `tryChange` gets the job with the version of the request. It returns `undefined` if the job is
 * changed, or if another person changed it first.
 */
async function changeJob<Refusal>(
  db: D1Database,
  jobId: number,
  request: Pick<StatusChangeRequest, "requestNumber" | "version">,
  stateAfter: Partial<StaffJob>,
  tryChange: (job: StaffJob) => Promise<Refusal | undefined>,
): Promise<ChangeJobResult | Refusal> {
  let refusal: ChangeJobResult | Refusal | undefined;
  try {
    const row = await db.prepare(`${staffJob} WHERE id = ?`).bind(jobId).first<JobRow>();
    if (row === null) return { outcome: "unknown_job" };
    if (row.version === request.version) refusal = await tryChange(readRow(row));
  } catch (error) {
    // The number of the request is already in the history of a different job.
    if ((await findJobOfRequest(db, request.requestNumber, {})) === null) throw error;
    refusal = { outcome: "wrong_data" };
  }
  // The server can already have done this request: before, or at the same moment. Then this try was
  // refused, because the job has a new version.
  const changedJob = await findJobOfRequest(db, request.requestNumber, stateAfter);
  if (changedJob?.id === jobId) {
    return { outcome: "changed", job: await addHistory(db, changedJob) };
  }
  if (refusal !== undefined) return refusal;
  const job = await findJob(db, jobId);
  return job === null ? { outcome: "unknown_job" } : { outcome: "job_changed", job };
}

async function tryStatusChange(
  db: D1Database,
  job: StaffJob,
  { requestNumber, change, version, acceptsOneMore }: StatusChangeRequest,
  sender: StaffMember,
  now: Date,
): Promise<ChangeJobResult | undefined> {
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
      .bind(sender.id, time, change, requestNumber, job.id, version, mustAsk ? 1 : 0),
    db
      .prepare(
        `UPDATE job SET status = ?1, version = version + 1,
           ready_time = CASE ?2 WHEN 'ready' THEN ?3 WHEN 'ready_undone' THEN NULL ELSE ready_time END,
           closing_time = CASE ?2 WHEN 'collected' THEN ?3 ELSE closing_time END
         WHERE changes() = 1 AND id = ?4`,
      )
      .bind(statusAfter(change), change, time, job.id),
    db.prepare(openJobsInOrder),
  ]);
  if (!mustAsk) return undefined;
  const jobs = (openJobs?.results ?? []).map(readRow);
  const isSameVersion = jobs.some((other) => other.id === job.id && other.version === version);
  const jobsInRepair = jobsInRepairOf(sender.id, jobs);
  return isSameVersion && jobsInRepair.length > 0
    ? { outcome: "has_job_in_repair", jobs: jobsInRepair }
    : undefined;
}

/** What a change of the mechanic does in the database. */
const mechanicChanges = {
  namedMechanic: { column: "named_mechanic_id", change: "named_mechanic_changed" },
  repairMechanic: { column: "repair_mechanic_id", change: "repair_mechanic_changed" },
} as const;

async function tryMechanicChange(
  db: D1Database,
  job: StaffJob,
  { requestNumber, mechanicId, version }: MechanicChangeRequest,
  sender: StaffMember,
  now: Date,
): Promise<
  { readonly outcome: "not_permitted" | "wrong_data" | "mechanic_unavailable" } | undefined
> {
  const needed = neededMechanic(job.status);
  if (needed === undefined) return { outcome: "not_permitted" };
  const oldMechanic = job[needed];
  // Somebody must complete a repair.
  if (needed === "repairMechanic" && mechanicId === null) return { outcome: "wrong_data" };
  if (mechanicId === (oldMechanic?.id ?? null)) return { outcome: "wrong_data" };
  // A mechanic with access keeps the repair.
  const stoppedId = needed === "repairMechanic" ? (oldMechanic?.id ?? null) : null;

  const { column, change } = mechanicChanges[needed];
  // One batch is one transaction. The two mechanics can lose the access, or get it again, at the same
  // moment, so the checks are in the statement.
  const [, , jobWithOldVersion] = await db.batch([
    db
      .prepare(
        `INSERT INTO job_event
           (job_id, staff_id, time, change, request_number, job_version, mechanic_id)
         SELECT id, ?1, ?2, ?3, ?4, version + 1, ?5 FROM job
         WHERE id = ?6 AND version = ?7
           AND (?5 IS NULL OR ?5 IN (SELECT id FROM (${availableMechanics})))
           AND NOT EXISTS (SELECT 1 FROM staff WHERE id = ?8 AND pin_hash IS NOT NULL)`,
      )
      .bind(
        sender.id,
        now.toISOString(),
        change,
        requestNumber,
        mechanicId,
        job.id,
        version,
        stoppedId,
      ),
    db
      .prepare(`UPDATE job SET ${column} = ?, version = version + 1 WHERE changes() = 1 AND id = ?`)
      .bind(mechanicId, job.id),
    db.prepare("SELECT 1 FROM job WHERE id = ? AND version = ?").bind(job.id, version),
  ]);
  if (jobWithOldVersion?.results.length !== 1) return undefined;
  return stoppedId !== null && (await hasAccess(db, stoppedId))
    ? { outcome: "not_permitted" }
    : { outcome: "mechanic_unavailable" };
}

/** All data of a job that a correction, a cancellation or a return can change. */
interface JobData extends Pick<StaffJob, "plate" | "customerName" | "problem" | "status"> {
  readonly namedMechanicId: number | null;
  readonly repairMechanicId: number | null;
}

type HistoryRow = PlatesOfChange & { readonly mechanicId?: number | null };

const idOf = { namedMechanic: "namedMechanicId", repairMechanic: "repairMechanicId" } as const;

function stateOf(job: StaffJob): JobData {
  return {
    plate: job.plate,
    customerName: job.customerName,
    problem: job.problem,
    status: job.status,
    namedMechanicId: job.namedMechanic?.id ?? null,
    repairMechanicId: job.repairMechanic?.id ?? null,
  };
}

interface MechanicCheck {
  readonly field: MechanicField;
  readonly id: number;
  /** The job keeps this mechanic, who can be stopped, but not removed. */
  readonly isKept: boolean;
}

/**
 * A new mechanic must have access. A mechanic whom the job already had must not be removed, if the job
 * did not need this person before: a removal that is complete must not get a new job to move.
 */
function findMechanicChecks(old: JobData, next: JobData): readonly MechanicCheck[] {
  return (["namedMechanic", "repairMechanic"] as const).flatMap((field) => {
    const id = next[idOf[field]];
    const isKept = id === old[idOf[field]];
    const isNeededNow = neededMechanic(next.status) === field;
    const wasNeeded = neededMechanic(old.status) === field;
    return id === null || (isKept && (wasNeeded || !isNeededNow)) ? [] : [{ field, id, isKept }];
  });
}

/** The checks that fail. `list` is the parameter with the list of all checks. */
function failedMechanicChecks(list: string): string {
  return `SELECT value ->> 'field' AS field FROM json_each(${list}) AS mechanic_check
    WHERE NOT EXISTS (
      SELECT 1 FROM staff WHERE id = value ->> 'id' AND (
        id IN (SELECT id FROM (${availableMechanics}))
        OR (value ->> 'isKept' AND removed_time IS NULL)))`;
}

/**
 * Saves the new state of the job, and one row of its history for each change. Returns `undefined` if
 * the job is changed, or if another person changed it first.
 */
async function saveState(
  db: D1Database,
  job: StaffJob,
  next: JobData,
  rows: readonly HistoryRow[],
  request: CancellationRequest | ReturnRequest,
  sender: StaffMember,
  now: Date,
): Promise<FrontDeskRefusal | undefined> {
  const time = now.toISOString();
  const mechanicChecks = JSON.stringify(findMechanicChecks(stateOf(job), next));
  // Only a closed job that opens again asks about the other job.
  const mustAsk = "acceptsSecondJob" in request && !request.acceptsSecondJob;
  const otherOpenJob = `${isOpen} AND plate = ?1 AND id <> ?2`;
  // One batch is one transaction. The checks before it are correct for this version of the job only,
  // and the owner can remove a mechanic at the same moment, so these checks are in the statement.
  await db.batch([
    db
      .prepare(
        // The first row has the number of the request. The column permits each number one time only.
        `INSERT INTO job_event (job_id, staff_id, time, change, request_number, job_version,
           mechanic_id, old_plate, new_plate)
         SELECT job.id, ?3, ?4, value ->> 'change', ?5 || iif(key = 0, '', '/' || key), version + 1,
           value ->> 'mechanicId', value ->> 'oldPlate', value ->> 'newPlate'
         FROM job, json_each(?6)
         WHERE job.id = ?2 AND version = ?7
           AND NOT EXISTS (${failedMechanicChecks("?8")})
           AND NOT (?9 AND EXISTS (SELECT 1 FROM job WHERE ${otherOpenJob}))
         ORDER BY key`,
      )
      .bind(
        next.plate,
        job.id,
        sender.id,
        time,
        request.requestNumber,
        JSON.stringify(rows),
        request.version,
        mechanicChecks,
        mustAsk ? 1 : 0,
      ),
    db
      .prepare(
        `UPDATE job SET plate = ?1, customer_name = ?2, problem = ?3, status = ?4,
           named_mechanic_id = ?5, repair_mechanic_id = ?6, version = version + 1,
           ready_time = CASE
             WHEN ?4 = 'ready' THEN coalesce(ready_time, ?7)
             WHEN ?4 = 'cancelled' THEN ready_time END,
           closing_time = CASE WHEN ?4 = 'cancelled' THEN ?7 END
         WHERE changes() > 0 AND id = ?8`,
      )
      .bind(
        next.plate,
        next.customerName,
        next.problem,
        next.status,
        next.namedMechanicId,
        next.repairMechanicId,
        time,
        job.id,
      ),
  ]);

  const newest = await db
    .prepare("SELECT version FROM job WHERE id = ?")
    .bind(job.id)
    .first<Pick<StaffJob, "version">>();
  if (newest?.version !== request.version) return undefined;
  // Before the question about the open job, because "yes" to that question would not help.
  const failedCheck = await db
    .prepare(failedMechanicChecks("?"))
    .bind(mechanicChecks)
    .first<Pick<MechanicCheck, "field">>();
  if (failedCheck !== null) return { outcome: "mechanic_unavailable", field: failedCheck.field };
  const openJob = await db
    .prepare(`${staffJob} WHERE ${otherOpenJob} ORDER BY id LIMIT 1`)
    .bind(next.plate, job.id)
    .first<OpenJobRow>();
  return openJob === null ? undefined : { outcome: "plate_has_open_job", job: readRow(openJob) };
}

async function isAvailable(db: D1Database, mechanicId: number): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 FROM (${availableMechanics}) WHERE id = ?`)
    .bind(mechanicId)
    .first();
  return row !== null;
}

async function hasAccess(db: D1Database, staffId: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM staff WHERE id = ? AND pin_hash IS NOT NULL")
    .bind(staffId)
    .first();
  return row !== null;
}

/** The history until this version of the job. A newer change can come between two reads. */
async function addHistory(db: D1Database, job: StaffJob): Promise<JobWithHistory> {
  const { results } = await db
    .prepare(
      `SELECT time, change, (SELECT name FROM staff WHERE staff.id = staff_id) AS staffName,
         (SELECT name FROM staff WHERE staff.id = mechanic_id) AS mechanicName,
         old_plate AS oldPlate, new_plate AS newPlate
       FROM job_event WHERE job_id = ? AND job_version <= ? ORDER BY id`,
    )
    .bind(job.id, job.version)
    .all<JobEvent>();
  return { ...job, history: results };
}

/**
 * The job that this request changed, or `null` if it changed nothing. A request that comes again gets
 * the same answer, so the job shows the state that it had directly after the change. Only the plate,
 * the customer name and the problem are always the newest ones, because the history has no old names.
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
  if (row === null) return null;
  const job = readRow(row);
  const oldState =
    row.jobVersion === job.version ? {} : await readOldState(db, job, row.jobVersion);
  return { ...job, ...oldState, version: row.jobVersion, ...firstState };
}

interface OldChange {
  readonly change: HistoryChange;
  readonly staffId: number;
  readonly staffName: string;
  readonly mechanicId: number | null;
  readonly mechanicName: string | null;
}

/** The state that the job had with this version. The history has each change. */
async function readOldState(
  db: D1Database,
  { id }: StaffJob,
  version: number,
): Promise<Pick<StaffJob, "status" | "namedMechanic" | "repairMechanic">> {
  const { results } = await db
    .prepare(
      `SELECT change, staff_id AS staffId, mechanic_id AS mechanicId,
         (SELECT name FROM staff WHERE staff.id = staff_id) AS staffName,
         (SELECT name FROM staff WHERE staff.id = mechanic_id) AS mechanicName
       FROM job_event WHERE job_id = ? AND job_version <= ? ORDER BY id`,
    )
    .bind(id, version)
    .all<OldChange>();
  let status: StaffJob["status"] = "waiting";
  let statusBeforeCancellation: StaffJob["status"] = status;
  let namedMechanic: StaffName | null = null;
  let repairMechanic: StaffName | null = null;
  for (const { change, staffId, staffName, mechanicId, mechanicName } of results) {
    if (isStatusChange(change)) status = statusAfter(change);
    if (change === "cancelled") {
      statusBeforeCancellation = status;
      status = change;
    }
    if (change === "returned") status = statusBeforeCancellation;
    // A correction by the front desk.
    if (change === "waiting") {
      status = change;
      repairMechanic = null;
    }
    // The person who takes the job. A later "in repair" continues the same repair. Before the "in
    // repair" of a correction, the history has the mechanic.
    if (change === "in_repair") repairMechanic ??= { id: staffId, name: staffName };
    const mechanic = readStaffName(mechanicId, mechanicName);
    if (change === "added" || change === "named_mechanic_changed") namedMechanic = mechanic;
    if (change === "repair_mechanic_changed") repairMechanic = mechanic;
  }
  return { status, namedMechanic, repairMechanic };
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

function readClosing({ status, closingTime }: Pick<ClosedJobRow, "status" | "closingTime">) {
  return { status, closingTime: closingTime === null ? null : new Date(closingTime) };
}

function readStaffName(id: number | null, name: string | null): StaffName | null {
  return id === null || name === null ? null : { id, name };
}
