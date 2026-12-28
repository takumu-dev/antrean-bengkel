import { isOpenState, type NewJob, type QueueJob } from "../shared/job.ts";
import { isStaffRole, staffIdHeader, type StaffMember } from "../shared/staff.ts";

/** On a weak connection a request can stay open for minutes. Then it counts as failed. */
const longestWaitMs = 15_000;

/** Returns `undefined` if the server cannot be reached or does not give a correct answer. */
export async function fetchJobs(): Promise<readonly QueueJob[] | undefined> {
  const jobs = readProperty((await send("/api/jobs"))?.body, "jobs");
  return Array.isArray(jobs) && jobs.every(isQueueJob) ? jobs : undefined;
}

/** Returns `undefined` if the server cannot be reached or does not give a correct answer. */
export async function fetchSampleStaff(): Promise<readonly StaffMember[] | undefined> {
  const staff = readProperty((await send("/api/sample-staff"))?.body, "staff");
  return Array.isArray(staff) && staff.every(isStaffMember) ? staff : undefined;
}

export type SaveResult =
  | {
      readonly outcome: "saved" | "plate_has_open_job" | "earlier_try_saved";
      readonly job: QueueJob;
    }
  | { readonly outcome: "not_saved" };

/** The job is saved only if the server says so. */
export async function saveNewJob(input: NewJob, staffId: number): Promise<SaveResult> {
  const answer = await send("/api/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json", [staffIdHeader]: staffId.toString() },
    body: JSON.stringify(input),
  });
  if (answer?.status === 201 && isQueueJob(answer.body)) {
    return { outcome: "saved", job: answer.body };
  }
  const openJob = readProperty(answer?.body, "job");
  if (answer?.status === 409 && isQueueJob(openJob)) {
    const isOfEarlierTry = readProperty(answer.body, "error") === "earlier_try_saved";
    return { outcome: isOfEarlierTry ? "earlier_try_saved" : "plate_has_open_job", job: openJob };
  }
  return { outcome: "not_saved" };
}

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

async function send(address: string, init?: RequestInit): Promise<Answer | undefined> {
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

function isQueueJob(value: unknown): value is QueueJob {
  const customerName = readProperty(value, "customerName");
  return (
    typeof readProperty(value, "id") === "number" &&
    typeof readProperty(value, "plate") === "string" &&
    (typeof customerName === "string" || customerName === null) &&
    typeof readProperty(value, "problem") === "string" &&
    isOpenState(readProperty(value, "status"))
  );
}

function isStaffMember(value: unknown): value is StaffMember {
  const roles = readProperty(value, "roles");
  return (
    typeof readProperty(value, "id") === "number" &&
    typeof readProperty(value, "name") === "string" &&
    Array.isArray(roles) &&
    roles.every(isStaffRole)
  );
}
