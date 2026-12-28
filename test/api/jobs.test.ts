import { applyD1Migrations, reset } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test } from "vitest";
import addSampleData from "../../sample-data/shop.sql?raw";
import { readJobs } from "../../src/pages/api.ts";

// These numbers are in the sample data.
const owner = 1;
const frontDesk = 2;
const mechanic = 3;
const mechanicAtFrontDesk = 5;
const sampleJobs = 6;
const newJobId = sampleJobs + 1;

const newJob = { plate: "D1234ABC", customerName: "Bu Tuti", problem: "Ganti oli" };
/** The new job in the answers of the server. */
const savedJob = {
  id: newJobId,
  ...newJob,
  status: "waiting",
  namedMechanic: null,
  repairMechanic: null,
  version: 1,
};

function readList(address: string): Promise<Response> {
  return exports.default.fetch(`https://queue.test${address}`);
}

async function fetchJobs(): Promise<readonly unknown[]> {
  const response = await readList("/api/jobs");
  expect(response.status).toBe(200);
  const jobs = readJobs(await response.json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

async function readNewJobs(): Promise<readonly unknown[]> {
  return (await fetchJobs()).slice(sampleJobs);
}

function sendJob(body: string, staffId: number | string | undefined): Promise<Response> {
  return exports.default.fetch("https://queue.test/api/jobs", {
    method: "POST",
    headers: staffId === undefined ? {} : { "Staff-Id": staffId.toString() },
    body,
  });
}

function addJob(input: object = {}, staffId = frontDesk): Promise<Response> {
  return sendJob(
    JSON.stringify({ requestNumber: crypto.randomUUID(), ...newJob, ...input }),
    staffId,
  );
}

async function count(table: "job" | "job_event"): Promise<unknown> {
  return env.DB.prepare(`SELECT count(*) FROM ${table}`).first("count(*)");
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec(addSampleData);
});

afterEach(async () => {
  await reset();
});

test("the list of jobs has the data of the queue cards", async () => {
  await env.DB.exec("UPDATE job SET status = 'in_repair', repair_mechanic_id = 5 WHERE id = 1");

  const jobs = await fetchJobs();

  expect(jobs).toHaveLength(sampleJobs);
  expect(jobs.slice(0, 2)).toEqual([
    {
      id: 1,
      plate: "B1234XYZ",
      customerName: "Pak Yanto",
      problem: "Servis rutin",
      status: "in_repair",
      namedMechanic: null,
      repairMechanic: { id: 5, name: "Rian" },
      version: 1,
    },
    {
      id: 2,
      plate: "AE3365JM",
      customerName: "Mbak Putri",
      problem: "Rantai kendur",
      status: "waiting",
      namedMechanic: { id: 4, name: "Joko" },
      repairMechanic: null,
      version: 1,
    },
  ]);
});

test("a new job is in the answer, and at the end of the list", async () => {
  const response = await addJob();

  expect(response.status).toBe(201);
  expect(await response.json()).toEqual(savedJob);
  expect(await readNewJobs()).toEqual([savedJob]);
});

test("the order of the list is the order in which the server saved the jobs", async () => {
  for (const plate of ["Z9ZZ", "A1AA", "M5MM"]) await addJob({ plate });

  expect(await readNewJobs()).toMatchObject([
    { plate: "Z9ZZ" },
    { plate: "A1AA" },
    { plate: "M5MM" },
  ]);
});

test("a time from the phone has no effect", async () => {
  const before = new Date().toISOString();
  const response = await addJob({ id: 0, time: "2001-01-01", createdTime: "2001-01-01" });

  expect(await response.json()).toMatchObject({ id: newJobId });
  const time = await env.DB.prepare("SELECT created_time FROM job WHERE id = ?")
    .bind(newJobId)
    .first("created_time");
  expect(typeof time === "string" && time >= before).toBe(true);
});

test.each([
  ["d 1234-abc", "D1234ABC"],
  [" b.5.xy ", "B5XY"],
  ["12", "12"],
  ["ABCDEF123456", "ABCDEF123456"],
])("the plate %j is saved as %j", async (typed, saved) => {
  const response = await addJob({ plate: typed });

  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ plate: saved });
  expect(await readNewJobs()).toMatchObject([{ plate: saved }]);
});

test("the customer name and the problem have no spaces at their ends", async () => {
  const response = await addJob({ customerName: "  Bu Tuti ", problem: "\nGanti oli " });

  expect(await response.json()).toMatchObject(newJob);
});

test.each([
  { plate: "" },
  { plate: "B" },
  { plate: " - " },
  { plate: "ABCDEF1234567" },
  { plate: 1234 },
  { plate: undefined },
  { customerName: "" },
  { customerName: "  " },
  { customerName: null },
  { customerName: "a".repeat(101) },
  { problem: "" },
  { problem: undefined },
  { problem: "a".repeat(501) },
  { requestNumber: "" },
  { requestNumber: "1" },
  { requestNumber: undefined },
  { earlierRequestNumbers: "1" },
  { earlierRequestNumbers: ["1"] },
  { earlierRequestNumbers: [null] },
])("a job with the wrong data %j is refused and not saved", async (wrong) => {
  const response = await addJob(wrong);

  expect(response.status).toBe(400);
  expect(await count("job")).toBe(sampleJobs);
});

test.each(["", "{", "null", '"D1234ABC"', "[]"])(
  "a new job with the text %j is refused",
  async (body) => {
    expect((await sendJob(body, frontDesk)).status).toBe(400);
  },
);

test("the same request two times makes one job and gives the same answer", async () => {
  const requestNumber = crypto.randomUUID();
  const first = await addJob({ requestNumber });
  const second = await addJob({ requestNumber });

  expect(second.status).toBe(first.status);
  expect(await second.json()).toEqual(await first.json());
  expect(await count("job")).toBe(sampleJobs + 1);
  expect(await count("job_event")).toBe(sampleJobs + 1);
});

test("the same request many times at the same moment makes one job", async () => {
  const requestNumber = crypto.randomUUID();
  const responses = await Promise.all(Array.from({ length: 8 }, () => addJob({ requestNumber })));

  for (const response of responses) {
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: newJobId });
  }
  expect(await count("job")).toBe(sampleJobs + 1);
  expect(await count("job_event")).toBe(sampleJobs + 1);
});

test("the same request gives the same answer after the job is closed", async () => {
  const requestNumber = crypto.randomUUID();
  const first = await addJob({ requestNumber });
  await env.DB.prepare("UPDATE job SET status = 'cancelled' WHERE id = ?").bind(newJobId).run();
  const second = await addJob({ requestNumber });

  expect(second.status).toBe(first.status);
  expect(await second.json()).toEqual(await first.json());
  expect(await count("job")).toBe(sampleJobs + 1);
});

test("two people who add the same plate at the same moment make one job and get one question", async () => {
  const responses = await Promise.all([addJob(), addJob({}, owner)]);

  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(await count("job")).toBe(sampleJobs + 1);
  expect(await count("job_event")).toBe(sampleJobs + 1);
});

test("a plate with an open job gives that job, and saves nothing", async () => {
  const response = await addJob({ plate: "b 1234 xyz" });

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "plate_has_open_job",
    job: { id: 1, plate: "B1234XYZ", status: "waiting" },
  });
  expect(await count("job")).toBe(sampleJobs);
  expect(await count("job_event")).toBe(sampleJobs);
});

test("a changed plate gives the job that an earlier try of the same form added", async () => {
  const earlier = crypto.randomUUID();
  await addJob({ requestNumber: earlier });
  const changed = { plate: "D1234ABD", earlierRequestNumbers: [crypto.randomUUID(), earlier] };

  const response = await addJob(changed);

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: "earlier_try_saved",
    job: savedJob,
  });
  expect(await count("job")).toBe(sampleJobs + 1);

  expect((await addJob({ ...changed, acceptsSecondJob: true })).status).toBe(201);
  expect(await count("job")).toBe(sampleJobs + 2);
});

test("the job of an earlier try comes before an older job with the same plate", async () => {
  const earlier = crypto.randomUUID();
  await addJob({ plate: "B1234XYZ", requestNumber: earlier, acceptsSecondJob: true });

  const response = await addJob({
    plate: "B1234XYZ",
    problem: "Ganti ban",
    earlierRequestNumbers: [earlier],
  });

  expect(await response.json()).toMatchObject({
    error: "earlier_try_saved",
    job: { id: newJobId },
  });
});

test("an earlier try that did not reach the server has no effect", async () => {
  const response = await addJob({ earlierRequestNumbers: [crypto.randomUUID()] });

  expect(response.status).toBe(201);
});

test("the front desk can add a plate that has an open job", async () => {
  const response = await addJob({ plate: "B1234XYZ", acceptsSecondJob: true });

  expect(response.status).toBe(201);
  expect(await readNewJobs()).toMatchObject([{ plate: "B1234XYZ" }]);
});

test.each(["collected", "cancelled"])(
  "a job that is %s is not in the list, and its plate can come again",
  async (status) => {
    await env.DB.prepare("UPDATE job SET status = ? WHERE id = 1").bind(status).run();

    const jobs = await fetchJobs();
    expect(jobs).toHaveLength(sampleJobs - 1);
    expect(jobs[0]).toMatchObject({ id: 2 });
    expect((await addJob({ plate: "B1234XYZ" })).status).toBe(201);
  },
);

test("the job history says who added the job and when, without the customer name", async () => {
  await addJob({}, mechanicAtFrontDesk);

  const event = await env.DB.prepare("SELECT * FROM job_event WHERE job_id = ?")
    .bind(newJobId)
    .first();
  const job = await env.DB.prepare("SELECT created_time FROM job WHERE id = ?")
    .bind(newJobId)
    .first();
  expect(event).toMatchObject({
    staff_id: mechanicAtFrontDesk,
    change: "added",
    time: job?.["created_time"],
  });
  expect(JSON.stringify(event)).not.toContain("Tuti");
});

test("if the job history cannot be saved, the job is not saved", async () => {
  await env.DB.exec("DROP TABLE job_event");
  await env.DB.exec("CREATE TABLE job_event (request_number TEXT, job_id INTEGER)");

  expect((await addJob()).status).toBe(500);
  expect(await count("job")).toBe(sampleJobs);
});

test.each([owner, frontDesk, mechanicAtFrontDesk])(
  "the staff member %i can add a job",
  async (staffId) => {
    expect((await addJob({}, staffId)).status).toBe(201);
  },
);

test.each([mechanic, 99, "", "abc", undefined])(
  "the staff member %j cannot add a job",
  async (staffId) => {
    const body = JSON.stringify({ requestNumber: crypto.randomUUID(), ...newJob });

    expect((await sendJob(body, staffId)).status).toBe(403);
    expect(await count("job")).toBe(sampleJobs);
  },
);

test("the list of sample staff has the names and the roles", async () => {
  const response = await readList("/api/sample-staff");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    staff: [
      { id: 1, name: "Wulan", roles: ["owner"] },
      { id: 2, name: "Dewi", roles: ["front_desk"] },
      { id: 3, name: "Agus", roles: ["mechanic"] },
      { id: 4, name: "Joko", roles: ["mechanic"] },
      { id: 5, name: "Rian", roles: ["mechanic", "front_desk"] },
    ],
  });
});

test.each([
  ["/api/jobs", "DELETE", "GET, POST"],
  ["/api/jobs/take-next", "GET", "POST"],
  ["/api/sample-staff", "POST", "GET"],
])("the address %s refuses the method %s", async (address, method, allowed) => {
  const response = await exports.default.fetch(`https://queue.test${address}`, { method });

  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe(allowed);
});

test("an unknown address of the API is not found", async () => {
  expect((await readList("/api/unknown")).status).toBe(404);
});

test("no cache keeps the list of jobs", async () => {
  expect((await readList("/api/jobs")).headers.get("Cache-Control")).toBe("no-store");
});

test("adding the sample data again keeps the jobs", async () => {
  await addJob();
  const jobs = await fetchJobs();

  await env.DB.exec(addSampleData);

  expect(await fetchJobs()).toEqual(jobs);
});

test("an error in the server gives an answer without details of the code", async () => {
  await env.DB.exec("DROP TABLE job_event");
  await env.DB.exec("DROP TABLE job");

  const response = await readList("/api/jobs");

  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "server_error" });
});
