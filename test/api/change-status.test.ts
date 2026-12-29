import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readJobs } from "../../src/pages/api.ts";
import { statusChanges, type StatusChange } from "../../src/shared/job.ts";
import { fetchAs, prepareShop, type StaffId } from "./requests.ts";

// These numbers are in the sample data. All its jobs wait.
const owner = 1;
const frontDesk = 2;
const agus = 3;
const joko = 4;
const rian = 5;

function send(address: string, body: string, staffId: StaffId): Promise<Response> {
  return fetchAs(staffId, address, { method: "POST", body });
}

interface ChangeInput {
  readonly version: number;
  readonly requestNumber?: string;
  readonly acceptsOneMore?: boolean;
}

function change(
  jobId: number,
  newChange: StatusChange,
  staffId: StaffId,
  input: ChangeInput,
): Promise<Response> {
  const body = { requestNumber: crypto.randomUUID(), change: newChange, ...input };
  return send(`/api/jobs/${jobId.toString()}/changes`, JSON.stringify(body), staffId);
}

/** A new job has version 1, and each change adds 1. */
async function changeAll(
  jobId: number,
  firstVersion: number,
  steps: readonly (readonly [change: StatusChange, staffId: StaffId])[],
): Promise<void> {
  for (const [index, [newChange, staffId]] of steps.entries()) {
    const input = { version: firstVersion + index, acceptsOneMore: true };
    expect((await change(jobId, newChange, staffId, input)).status).toBe(200);
  }
}

/** Agus gets job 1, then job 3. The other jobs have other named mechanics. */
async function take(staffId: StaffId): Promise<void> {
  const body = JSON.stringify({ requestNumber: crypto.randomUUID(), acceptsOneMore: true });
  expect((await send("/api/jobs/take-next", body, staffId)).status).toBe(200);
}

function fetchJob(jobId: number | string): Promise<Response> {
  return fetchAs(owner, `/api/jobs/${jobId.toString()}`);
}

async function fetchOpenJobs() {
  const response = await fetchAs(owner, "/api/jobs");
  const jobs = readJobs(await response.json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

/** The changes in the history of a job. */
async function readChanges(jobId: number): Promise<readonly unknown[]> {
  const { results } = await env.DB.prepare(
    "SELECT change FROM job_event WHERE job_id = ? ORDER BY id",
  )
    .bind(jobId)
    .all();
  return results.map((row) => row["change"]);
}

async function readTimes(jobId: number): Promise<object | null> {
  return env.DB.prepare("SELECT ready_time, closing_time FROM job WHERE id = ?")
    .bind(jobId)
    .first();
}

beforeEach(prepareShop);

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

test("a job goes from the queue to collected, and its history says who, what and when", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T02:00:00Z") });
  await take(agus);
  vi.setSystemTime(new Date("2026-12-28T02:10:00Z"));
  await changeAll(1, 2, [["waiting_for_parts", agus]]);
  vi.setSystemTime(new Date("2026-12-28T03:00:00Z"));
  await changeAll(1, 3, [["in_repair", agus]]);
  vi.setSystemTime(new Date("2026-12-28T03:30:00Z"));
  await changeAll(1, 4, [["ready", agus]]);
  vi.setSystemTime(new Date("2026-12-28T04:00:00Z"));

  const response = await change(1, "collected", frontDesk, { version: 5 });

  expect(response.status).toBe(200);
  const job = {
    id: 1,
    plate: "B1234XYZ",
    customerName: "Pak Yanto",
    problem: "Servis rutin",
    status: "collected",
    namedMechanic: null,
    repairMechanic: { id: agus, name: "Agus" },
    version: 6,
    history: [
      { change: "added", staffName: "Dewi", time: "2026-12-16T05:10:00.000Z" },
      { change: "in_repair", staffName: "Agus", time: "2026-12-28T02:00:00.000Z" },
      { change: "waiting_for_parts", staffName: "Agus", time: "2026-12-28T02:10:00.000Z" },
      { change: "in_repair", staffName: "Agus", time: "2026-12-28T03:00:00.000Z" },
      { change: "ready", staffName: "Agus", time: "2026-12-28T03:30:00.000Z" },
      { change: "collected", staffName: "Dewi", time: "2026-12-28T04:00:00.000Z" },
    ].map((event) => ({ ...event, mechanicName: null, oldPlate: null, newPlate: null })),
  };
  expect(await response.json()).toEqual(job);
  expect(await (await fetchJob(1)).json()).toEqual(job);
  expect(await readTimes(1)).toEqual({
    ready_time: "2026-12-28T03:30:00.000Z",
    closing_time: "2026-12-28T04:00:00.000Z",
  });
});

test("a collected job is not in the queue any more", async () => {
  await take(agus);
  await changeAll(1, 2, [["ready", agus]]);
  expect(await fetchOpenJobs()).toContainEqual(expect.objectContaining({ id: 1, status: "ready" }));

  await changeAll(1, 3, [["collected", owner]]);

  expect((await fetchOpenJobs()).map(({ id }) => id)).toEqual([2, 3, 4, 5, 6]);
});

test("a job that comes back from waiting for parts does not go into the queue again", async () => {
  await take(agus);
  await changeAll(1, 2, [
    ["waiting_for_parts", agus],
    ["in_repair", frontDesk],
  ]);

  const jobs = await fetchOpenJobs();
  expect(jobs[0]).toMatchObject({ id: 1, status: "in_repair", repairMechanic: { id: agus } });
  await take(rian);
  expect((await fetchOpenJobs())[2]).toMatchObject({ id: 3, repairMechanic: { id: rian } });
});

test("the server refuses each change that the table of section 5.1 does not permit", async () => {
  const everyone = [owner, frontDesk, agus, joko, rian] as const;
  /** The steps to each status, and the people who can do each change after them. Agus has the job. */
  const cases = [
    { steps: [], permitted: {} },
    {
      steps: [["in_repair", agus]],
      permitted: {
        ready: [owner, frontDesk, agus, rian],
        waiting_for_parts: [owner, frontDesk, agus, rian],
      },
    },
    {
      steps: [
        ["in_repair", agus],
        ["waiting_for_parts", agus],
      ],
      permitted: { in_repair: [owner, frontDesk, agus, rian] },
    },
    {
      steps: [
        ["in_repair", agus],
        ["ready", agus],
      ],
      permitted: { collected: [owner, frontDesk, rian], ready_undone: [agus] },
    },
    {
      steps: [
        ["in_repair", agus],
        ["ready", agus],
        ["collected", frontDesk],
      ],
      permitted: {},
    },
  ] as const;
  let refused = 0;
  for (const { steps, permitted } of cases) {
    const [taken, ...laterSteps] = steps;
    await reset();
    await prepareShop();
    if (taken !== undefined) await take(agus);
    await changeAll(1, 2, laterSteps);
    const before = await (await fetchJob(1)).json();
    const permittedPeople: Partial<Record<StatusChange, readonly number[]>> = permitted;

    for (const newChange of statusChanges) {
      for (const staffId of everyone) {
        if (permittedPeople[newChange]?.includes(staffId) === true) continue;
        refused += 1;
        const response = await change(1, newChange, staffId, { version: 1 + steps.length });
        const place = `${newChange} by ${staffId.toString()} after ${JSON.stringify(steps)}`;
        expect(response.status, place).toBe(403);
      }
    }
    // A refused change has no row in the history.
    expect(await (await fetchJob(1)).json()).toEqual(before);
  }
  expect(refused).toBe(5 * 5 * 5 - 4 - 4 - 4 - 3 - 1);
});

test("the front desk can change a job in repair for the mechanic", async () => {
  await take(agus);
  await changeAll(1, 2, [
    ["waiting_for_parts", frontDesk],
    ["in_repair", owner],
    ["ready", rian],
    // It is still the job of Agus, so he can undo it.
    ["ready_undone", agus],
  ]);

  expect(await (await fetchJob(1)).json()).toMatchObject({
    status: "in_repair",
    repairMechanic: { id: agus },
  });
});

test("an undo of ready removes the ready time, and the history shows it", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T09:00:00Z") });
  await take(agus);
  await changeAll(1, 2, [["ready", agus]]);
  expect(await readTimes(1)).toMatchObject({ ready_time: "2026-12-28T09:00:00.000Z" });

  // The next day in the shop.
  vi.setSystemTime(new Date("2026-12-28T17:00:00Z"));
  const undone = await change(1, "ready_undone", agus, { version: 3 });

  const history = [
    { change: "added" },
    { change: "in_repair" },
    { change: "ready" },
    { change: "ready_undone", staffName: "Agus", time: "2026-12-28T17:00:00.000Z" },
  ];
  expect(await undone.json()).toMatchObject({ status: "in_repair", version: 4, history });
  expect(await readTimes(1)).toEqual({ ready_time: null, closing_time: null });

  // The report counts the job one time, on the day of the new ready time.
  vi.setSystemTime(new Date("2026-12-29T02:00:00Z"));
  await changeAll(1, 4, [["ready", agus]]);
  expect(await readTimes(1)).toMatchObject({ ready_time: "2026-12-29T02:00:00.000Z" });
});

test("an undo of ready does not ask about a different job in repair", async () => {
  await take(agus);
  await changeAll(1, 2, [["ready", agus]]);
  await take(agus);

  expect((await change(1, "ready_undone", agus, { version: 3 })).status).toBe(200);
});

test("a mechanic with a job in repair gets a question before they continue a different job", async () => {
  await take(agus);
  await changeAll(1, 2, [["waiting_for_parts", agus]]);
  await take(agus);

  const question = await change(1, "in_repair", agus, { version: 3 });

  expect(question.status).toBe(409);
  expect(await question.json()).toMatchObject({
    error: "has_job_in_repair",
    jobs: [{ id: 3, plate: "AG5540YV" }],
  });
  expect(await readChanges(1)).toEqual(["added", "in_repair", "waiting_for_parts"]);

  const answer = await change(1, "in_repair", agus, { version: 3, acceptsOneMore: true });
  expect(answer.status).toBe(200);
  expect(await readChanges(1)).toHaveLength(4);
});

test("the question has all jobs in repair of the mechanic, but not the job that they continue", async () => {
  await take(agus);
  await changeAll(1, 2, [["waiting_for_parts", agus]]);
  await take(agus);
  await take(rian);
  await take(agus);

  const jobs = await fetchOpenJobs();
  const jobsOfAgus = jobs.filter(
    ({ status, repairMechanic }) => status === "in_repair" && repairMechanic?.id === agus,
  );
  expect(jobsOfAgus).toHaveLength(2);
  const question = await change(1, "in_repair", agus, { version: 3 });
  expect(await question.json()).toEqual({ error: "has_job_in_repair", jobs: jobsOfAgus });
});

test("there is no question without a job in repair of the same mechanic", async () => {
  await take(agus);
  await take(rian);
  await changeAll(1, 2, [["waiting_for_parts", agus]]);

  expect((await change(1, "in_repair", agus, { version: 3 })).status).toBe(200);
});

test("the front desk gets no question when it continues the job of a mechanic", async () => {
  await take(agus);
  await changeAll(1, 2, [["waiting_for_parts", agus]]);
  await take(agus);
  // Rian works at the front desk too, and has a job in repair.
  await take(rian);

  expect((await change(1, "in_repair", rian, { version: 3 })).status).toBe(200);
});

test("if another person changed the job first, the answer has the new data and nothing changes", async () => {
  await take(agus);
  await changeAll(1, 2, [["waiting_for_parts", frontDesk]]);

  const response = await change(1, "ready", agus, { version: 2 });

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: "job_changed",
    job: await (await fetchJob(1)).json(),
  });
  expect(await readChanges(1)).toEqual(["added", "in_repair", "waiting_for_parts"]);
});

test("the server refuses the undo of a collected job, and says that it is collected", async () => {
  await take(agus);
  await changeAll(1, 2, [
    ["ready", agus],
    ["collected", frontDesk],
  ]);

  const response = await change(1, "ready_undone", agus, { version: 3 });

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "job_changed",
    job: { status: "collected" },
  });
  expect(await readChanges(1)).toEqual(["added", "in_repair", "ready", "collected"]);
});

test("of an undo and a collection at the same time, only one happens", async () => {
  await take(agus);
  await changeAll(1, 2, [["ready", agus]]);

  const responses = await Promise.all([
    change(1, "ready_undone", agus, { version: 3 }),
    change(1, "collected", frontDesk, { version: 3 }),
    change(1, "ready_undone", agus, { version: 3 }),
    change(1, "collected", owner, { version: 3 }),
  ]);

  expect(responses.map(({ status }) => status).sort()).toEqual([200, 409, 409, 409]);
  const changes = await readChanges(1);
  expect(changes).toHaveLength(4);
  const isUndone = changes[3] === "ready_undone";
  const times = Object.values((await readTimes(1)) ?? {});
  expect(times.map((time) => time === null)).toEqual([isUndone, isUndone]);
});

test("the same request many times at the same moment changes the job one time", async () => {
  await take(agus);
  const input = { version: 2, requestNumber: crypto.randomUUID() };

  const responses = await Promise.all(
    Array.from({ length: 8 }, () => change(1, "ready", agus, input)),
  );

  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: 1, status: "ready", version: 3 });
  }
  expect(await readChanges(1)).toEqual(["added", "in_repair", "ready"]);
});

test("the same request gives the same answer after a later change, and changes nothing", async () => {
  await take(agus);
  const input = { version: 2, requestNumber: crypto.randomUUID() };
  const first = await (await change(1, "ready", agus, input)).json();
  await changeAll(1, 3, [["ready_undone", agus]]);

  const second = await change(1, "ready", agus, input);

  expect(second.status).toBe(200);
  expect(await second.json()).toEqual(first);
  expect(await readChanges(1)).toEqual(["added", "in_repair", "ready", "ready_undone"]);
});

test("the same request to take a job keeps the version that the job had then", async () => {
  const requestNumber = crypto.randomUUID();
  const body = JSON.stringify({ requestNumber });
  await send("/api/jobs/take-next", body, agus);
  await changeAll(1, 2, [["ready", agus]]);

  const again = await send("/api/jobs/take-next", body, agus);

  // With the newest version, an old screen could change the job without its new data.
  expect(await again.json()).toMatchObject({ id: 1, status: "in_repair", version: 2 });
});

test("a request number of a different job does not change this job", async () => {
  await take(agus);
  await take(agus);
  const requestNumber = crypto.randomUUID();
  await change(1, "ready", agus, { version: 2, requestNumber });

  const response = await change(3, "ready", agus, { version: 2, requestNumber });

  expect(response.status).toBe(400);
  expect(await readChanges(3)).toEqual(["added", "in_repair"]);
});

test("each change adds one to the version, and the list has it too", async () => {
  await take(agus);
  await changeAll(1, 2, [["ready", agus]]);

  expect((await fetchOpenJobs()).map(({ version }) => version)).toEqual([3, 1, 1, 1, 1, 1]);
});

const requestNumber = "11111111-1111-4111-8111-111111111111";

test.each([
  "",
  "null",
  "{}",
  JSON.stringify({ requestNumber: "1", change: "ready", version: 2 }),
  JSON.stringify({ requestNumber, change: "ready" }),
  JSON.stringify({ requestNumber, change: "ready", version: "2" }),
  JSON.stringify({ requestNumber, change: "ready", version: 2.5 }),
  JSON.stringify({ requestNumber, change: "waiting", version: 2 }),
  JSON.stringify({ requestNumber, change: "cancelled", version: 2 }),
])("a request with the text %j is refused", async (body) => {
  await take(agus);

  expect((await send("/api/jobs/1/changes", body, agus)).status).toBe(400);
  expect(await readChanges(1)).toHaveLength(2);
});

test.each(["99", "0", "1x", "1/changes/2", "", "99999999999999999999"])(
  'there is no job at the address "%s"',
  async (jobId) => {
    expect((await fetchJob(jobId)).status).toBe(404);
  },
);

test("a change of an unknown job is refused", async () => {
  expect((await change(99, "ready", agus, { version: 1 })).status).toBe(404);
});

test("the addresses of a job accept only their own methods", async () => {
  const wrongPost = await send("/api/jobs/1", "{}", agus);
  expect(wrongPost.status).toBe(405);
  expect(wrongPost.headers.get("Allow")).toBe("GET");
  const wrongGet = await fetchJob("1/changes");
  expect(wrongGet.status).toBe(405);
  expect(wrongGet.headers.get("Allow")).toBe("POST");
});

test("jobs of an older database get the version that their history gives", async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 3));
  await env.DB.exec(
    "INSERT INTO staff (id, name, roles) VALUES (2, 'Dewi', '[\"front_desk\"]'), (3, 'Agus', '[\"mechanic\"]')",
  );
  await env.DB.exec(
    "INSERT INTO job (id, plate, customer_name, problem, status, created_time, repair_mechanic_id) VALUES (1, 'B1234XYZ', 'Pak Yanto', 'Servis rutin', 'in_repair', '2026-12-16T05:10:00.000Z', 3)",
  );
  await env.DB.exec(
    "INSERT INTO job_event (id, job_id, staff_id, time, change, request_number) VALUES (1, 1, 2, '2026-12-16T05:10:00.000Z', 'added', 'sample-1'), (7, 1, 3, '2026-12-16T07:10:00.000Z', 'in_repair', 'sample-7')",
  );

  // The sample data adds the other people and jobs.
  await prepareShop();
  await env.DB.exec(
    "UPDATE staff SET (pin_hash, pin_salt) = (SELECT pin_hash, pin_salt FROM staff WHERE id = 4) WHERE pin_hash IS NULL",
  );

  expect((await fetchOpenJobs()).map(({ version }) => version)).toEqual([2, 1, 1, 1, 1, 1]);
  const job = await (await fetchJob(1)).json();
  expect(job).toMatchObject({ history: [{ change: "added" }, { change: "in_repair" }] });
  await changeAll(1, 2, [["ready", agus]]);
});
