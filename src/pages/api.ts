import {
  isHistoryChange,
  isJobState,
  isOpenState,
  type CancellationRequest,
  type CorrectionRequest,
  type JobEvent,
  type JobWithHistory,
  type MechanicChangeRequest,
  type NewJob,
  type QueueJob,
  type ReturnRequest,
  type StaffJob,
  type StatusChangeRequest,
  type TakeNextRequest,
} from "../shared/job.ts";
import type { MechanicField } from "../shared/queue-rules.ts";
import type { NewStaffMember, StaffRecord } from "../shared/staff-record.ts";
import {
  isStaffRole,
  staffIdHeader,
  type SetupRequest,
  type SignInRequest,
  type StaffMember,
  type StaffName,
} from "../shared/staff.ts";

/** On a weak connection a request can stay open for minutes. Then it counts as failed. */
const longestWaitMs = 15_000;

const signInEvents = new EventTarget();

/**
 * Calls `listener` when the server refuses a request because the person of this page is not signed in
 * any more. Returns a function that stops this.
 */
export function onRefusedSignIn(listener: () => void): () => void {
  signInEvents.addEventListener("refused", listener);
  return () => {
    signInEvents.removeEventListener("refused", listener);
  };
}

export interface QueueAnswer {
  readonly jobs: readonly QueueJob[];
  /** The numbers of the jobs that need another mechanic. Only the front desk gets them. */
  readonly jobIdsToMove: readonly number[];
  /** The mechanics who can get a job. Only the front desk gets them. */
  readonly mechanics: readonly StaffName[];
  /** The closed jobs that can come back, the newest one first. Only the front desk gets them. */
  readonly returnableJobs: readonly StaffJob[];
}

/** Returns `undefined` if the server cannot be reached or does not give a correct answer. */
export async function fetchQueue(): Promise<QueueAnswer | undefined> {
  const answer = await send("/api/jobs");
  const jobs = readJobs(answer?.body);
  const ids = readProperty(answer?.body, "jobIdsToMove") ?? [];
  const mechanics = readProperty(answer?.body, "mechanics") ?? [];
  const returnableJobs = readProperty(answer?.body, "returnableJobs") ?? [];
  if (jobs === undefined || !Array.isArray(ids) || !Array.isArray(mechanics)) return undefined;
  if (!Array.isArray(returnableJobs) || !returnableJobs.every(isStaffJob)) return undefined;
  return ids.every((id) => typeof id === "number") && mechanics.every(isStaffName)
    ? { jobs, jobIdsToMove: ids, mechanics, returnableJobs }
    : undefined;
}

/** Returns `undefined` if the server cannot be reached or does not give a correct answer. */
export async function fetchJob(jobId: number): Promise<JobWithHistory | "unknown" | undefined> {
  const answer = await send(`/api/jobs/${jobId.toString()}`);
  return answer?.status === 404 ? "unknown" : readJob(answer?.body);
}

/** Returns `undefined` if the server cannot be reached or does not give a correct answer. */
export async function fetchSession(): Promise<StaffMember | "signed_out" | undefined> {
  // This is the check after a refused request, so it must not cause a new one.
  const answer = await request("/api/session");
  if (isRefusedSignIn(answer)) return "signed_out";
  return isStaffMember(answer?.body) ? answer.body : undefined;
}

export type SignInResult =
  | { readonly outcome: "signed_in"; readonly person: StaffMember }
  | { readonly outcome: "wrong_name_or_pin" | "wrong_code" | "name_taken" | "no_answer" }
  | { readonly outcome: "locked" | "address_locked"; readonly lockEnd: Date };

export function signIn(input: SignInRequest): Promise<SignInResult> {
  return sendSignIn("/api/sign-in", input);
}

/** Adds an owner, or gives a new PIN to an owner. The owner is then signed in. */
export function setUpOwner(input: SetupRequest): Promise<SignInResult> {
  return sendSignIn("/api/setup", input);
}

async function sendSignIn(address: string, input: SignInRequest): Promise<SignInResult> {
  const answer = await request(address, post(input));
  if (answer?.status === 200 && isStaffMember(answer.body)) {
    return { outcome: "signed_in", person: answer.body };
  }
  const error = readProperty(answer?.body, "error");
  const lockEnd = readProperty(answer?.body, "lockEnd");
  if ((error === "locked" || error === "address_locked") && typeof lockEnd === "string") {
    return { outcome: error, lockEnd: new Date(lockEnd) };
  }
  if (error === "wrong_name_or_pin" || error === "wrong_code" || error === "name_taken") {
    return { outcome: error };
  }
  return { outcome: "no_answer" };
}

/**
 * "refused": the person of this page is not signed in any more. A different person possibly is, and
 * stays signed in.
 */
export async function signOut(staffId: number): Promise<"signed_out" | "refused" | "no_answer"> {
  const answer = await sendChange("/api/sign-out", {}, staffId);
  if (isRefusedSignIn(answer)) return "refused";
  return answer?.status === 200 ? "signed_out" : "no_answer";
}

export type SaveResult =
  | {
      readonly outcome: "saved" | "plate_has_open_job" | "earlier_try_saved";
      readonly job: QueueJob;
    }
  | { readonly outcome: "mechanic_unavailable" | "not_saved" };

/** The job is saved only if the server says so. */
export async function saveNewJob(input: NewJob, staffId: number): Promise<SaveResult> {
  const answer = await sendChange("/api/jobs", input, staffId);
  if (answer?.status === 201 && isQueueJob(answer.body)) {
    return { outcome: "saved", job: answer.body };
  }
  const error = readProperty(answer?.body, "error");
  if (error === "mechanic_unavailable") return { outcome: error };
  const openJob = readProperty(answer?.body, "job");
  if (answer?.status === 409 && isQueueJob(openJob)) {
    const isOfEarlierTry = error === "earlier_try_saved";
    return { outcome: isOfEarlierTry ? "earlier_try_saved" : "plate_has_open_job", job: openJob };
  }
  return { outcome: "not_saved" };
}

export type TakeNextResult =
  | { readonly outcome: "taken"; readonly job: QueueJob }
  | {
      readonly outcome: "has_job_in_repair" | "no_job_waits";
      readonly jobs: readonly QueueJob[];
    }
  | { readonly outcome: "not_saved" };

/** The mechanic has the job only if the server says so. */
export async function takeNextJob(
  input: TakeNextRequest,
  staffId: number,
): Promise<TakeNextResult> {
  const answer = await sendChange("/api/jobs/take-next", input, staffId);
  if (answer?.status === 200 && isQueueJob(answer.body)) {
    return { outcome: "taken", job: answer.body };
  }
  if (answer?.status === 409) {
    const error = readProperty(answer.body, "error");
    const jobs = readJobs(answer.body);
    if (jobs !== undefined && (error === "has_job_in_repair" || error === "no_job_waits")) {
      return { outcome: error, jobs };
    }
  }
  return { outcome: "not_saved" };
}

export type ChangeStatusResult =
  /** "job_changed": another person changed the job first, and this is the new data. */
  | { readonly outcome: "changed" | "job_changed"; readonly job: JobWithHistory }
  | { readonly outcome: "has_job_in_repair"; readonly jobs: readonly QueueJob[] }
  | { readonly outcome: "not_saved" };

/** The status is changed only if the server says so. */
export async function changeStatus(
  jobId: number,
  input: StatusChangeRequest,
  staffId: number,
): Promise<ChangeStatusResult> {
  const answer = await sendChange(`/api/jobs/${jobId.toString()}/changes`, input, staffId);
  if (answer?.status === 200) {
    const job = readJob(answer.body);
    if (job !== undefined) return { outcome: "changed", job };
  }
  if (answer?.status === 409) {
    const error = readProperty(answer.body, "error");
    const jobs = readJobs(answer.body);
    if (error === "has_job_in_repair" && jobs !== undefined) return { outcome: error, jobs };
    const newJob = readJob(readProperty(answer.body, "job"));
    if (error === "job_changed" && newJob !== undefined) return { outcome: error, job: newJob };
  }
  return { outcome: "not_saved" };
}

export type ChangeMechanicResult =
  /** "job_changed": another person changed the job first, and this is the new data. */
  | { readonly outcome: "changed" | "job_changed"; readonly job: JobWithHistory }
  /** "not_permitted": the mechanic of a job in repair has access again. */
  | { readonly outcome: "mechanic_unavailable" | "not_permitted" | "not_saved" };

/** The mechanic is changed only if the server says so. */
export async function changeMechanic(
  jobId: number,
  input: MechanicChangeRequest,
  staffId: number,
): Promise<ChangeMechanicResult> {
  const answer = await sendChange(`/api/jobs/${jobId.toString()}/mechanic`, input, staffId);
  if (answer?.status === 200) {
    const job = readJob(answer.body);
    if (job !== undefined) return { outcome: "changed", job };
  }
  const error = readProperty(answer?.body, "error");
  if (error === "mechanic_unavailable" || error === "not_permitted") return { outcome: error };
  const newJob = readJob(readProperty(answer?.body, "job"));
  return error === "job_changed" && newJob !== undefined
    ? { outcome: error, job: newJob }
    : { outcome: "not_saved" };
}

export type FrontDeskChangeResult =
  /** "job_changed": another person changed the job first, and this is the new data. */
  | { readonly outcome: "changed" | "job_changed"; readonly job: JobWithHistory }
  /** This field needs a different person. */
  | { readonly outcome: "mechanic_unavailable"; readonly field: MechanicField }
  | { readonly outcome: "plate_has_open_job"; readonly job: QueueJob }
  | { readonly outcome: "too_late" | "not_saved" };

/** The job is corrected only if the server says so. */
export function correctJob(
  jobId: number,
  input: CorrectionRequest,
  staffId: number,
): Promise<FrontDeskChangeResult> {
  return sendFrontDeskChange(jobId, "correction", input, staffId);
}

/** The job is cancelled only if the server says so. */
export function cancelJob(
  jobId: number,
  input: CancellationRequest,
  staffId: number,
): Promise<FrontDeskChangeResult> {
  return sendFrontDeskChange(jobId, "cancellation", input, staffId);
}

/** The job is open again only if the server says so. */
export function returnJob(
  jobId: number,
  input: ReturnRequest,
  staffId: number,
): Promise<FrontDeskChangeResult> {
  return sendFrontDeskChange(jobId, "return", input, staffId);
}

async function sendFrontDeskChange(
  jobId: number,
  change: "correction" | "cancellation" | "return",
  input: CorrectionRequest | CancellationRequest | ReturnRequest,
  staffId: number,
): Promise<FrontDeskChangeResult> {
  const answer = await sendChange(`/api/jobs/${jobId.toString()}/${change}`, input, staffId);
  if (answer?.status === 200) {
    const job = readJob(answer.body);
    if (job !== undefined) return { outcome: "changed", job };
  }
  if (answer?.status === 409) {
    const error = readProperty(answer.body, "error");
    const field = readProperty(answer.body, "field");
    const job = readProperty(answer.body, "job");
    const newJob = readJob(job);
    if (error === "too_late") return { outcome: error };
    if (error === "job_changed" && newJob !== undefined) return { outcome: error, job: newJob };
    if (error === "plate_has_open_job" && isQueueJob(job)) return { outcome: error, job };
    if (error === "mechanic_unavailable") {
      if (field === "namedMechanic" || field === "repairMechanic") return { outcome: error, field };
    }
  }
  return { outcome: "not_saved" };
}

/** Returns `undefined` if the server cannot be reached or does not give a correct answer. */
export async function fetchStaff(): Promise<readonly StaffRecord[] | undefined> {
  const staff = readProperty((await send("/api/staff"))?.body, "staff");
  return Array.isArray(staff) && staff.every(isStaffRecord) ? staff : undefined;
}

export type SaveStaffResult =
  { readonly outcome: "saved"; readonly person: StaffRecord } | { readonly outcome: "not_saved" };

export type AddStaffResult =
  | { readonly outcome: "saved" | "earlier_try_saved"; readonly person: StaffRecord }
  | { readonly outcome: "name_taken" | "not_saved" };

/** The person is saved only if the server says so. */
export async function saveNewStaffMember(
  input: NewStaffMember,
  senderId: number,
): Promise<AddStaffResult> {
  const answer = await sendChange("/api/staff", input, senderId);
  const error = readProperty(answer?.body, "error");
  const earlierPerson = readProperty(answer?.body, "person");
  if (error === "earlier_try_saved" && isStaffRecord(earlierPerson)) {
    return { outcome: error, person: earlierPerson };
  }
  return error === "name_taken" ? { outcome: error } : readSaveStaffResult(answer);
}

/** This also gives the access back to a person whose access is stopped. */
export async function setPin(
  staffId: number,
  pin: string,
  senderId: number,
): Promise<SaveStaffResult> {
  const address = `/api/staff/${staffId.toString()}/pin`;
  return readSaveStaffResult(await sendChange(address, { pin }, senderId));
}

export async function endAccess(
  staffId: number,
  change: "stop" | "remove",
  senderId: number,
): Promise<SaveStaffResult> {
  const address = `/api/staff/${staffId.toString()}/${change}`;
  return readSaveStaffResult(await sendChange(address, {}, senderId));
}

function readSaveStaffResult(answer: Answer | undefined): SaveStaffResult {
  const isSaved = answer?.status === 200 || answer?.status === 201;
  return isSaved && isStaffRecord(answer.body)
    ? { outcome: "saved", person: answer.body }
    : { outcome: "not_saved" };
}

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

function sendChange(
  address: string,
  input:
    | NewJob
    | TakeNextRequest
    | StatusChangeRequest
    | MechanicChangeRequest
    | CorrectionRequest
    | CancellationRequest
    | ReturnRequest
    | NewStaffMember
    | Pick<NewStaffMember, "pin">
    | Record<string, never>,
  staffId: number,
): Promise<Answer | undefined> {
  return send(address, post(input, { [staffIdHeader]: staffId.toString() }));
}

function post(input: object, headers?: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(input),
  };
}

function isRefusedSignIn(answer: Answer | undefined): boolean {
  return answer?.status === 401 && readProperty(answer.body, "error") === "not_signed_in";
}

async function send(address: string, init?: RequestInit): Promise<Answer | undefined> {
  const answer = await request(address, init);
  if (isRefusedSignIn(answer)) signInEvents.dispatchEvent(new Event("refused"));
  return answer;
}

async function request(address: string, init?: RequestInit): Promise<Answer | undefined> {
  try {
    const response = await fetch(address, { ...init, signal: AbortSignal.timeout(longestWaitMs) });
    return { status: response.status, body: await response.json() };
  } catch {
    return undefined;
  }
}

function readProperty(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.entries(value).find(([key]) => key === name)?.[1];
}

/** Returns `undefined` if the answer has no correct list. */
export function readJobs(body: unknown): readonly QueueJob[] | undefined {
  const jobs = readProperty(body, "jobs");
  return Array.isArray(jobs) && jobs.every(isQueueJob) ? jobs : undefined;
}

/** Returns `undefined` if the answer has no correct job. */
export function readJob(body: unknown): JobWithHistory | undefined {
  return isJobWithHistory(body) ? body : undefined;
}

function isJobWithHistory(value: unknown): value is JobWithHistory {
  const history = readProperty(value, "history");
  return isStaffJob(value) && Array.isArray(history) && history.every(isJobEvent);
}

function isJobEvent(value: unknown): value is JobEvent {
  const change = readProperty(value, "change");
  const mechanicName = readProperty(value, "mechanicName");
  return (
    (typeof mechanicName === "string" || mechanicName === null) &&
    typeof readProperty(value, "time") === "string" &&
    typeof readProperty(value, "staffName") === "string" &&
    isHistoryChange(change) &&
    (change !== "plate_corrected" ||
      (typeof readProperty(value, "oldPlate") === "string" &&
        typeof readProperty(value, "newPlate") === "string"))
  );
}

export function isQueueJob(value: unknown): value is QueueJob {
  return isStaffJob(value) && isOpenState(value.status);
}

function isStaffJob(value: unknown): value is StaffJob {
  const customerName = readProperty(value, "customerName");
  return (
    typeof readProperty(value, "id") === "number" &&
    typeof readProperty(value, "plate") === "string" &&
    (typeof customerName === "string" || customerName === null) &&
    typeof readProperty(value, "problem") === "string" &&
    isJobState(readProperty(value, "status")) &&
    isStaffNameOrNull(readProperty(value, "namedMechanic")) &&
    isStaffNameOrNull(readProperty(value, "repairMechanic")) &&
    typeof readProperty(value, "version") === "number"
  );
}

function isStaffNameOrNull(value: unknown): value is StaffName | null {
  return value === null || isStaffName(value);
}

function isStaffName(value: unknown): value is StaffName {
  return (
    typeof readProperty(value, "id") === "number" && typeof readProperty(value, "name") === "string"
  );
}

function isStaffMember(value: unknown): value is StaffMember {
  const roles = readProperty(value, "roles");
  return isStaffName(value) && Array.isArray(roles) && roles.every(isStaffRole);
}

export function isStaffRecord(value: unknown): value is StaffRecord {
  const jobsToMove = readProperty(value, "jobsToMove");
  return (
    isStaffMember(value) &&
    typeof readProperty(value, "accessStopped") === "boolean" &&
    typeof readProperty(value, "isRemoved") === "boolean" &&
    Array.isArray(jobsToMove) &&
    jobsToMove.every(isStaffJob)
  );
}
