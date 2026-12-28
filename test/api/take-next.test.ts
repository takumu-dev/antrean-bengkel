import { applyD1Migrations, reset } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test } from "vitest";
import addSampleData from "../../sample-data/shop.sql?raw";
import { readJobs } from "../../src/pages/api.ts";
import { jobsToTake, type Place } from "../../src/shared/queue-rules.ts";
import { pick, randomFrom, randomQueue } from "../rules/random-queue.ts";

// These numbers are in the sample data. All its jobs wait, and they have the named mechanics of the
// example in section 5.2 of the specification.
const owner = 1;
const frontDesk = 2;
const agus = 3;
const joko = 4;
const rian = 5;
const sampleJobs = 6;

function send(body: string, staffId: number | string | undefined): Promise<Response> {
  return exports.default.fetch("https://queue.test/api/jobs/take-next", {
    method: "POST",
    headers: staffId === undefined ? {} : { "Staff-Id": staffId.toString() },
    body,
  });
}

function takeNext(staffId: number, input: object = {}): Promise<Response> {
  return send(JSON.stringify({ requestNumber: crypto.randomUUID(), ...input }), staffId);
}

async function takeAll(...staffIds: readonly number[]): Promise<void> {
  for (const staffId of staffIds) {
    const response = await takeNext(staffId, { acceptsOneMore: true });
    expect(response.status).toBe(200);
  }
}

async function fetchJobs(): Promise<readonly unknown[]> {
  const response = await exports.default.fetch("https://queue.test/api/jobs");
  const jobs = readJobs(await response.json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

async function countTaken(): Promise<unknown> {
  return env.DB.prepare("SELECT count(*) FROM job WHERE status <> 'waiting'").first("count(*)");
}

async function setStatus(jobId: number, status: string): Promise<void> {
  await env.DB.prepare("UPDATE job SET status = ? WHERE id = ?").bind(status, jobId).run();
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec(addSampleData);
});

afterEach(async () => {
  await reset();
});

test("a mechanic gets the oldest job, and all people see it", async () => {
  const response = await takeNext(rian);

  expect(response.status).toBe(200);
  const job = {
    id: 1,
    plate: "B1234XYZ",
    customerName: "Pak Yanto",
    problem: "Servis rutin",
    status: "in_repair",
    namedMechanic: null,
    repairMechanic: { id: rian, name: "Rian" },
    version: 2,
  };
  expect(await response.json()).toEqual(job);
  expect((await fetchJobs())[0]).toEqual(job);
});

test("a mechanic gets no job of another named mechanic", async () => {
  await takeAll(rian);

  const response = await takeNext(agus);

  // Job 2 is for Joko.
  expect(await response.json()).toMatchObject({ id: 3, repairMechanic: { id: agus } });
});

test("a job with the name of the mechanic does not come before an older job", async () => {
  // Job 2 is for Joko, but job 1 is older.
  expect(await (await takeNext(joko)).json()).toMatchObject({ id: 1 });
});

test("the server takes the same jobs as the queue rule, in random queues", async () => {
  const mechanicIds = [agus, joko, rian] as const;
  let taken = 0;
  let refused = 0;
  for (let seed = 0; seed < 40; seed += 1) {
    const random = randomFrom(seed);
    let jobs: readonly Place[] = randomQueue(random, mechanicIds);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM job_event"),
      env.DB.prepare("DELETE FROM job"),
      ...jobs.map(({ id, status, namedMechanic }) =>
        env.DB.prepare(
          `INSERT INTO job (id, plate, problem, status, created_time, named_mechanic_id)
           VALUES (?, 'B1234XYZ', '', ?, '', ?)`,
        ).bind(id, status, namedMechanic?.id ?? null),
      ),
    ]);

    for (let request = 0; request < 8; request += 1) {
      const mechanicId = pick(random, mechanicIds);
      const expected = jobsToTake(mechanicId, jobs)[0];
      const response = await takeNext(mechanicId, { acceptsOneMore: true });
      const answer = await response.json();
      const place = `queue ${seed.toString()}, request ${request.toString()}`;
      if (expected === undefined) {
        refused += 1;
        expect(answer, place).toMatchObject({ error: "no_job_waits" });
      } else {
        taken += 1;
        expect(answer, place).toMatchObject({ id: expected.id });
        jobs = jobs.map((job) => (job === expected ? { ...job, status: "in_repair" } : job));
      }
    }
  }
  expect(taken).toBeGreaterThan(50);
  expect(refused).toBeGreaterThan(50);
});

test("two mechanics who press at the same time get different jobs", async () => {
  const responses = await Promise.all([takeNext(agus), takeNext(rian)]);

  const jobs = await Promise.all(responses.map((response) => response.json()));
  expect(jobs).toHaveLength(2);
  expect(jobs).toContainEqual(expect.objectContaining({ id: 1 }));
  expect(jobs).toContainEqual(expect.objectContaining({ id: 3 }));
  expect(await countTaken()).toBe(2);
});

test("with one job left, one of two mechanics sees that no job waits", async () => {
  await takeAll(joko, joko, joko, joko, agus);
  await env.DB.exec("UPDATE job SET status = 'ready' WHERE status = 'in_repair'");

  const responses = await Promise.all([takeNext(agus), takeNext(rian)]);

  expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
  const refused = responses.find(({ status }) => status === 409);
  expect(await refused?.json()).toMatchObject({ error: "no_job_waits" });
  expect(await countTaken()).toBe(sampleJobs);
});

test("if only jobs for other mechanics wait, the answer has the new list and nothing changes", async () => {
  await takeAll(agus, agus, agus, agus);

  const response = await takeNext(rian);

  expect(response.status).toBe(409);
  // Two jobs wait, and both are for Joko.
  expect(await response.json()).toEqual({ error: "no_job_waits", jobs: await fetchJobs() });
  expect(await countTaken()).toBe(4);
});

test("a mechanic with a job in repair gets that job as a question, and can take one more", async () => {
  await takeAll(agus);

  const question = await takeNext(agus);

  expect(question.status).toBe(409);
  expect(await question.json()).toMatchObject({
    error: "has_job_in_repair",
    job: { id: 1, plate: "B1234XYZ" },
  });
  expect(await countTaken()).toBe(1);

  const response = await takeNext(agus, { acceptsOneMore: true });
  expect(await response.json()).toMatchObject({ id: 3 });
});

test.each(["waiting_for_parts", "ready"])(
  "a mechanic whose job is %s is free, so there is no question",
  async (status) => {
    await takeAll(agus);
    await setStatus(1, status);

    expect((await takeNext(agus)).status).toBe(200);
  },
);

test("the job in repair of another mechanic causes no question", async () => {
  await takeAll(rian);

  expect((await takeNext(agus)).status).toBe(200);
});

test("a mechanic with a job in repair gets no question if no job waits for them", async () => {
  await takeAll(agus, agus, agus, agus);

  expect(await (await takeNext(agus)).json()).toMatchObject({ error: "no_job_waits" });
});

test("the same request many times at the same moment takes one job", async () => {
  const requestNumber = crypto.randomUUID();
  const responses = await Promise.all(
    Array.from({ length: 8 }, () => takeNext(rian, { requestNumber })),
  );

  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: 1 });
  }
  expect(await countTaken()).toBe(1);
});

test("the same request gives the same answer after the job changed, and changes nothing", async () => {
  const requestNumber = crypto.randomUUID();
  const first = await takeNext(rian, { requestNumber });
  await setStatus(1, "ready");
  const jobs = await fetchJobs();

  const second = await takeNext(rian, { requestNumber, acceptsOneMore: true });

  expect(second.status).toBe(first.status);
  expect(await second.json()).toEqual(await first.json());
  expect(await fetchJobs()).toEqual(jobs);
});

test("the same request does not take its job again when no other job waits", async () => {
  await takeAll(joko, joko, joko, joko, agus);
  const requestNumber = crypto.randomUUID();
  await takeNext(rian, { requestNumber });
  await setStatus(6, "ready");

  expect((await takeNext(rian, { requestNumber })).status).toBe(200);

  expect((await fetchJobs()).at(-1)).toMatchObject({ id: 6, status: "ready" });
});

test("the job history says who took the job and when", async () => {
  const before = new Date().toISOString();
  await takeAll(agus);

  const { results } = await env.DB.prepare(
    "SELECT * FROM job_event WHERE job_id = 1 ORDER BY id",
  ).all();
  expect(results).toMatchObject([{ change: "added" }, { change: "in_repair", staff_id: agus }]);
  const time = results[1]?.["time"];
  expect(typeof time === "string" && time >= before).toBe(true);
});

test.each([owner, frontDesk, 99, "", undefined])(
  "the staff member %j cannot take a job",
  async (staffId) => {
    const body = JSON.stringify({ requestNumber: crypto.randomUUID() });

    expect((await send(body, staffId)).status).toBe(403);
    expect(await countTaken()).toBe(0);
  },
);

test.each(["", "null", "{}", '{"requestNumber":"1"}'])(
  "a request with the text %j is refused",
  async (body) => {
    expect((await send(body, agus)).status).toBe(400);
    expect(await countTaken()).toBe(0);
  },
);
