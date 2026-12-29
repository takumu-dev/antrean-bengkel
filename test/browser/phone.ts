import {
  test as base,
  expect,
  request as requests,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { isQueueJob, isStaffRecord, readJob, readJobs } from "../../src/pages/api.ts";
import type { JobWithHistory, QueueJob } from "../../src/shared/job.ts";
import type { StaffRecord } from "../../src/shared/staff-record.ts";
import type { StaffRole } from "../../src/shared/staff.ts";

/** The people of the sample data. They all have the same PIN. */
export type Name = "Wulan" | "Dewi" | "Agus" | "Joko" | "Rian";
export const samplePin = "246810";

function readOrigin(): string {
  const { baseURL } = base.info().project.use;
  if (baseURL === undefined) throw new Error("The configuration has no address");
  return baseURL;
}

async function signInWith(phone: APIRequestContext, name: string): Promise<void> {
  const response = await phone.post("/api/sign-in", {
    headers: { Origin: readOrigin() },
    data: { name, pin: samplePin },
  });
  expect(response.ok()).toBe(true);
}

/** The next page of this browser is signed in, without the sign-in page. */
export function signIn(page: Page, name: Name): Promise<void> {
  return signInWith(page.context().request, name);
}

/** A phone that sends requests without a page. */
export async function newPhone(name: string, origin = readOrigin()): Promise<APIRequestContext> {
  const phone = await requests.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin },
  });
  await signInWith(phone, name);
  return phone;
}

// All tests use one database. Each test has its own people, so that the sample people keep their
// access for the other tests.
export function newName(): string {
  return `Orang ${crypto.randomUUID().slice(0, 8)}`;
}

export async function addPerson(
  phone: APIRequestContext,
  roles: readonly StaffRole[] = ["mechanic"],
): Promise<StaffRecord> {
  const response = await phone.post("/api/staff", {
    data: { name: newName(), roles, pin: samplePin, requestNumber: crypto.randomUUID() },
  });
  expect(response.status()).toBe(201);
  const person: unknown = await response.json();
  if (!isStaffRecord(person)) throw new Error("The answer is not a staff member");
  return person;
}

export async function addJob(
  phone: APIRequestContext,
  plate: string,
  namedMechanic: StaffRecord | null = null,
): Promise<QueueJob> {
  const response = await phone.post("/api/jobs", {
    data: {
      plate,
      customerName: "Bu Tuti",
      problem: "Ganti oli",
      namedMechanicId: namedMechanic?.id ?? null,
      acceptsSecondJob: true,
      requestNumber: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const job: unknown = await response.json();
  if (!isQueueJob(job)) throw new Error("The answer is not a motorcycle");
  return job;
}

/** Takes the oldest waiting job. */
export async function takeJob(phone: APIRequestContext): Promise<QueueJob> {
  const response = await phone.post("/api/jobs/take-next", {
    data: { requestNumber: crypto.randomUUID(), acceptsOneMore: true },
  });
  expect(response.status()).toBe(200);
  const job: unknown = await response.json();
  if (!isQueueJob(job)) throw new Error("The answer is not a motorcycle");
  return job;
}

export async function makeReady(phone: APIRequestContext, jobId: number): Promise<void> {
  await changeJob(phone, jobId, "changes", { change: "ready" });
}

export async function fetchJob(phone: APIRequestContext, jobId: number): Promise<JobWithHistory> {
  const job = readJob(await (await phone.get(`/api/jobs/${jobId.toString()}`)).json());
  if (job === undefined) throw new Error("The answer is not a motorcycle");
  return job;
}

export async function fetchJobs(phone: APIRequestContext): Promise<readonly QueueJob[]> {
  const response = await phone.get("/api/jobs");
  const jobs = readJobs(await response.json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

/** One of the changes that the front desk can make to the job that it sees now. */
export async function changeJob(
  phone: APIRequestContext,
  jobId: number,
  change: "changes" | "correction" | "cancellation" | "return",
  data: object = {},
): Promise<JobWithHistory> {
  const { version } = await fetchJob(phone, jobId);
  const response = await phone.post(`/api/jobs/${jobId.toString()}/${change}`, {
    data: { requestNumber: crypto.randomUUID(), version, ...data },
  });
  expect(response.status()).toBe(200);
  return fetchJob(phone, jobId);
}

export async function endAccess(
  phoneOfWulan: APIRequestContext,
  { id }: StaffRecord,
  way: "stop" | "remove",
): Promise<void> {
  const response = await phoneOfWulan.post(`/api/staff/${id.toString()}/${way}`, { data: {} });
  expect(response.status()).toBe(200);
}

/** The title of a screen. */
export function title(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

/**
 * `phoneOfDewi` can read each job, and it can make each change of the front desk. `phoneOfWulan` can
 * make each change of the staff.
 */
export const test = base.extend<{
  readonly phoneOfDewi: APIRequestContext;
  readonly phoneOfWulan: APIRequestContext;
}>({
  phoneOfDewi: async ({ baseURL }, use) => {
    const phone = await newPhone("Dewi", baseURL);
    await use(phone);
    await phone.dispose();
  },
  phoneOfWulan: async ({ baseURL }, use) => {
    const phone = await newPhone("Wulan", baseURL);
    await use(phone);
    await phone.dispose();
  },
});
