import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { readJobs } from "../../src/pages/api.ts";
import type { JobWithHistory, QueueJob, StatusChange } from "../../src/shared/job.ts";
import { fetchAs, type StaffId } from "./requests.ts";

// These numbers are in the sample data. All its jobs wait. Jobs 2 and 5 are for Joko, and job 4 is
// for Agus.
export const owner = 1;
export const frontDesk = 2;
export const agus = 3;
export const joko = 4;
export const rian = 5;

export function post(
  address: string,
  data: object,
  staffId: StaffId = frontDesk,
): Promise<Response> {
  const body = JSON.stringify({ requestNumber: crypto.randomUUID(), ...data });
  return fetchAs(staffId, address, { method: "POST", body });
}

/** The answer after a change that the server must accept. */
export async function saved(response: Promise<Response>): Promise<JobWithHistory> {
  const answer = await response;
  expect(answer.status).toBe(200);
  return answer.json<JobWithHistory>();
}

export async function takeNext(staffId: StaffId): Promise<void> {
  await saved(post("/api/jobs/take-next", { acceptsOneMore: true }, staffId));
}

export function changeStatus(
  jobId: number,
  version: number,
  change: StatusChange,
  staffId: StaffId = frontDesk,
): Promise<Response> {
  const data = { change, version, acceptsOneMore: true };
  return post(`/api/jobs/${jobId.toString()}/changes`, data, staffId);
}

/** Changes only what `data` contains, as the form does. */
export async function correct(
  jobId: number,
  data: object,
  staffId: StaffId = frontDesk,
): Promise<Response> {
  const job = await fetchJob(jobId);
  const old = {
    version: job.version,
    plate: job.plate,
    customerName: job.customerName,
    problem: job.problem,
    status: job.status,
    namedMechanicId: job.namedMechanic?.id ?? null,
    repairMechanicId: job.repairMechanic?.id ?? null,
  };
  return post(`/api/jobs/${jobId.toString()}/correction`, { ...old, ...data }, staffId);
}

export function cancel(
  jobId: number,
  version: number,
  data: object = {},
  staffId: StaffId = frontDesk,
): Promise<Response> {
  return post(`/api/jobs/${jobId.toString()}/cancellation`, { version, ...data }, staffId);
}

export function returnJob(
  jobId: number,
  version: number,
  data: object = {},
  staffId: StaffId = frontDesk,
): Promise<Response> {
  return post(`/api/jobs/${jobId.toString()}/return`, { version, ...data }, staffId);
}

export async function endAccess(staffId: number, way: "stop" | "remove"): Promise<void> {
  const response = await post(`/api/staff/${staffId.toString()}/${way}`, {}, owner);
  expect(response.status).toBe(200);
}

export async function fetchJob(jobId: number): Promise<JobWithHistory> {
  return (await fetchAs(owner, `/api/jobs/${jobId.toString()}`)).json<JobWithHistory>();
}

export async function fetchOpenJobs(): Promise<readonly QueueJob[]> {
  const jobs = readJobs(await (await fetchAs(frontDesk, "/api/jobs")).json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

/** The numbers of the jobs in the list "Bisa dikembalikan", or `undefined` without a list. */
export async function readReturnable(
  staffId: StaffId = frontDesk,
): Promise<readonly number[] | undefined> {
  const answer = await (
    await fetchAs(staffId, "/api/jobs")
  ).json<{ readonly returnableJobs?: readonly { readonly id: number }[] }>();
  return answer.returnableJobs?.map(({ id }) => id);
}

/** The changes in the history of a job. */
export async function readChanges(jobId: number): Promise<readonly string[]> {
  return (await fetchJob(jobId)).history.map(({ change }) => change);
}

export async function readTimes(jobId: number): Promise<object | null> {
  return env.DB.prepare(
    "SELECT ready_time AS readyTime, closing_time AS closingTime FROM job WHERE id = ?",
  )
    .bind(jobId)
    .first();
}
