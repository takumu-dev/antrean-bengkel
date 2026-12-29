import { reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readJobs } from "../../src/pages/api.ts";
import type { StatusChange } from "../../src/shared/job.ts";
import { numberInFront } from "../../src/shared/queue-rules.ts";
import type { StaffRecord } from "../../src/shared/staff-record.ts";
import worker from "../../src/worker/index.ts";
import { fetchAs, origin, prepareShop, readCookie, signIn, type StaffId } from "./requests.ts";

// These numbers are in the sample data. All its jobs wait. Jobs 2 and 5 are for Joko, and job 4 is
// for Agus.
const owner = 1;
const frontDesk = 2;
const agus = 3;
const joko = 4;
const rian = 5;
const sampleJobs = 6;

function post(address: string, data: object, staffId: StaffId = frontDesk): Promise<Response> {
  const body = JSON.stringify({ requestNumber: crypto.randomUUID(), ...data });
  return fetchAs(staffId, address, { method: "POST", body });
}

const newJob = { plate: "D1234ABC", customerName: "Bu Tuti", problem: "Ganti oli" };

function addJob(input: object): Promise<Response> {
  return post("/api/jobs", { ...newJob, ...input });
}

function takeNext(staffId: StaffId): Promise<Response> {
  return post("/api/jobs/take-next", { acceptsOneMore: true }, staffId);
}

function change(
  jobId: number,
  newChange: StatusChange,
  version: number,
  staffId: StaffId,
): Promise<Response> {
  return post(`/api/jobs/${jobId.toString()}/changes`, { change: newChange, version }, staffId);
}

/** `null` is "no named mechanic". */
function move(
  jobId: number,
  version: number,
  mechanicId: number | null,
  staffId: StaffId = frontDesk,
  requestNumber: string = crypto.randomUUID(),
): Promise<Response> {
  const address = `/api/jobs/${jobId.toString()}/mechanic`;
  return post(address, { version, mechanicId, requestNumber }, staffId);
}

async function moveAll(...moves: readonly Parameters<typeof move>[]): Promise<void> {
  for (const input of moves) expect((await move(...input)).status).toBe(200);
}

function endAccess(staffId: number, way: "stop" | "remove"): Promise<Response> {
  return post(`/api/staff/${staffId.toString()}/${way}`, {}, owner);
}

/** The numbers of the jobs, or `undefined` if the person is not in the list any more. */
async function readJobsToMove(staffId: number): Promise<readonly number[] | undefined> {
  const { staff } = await (
    await fetchAs(owner, "/api/staff")
  ).json<{ readonly staff: readonly StaffRecord[] }>();
  return staff.find(({ id }) => id === staffId)?.jobsToMove.map(({ id }) => id);
}

async function readNumbers(): Promise<readonly (number | null)[]> {
  const jobs = await fetchJobs();
  return jobs.map((job) => numberInFront(job, jobs));
}

async function fetchJobs() {
  const jobs = readJobs(await (await fetchAs(frontDesk, "/api/jobs")).json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

beforeEach(prepareShop);

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

test("a new job with a named mechanic is taken only by that mechanic", async () => {
  const response = await addJob({ namedMechanicId: joko });

  expect(response.status).toBe(201);
  const named = { id: 7, namedMechanic: { id: joko, name: "Joko" }, repairMechanic: null };
  expect(await response.json()).toMatchObject(named);
  expect((await fetchJobs())[sampleJobs]).toMatchObject(named);
  for (const id of [1, 3, 4, 6]) {
    expect(await (await takeNext(agus)).json()).toMatchObject({ id });
  }
  expect(await (await takeNext(agus)).json()).toMatchObject({ error: "no_job_waits" });
  for (const id of [2, 5, 7]) {
    expect(await (await takeNext(joko)).json()).toMatchObject({ id });
  }
});

test("a named mechanic who cannot get jobs is refused, and no job is saved", async () => {
  await endAccess(joko, "stop");
  await endAccess(agus, "remove");

  // Dewi is not a mechanic, and nobody has the number 99.
  for (const namedMechanicId of [joko, agus, frontDesk, 99]) {
    const response = await addJob({ namedMechanicId });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "mechanic_unavailable" });
  }
  // Also after the front desk confirmed a second job for the same plate.
  const confirmed = { plate: "B1234XYZ", acceptsSecondJob: true, namedMechanicId: joko };
  expect(await (await addJob(confirmed)).json()).toEqual({ error: "mechanic_unavailable" });
  expect(await fetchJobs()).toHaveLength(sampleJobs);
});

test.each(["4", 0.5, true, {}])(
  "a new job with the named mechanic %j is refused",
  async (wrong) => {
    expect((await addJob({ namedMechanicId: wrong })).status).toBe(400);
    expect(await fetchJobs()).toHaveLength(sampleJobs);
  },
);

test("the same request to add a job gives the same answer after the name changed", async () => {
  const input = { requestNumber: crypto.randomUUID(), namedMechanicId: joko };
  const first = await (await addJob(input)).json();
  await moveAll([7, 1, agus]);

  expect(await (await addJob(input)).json()).toEqual(first);
  expect(await fetchJobs()).toHaveLength(sampleJobs + 1);
});

test("the front desk gives a waiting job to a mechanic, and removes the name again", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T02:00:00Z") });
  const named = await move(1, 1, joko);

  expect(named.status).toBe(200);
  const job = { id: 1, status: "waiting", repairMechanic: null };
  const added = { change: "added", staffName: "Dewi" };
  const toJoko = {
    time: "2026-12-29T02:00:00.000Z",
    staffName: "Dewi",
    change: "named_mechanic_changed",
    mechanicName: "Joko",
  };
  expect(await named.json()).toMatchObject({
    ...job,
    namedMechanic: { id: joko, name: "Joko" },
    version: 2,
    history: [added, toJoko],
  });
  expect(await (await takeNext(agus)).json()).toMatchObject({ id: 3 });

  vi.setSystemTime(new Date("2026-12-29T02:05:00Z"));
  const free = await move(1, 2, null, owner);

  const toAnyone = {
    time: "2026-12-29T02:05:00.000Z",
    staffName: "Wulan",
    change: "named_mechanic_changed",
    mechanicName: null,
  };
  const newest = { ...job, namedMechanic: null, version: 3, history: [added, toJoko, toAnyone] };
  expect(await free.json()).toMatchObject(newest);
  expect(await (await fetchAs(owner, "/api/jobs/1")).json()).toMatchObject(newest);
  // The job kept its place in the queue.
  expect(await (await takeNext(agus)).json()).toMatchObject({ id: 1 });
});

test("the number in front is correct after each change of the name", async () => {
  expect(await readNumbers()).toEqual([0, 1, 2, 2, 3, 5]);
  await moveAll([3, 1, joko]);
  expect(await readNumbers()).toEqual([0, 1, 2, 1, 3, 5]);
  await moveAll([2, 1, null]);
  expect(await readNumbers()).toEqual([0, 1, 2, 2, 3, 5]);
  await moveAll([4, 1, joko]);
  expect(await readNumbers()).toEqual([0, 1, 2, 3, 4, 5]);
});

test("a mechanic who cannot get jobs is refused, and nothing changes", async () => {
  await takeNext(rian);
  await endAccess(rian, "stop");
  await endAccess(joko, "stop");
  await endAccess(agus, "remove");
  const jobs = await fetchJobs();

  const inRepair = { id: 1, version: 2 };
  const waiting = { id: 6, version: 1 };
  for (const { id, version } of [inRepair, waiting]) {
    for (const mechanicId of [joko, agus, frontDesk, 99]) {
      const response = await move(id, version, mechanicId);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "mechanic_unavailable" });
    }
  }
  expect((await move(6, 1, rian)).status).toBe(409);
  expect(await fetchJobs()).toEqual(jobs);
});

/** Moves job 1. The other change comes after all checks of this request, and before its change. */
async function moveDuring(
  otherChange: () => Promise<Response>,
  version: number,
  mechanicId: number,
): Promise<Response> {
  const db = env.DB;
  const batch = db.batch.bind(db);
  const phone = readCookie(await signIn("Dewi"));
  vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
    expect((await otherChange()).status).toBe(200);
    return batch(statements);
  });
  const request = new Request<unknown, IncomingRequestCfProperties>(
    `${origin}/api/jobs/1/mechanic`,
    {
      method: "POST",
      headers: { Origin: origin, Cookie: phone },
      body: JSON.stringify({ requestNumber: crypto.randomUUID(), version, mechanicId }),
    },
  );
  return worker.fetch(request, { ...env, DB: db });
}

test("a mechanic who is removed during the request does not get the job", async () => {
  const response = await moveDuring(() => endAccess(joko, "remove"), 1, joko);

  expect(await response.json()).toEqual({ error: "mechanic_unavailable" });
  expect((await fetchJobs())[0]).toMatchObject({ namedMechanic: null, version: 1 });
});

test("the waiting jobs of a removed mechanic keep their place, and the removal is then complete", async () => {
  await endAccess(joko, "remove");
  expect(await readJobsToMove(joko)).toEqual([2, 5]);

  await moveAll([2, 1, null]);
  expect(await readJobsToMove(joko)).toEqual([5]);
  await moveAll([5, 1, agus]);

  expect(await readJobsToMove(joko)).toBeUndefined();
  for (const id of [1, 2, 3, 4, 5, 6]) {
    expect(await (await takeNext(agus)).json()).toMatchObject({ id });
  }
});

test.each(["in_repair", "waiting_for_parts"] as const)(
  "a job that is %s keeps its status, and counts for the new mechanic when it is ready",
  async (status) => {
    await takeNext(joko);
    if (status === "waiting_for_parts") await change(1, status, 2, joko);
    const version = status === "in_repair" ? 2 : 3;
    await endAccess(joko, "remove");

    // Somebody must complete the repair, so "no mechanic" is not possible.
    expect((await move(1, version, null)).status).toBe(400);
    const response = await move(1, version, agus);

    expect(await response.json()).toMatchObject({
      status,
      namedMechanic: null,
      repairMechanic: { id: agus, name: "Agus" },
      version: version + 1,
    });
    if (status === "waiting_for_parts") await change(1, "in_repair", version + 1, agus);
    const lastVersion = status === "in_repair" ? 3 : 5;
    const ready = await change(1, "ready", lastVersion, agus);
    const job = await ready.json<{ readonly history: readonly object[] }>();
    expect(job).toMatchObject({ status: "ready", repairMechanic: { id: agus } });
    expect(job.history).toContainEqual(
      expect.objectContaining({
        change: "repair_mechanic_changed",
        staffName: "Dewi",
        mechanicName: "Agus",
      }),
    );
  },
);

test("a job in repair stays with its mechanic as long as the mechanic has access", async () => {
  await takeNext(joko);

  const response = await move(1, 2, agus);
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: "not_permitted" });

  await endAccess(joko, "stop");
  expect((await move(1, 2, agus)).status).toBe(200);
  // Joko comes back, but the job stays with Agus.
  expect((await post(`/api/staff/${joko.toString()}/pin`, { pin: "482915" }, owner)).ok).toBe(true);
  expect((await fetchJobs())[0]).toMatchObject({ repairMechanic: { id: agus } });
});

test("a mechanic who gets access again during the request keeps the repair", async () => {
  await takeNext(joko);
  await endAccess(joko, "stop");

  const response = await moveDuring(
    () => post(`/api/staff/${joko.toString()}/pin`, { pin: "482915" }, owner),
    2,
    agus,
  );

  expect(await response.json()).toEqual({ error: "not_permitted" });
  expect((await fetchJobs())[0]).toMatchObject({ repairMechanic: { id: joko }, version: 2 });
});

test("nobody can change the mechanic of a job after the repair", async () => {
  await takeNext(joko);
  await change(1, "ready", 2, joko);
  await endAccess(joko, "remove");
  expect((await move(1, 3, agus)).status).toBe(403);

  await change(1, "collected", 3, frontDesk);
  expect((await move(1, 4, agus)).status).toBe(403);
});

test("if the job changed first, the answer has the new data and the mechanic stays", async () => {
  await takeNext(rian);

  const response = await move(1, 1, joko);

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "job_changed",
    job: { id: 1, status: "in_repair", namedMechanic: null, version: 2 },
  });
});

test("of two changes at the same moment, only one happens", async () => {
  const responses = await Promise.all([move(1, 1, joko), move(1, 1, agus), takeNext(rian)]);

  const [first, second, taken] = responses.map(({ status }) => status);
  expect(taken).toBe(200);
  expect([first, second].filter((status) => status === 200).length).toBeLessThanOrEqual(1);
  const job = (await fetchJobs())[0];
  expect(job?.version).toBe(2);
  expect(job?.status === "in_repair").toBe(job?.namedMechanic === null);
});

test("the same request many times changes the name one time, also after a later change", async () => {
  const requestNumber = crypto.randomUUID();
  const responses = await Promise.all(
    Array.from({ length: 6 }, () => move(1, 1, joko, frontDesk, requestNumber)),
  );
  const answers = await Promise.all(responses.map((response) => response.json()));
  expect(answers[0]).toMatchObject({ namedMechanic: { id: joko }, version: 2 });
  for (const answer of answers) expect(answer).toEqual(answers[0]);

  await moveAll([1, 2, agus]);
  await takeNext(agus);
  const again = await move(1, 1, joko, frontDesk, requestNumber);

  expect(again.status).toBe(200);
  expect(await again.json()).toEqual(answers[0]);
  expect((await fetchJobs())[0]).toMatchObject({ namedMechanic: { id: agus }, version: 4 });
});

test("the same request to move a repair gives the same answer after the next move", async () => {
  await takeNext(joko);
  await endAccess(joko, "stop");
  const requestNumber = crypto.randomUUID();
  const first = await (await move(1, 2, agus, frontDesk, requestNumber)).json();
  await endAccess(agus, "stop");
  await moveAll([1, 3, rian]);

  expect(await (await move(1, 2, agus, frontDesk, requestNumber)).json()).toEqual(first);
  expect((await fetchJobs())[0]).toMatchObject({ repairMechanic: { id: rian }, version: 4 });
});

test("the same request gives the same answer after a later change of a different type", async () => {
  await takeNext(joko);
  const parts = { requestNumber: crypto.randomUUID(), change: "waiting_for_parts", version: 2 };
  const firstParts = await (await post("/api/jobs/1/changes", parts, joko)).json();
  await endAccess(joko, "stop");
  const requestNumber = crypto.randomUUID();
  const firstMove = await (await move(1, 3, agus, frontDesk, requestNumber)).json();
  const repair = { requestNumber: crypto.randomUUID(), change: "in_repair", version: 4 };
  const firstRepair = await (await post("/api/jobs/1/changes", repair)).json();
  expect(firstRepair).toMatchObject({ status: "in_repair", repairMechanic: { id: agus } });
  await change(1, "ready", 5, agus);

  expect(await (await post("/api/jobs/1/changes", repair)).json()).toEqual(firstRepair);
  expect(await (await move(1, 3, agus, frontDesk, requestNumber)).json()).toEqual(firstMove);
  // The front desk can send this request too, because Joko has no access any more.
  const again = await post("/api/jobs/1/changes", parts, frontDesk);
  expect(await again.json()).toEqual(firstParts);
  expect((await fetchJobs())[0]).toMatchObject({ status: "ready", version: 6 });
});

test("a job that an earlier try saved is shown, also if its mechanic cannot get jobs now", async () => {
  const earlier = crypto.randomUUID();
  await addJob({ requestNumber: earlier, namedMechanicId: joko });
  await endAccess(joko, "stop");

  const response = await addJob({
    problem: "Ganti oli dan rem",
    namedMechanicId: joko,
    earlierRequestNumbers: [earlier],
  });

  expect(await response.json()).toMatchObject({ error: "earlier_try_saved", job: { id: 7 } });
});

test("a change to the same mechanic is refused, so that the history shows only real changes", async () => {
  expect((await move(2, 1, joko)).status).toBe(400);
  expect((await move(1, 1, null)).status).toBe(400);
});

test.each([
  {},
  { version: 1 },
  { version: 1, mechanicId: "4" },
  { version: 1, mechanicId: 0.5 },
  { version: "1", mechanicId: joko },
  { version: null, mechanicId: joko },
  { version: 1, mechanicId: joko, requestNumber: "1" },
])("a change of the mechanic with the data %j is refused", async (data) => {
  expect((await post("/api/jobs/1/mechanic", data)).status).toBe(400);
  expect((await fetchJobs())[0]).toMatchObject({ namedMechanic: null, version: 1 });
});

test("a change of the mechanic of an unknown job is refused", async () => {
  expect((await move(99, 1, joko)).status).toBe(404);
  expect((await fetchAs(frontDesk, "/api/jobs/1/mechanic")).status).toBe(405);
});

test("the front desk gets the mechanics who can get a job, and a mechanic does not", async () => {
  async function readMechanics(staffId: StaffId): Promise<unknown> {
    const answer = await (await fetchAs(staffId, "/api/jobs")).json<{ mechanics?: unknown }>();
    return answer.mechanics;
  }
  const [toAgus, toJoko, toRian] = [
    { id: agus, name: "Agus" },
    { id: joko, name: "Joko" },
    { id: rian, name: "Rian" },
  ];
  expect(await readMechanics(frontDesk)).toEqual([toAgus, toJoko, toRian]);
  expect(await readMechanics(agus)).toBeUndefined();

  await endAccess(joko, "stop");
  await endAccess(agus, "remove");
  expect(await readMechanics(owner)).toEqual([toRian]);
});
