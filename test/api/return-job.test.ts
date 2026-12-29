import { reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OpenState } from "../../src/shared/job.ts";
import { numberInFront } from "../../src/shared/queue-rules.ts";
import worker from "../../src/worker/index.ts";
import {
  agus,
  cancel,
  changeStatus,
  correct,
  endAccess,
  fetchJob,
  fetchOpenJobs,
  frontDesk,
  joko,
  owner,
  post,
  readChanges,
  readReturnable,
  readTimes,
  rian,
  returnJob,
  saved,
  takeNext,
} from "./job-changes.ts";
import { fetchAs, origin, prepareShop, readCookie, signIn } from "./requests.ts";

/** 09.00 on this day in the shop. */
const morning = "2026-12-29T02:00:00.000Z";
const lastMinute = "2026-12-29T16:59:59.999Z";
const midnight = "2026-12-29T17:00:00.000Z";

function setTime(time: string): void {
  vi.setSystemTime(new Date(time));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(morning) });
  await prepareShop();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

/** Job 2 has the named mechanic Joko. Agus repairs it. Returns its version. */
async function prepareJob(status: OpenState): Promise<number> {
  if (status === "waiting") return 1;
  await saved(correct(2, { status, repairMechanicId: agus }));
  return 2;
}

const states = ["waiting", "in_repair", "waiting_for_parts", "ready"] as const;

test.each(states)(
  "a job that is %s can be cancelled, and at 23.59 it comes back as before",
  async (status) => {
    const version = await prepareJob(status);
    const before = await fetchJob(2);
    const timesBefore = await readTimes(2);
    const jobs = await fetchOpenJobs();
    setTime("2026-12-29T03:00:00.000Z");

    const cancelled = await saved(cancel(2, version));

    expect(cancelled).toMatchObject({ status: "cancelled", version: version + 1 });
    expect(cancelled.history.at(-1)).toMatchObject({
      change: "cancelled",
      staffName: "Dewi",
      time: "2026-12-29T03:00:00.000Z",
    });
    expect(await readTimes(2)).toEqual({ ...timesBefore, closingTime: "2026-12-29T03:00:00.000Z" });
    expect((await fetchOpenJobs()).map(({ id }) => id)).toEqual([1, 3, 4, 5, 6]);

    setTime(lastMinute);
    const returned = await saved(returnJob(2, version + 1, {}, owner));

    const { history, ...data } = before;
    expect(returned).toMatchObject({ ...data, version: version + 2 });
    expect(returned.history.slice(0, history.length)).toEqual(history);
    expect(returned.history.at(-1)).toMatchObject({
      change: "returned",
      staffName: "Wulan",
      time: lastMinute,
    });
    expect(await fetchJob(2)).toEqual(returned);
    expect(await readTimes(2)).toEqual(timesBefore);
    // The same place in the queue order.
    expect(await fetchOpenJobs()).toEqual(
      jobs.map((job) => (job.id === 2 ? { ...job, version: version + 2 } : job)),
    );
  },
);

test.each(states)("a job that was %s cannot come back at 00.00", async (status) => {
  const version = await prepareJob(status);
  setTime(lastMinute);
  await saved(cancel(2, version));
  expect(await readReturnable()).toEqual([2]);
  setTime(midnight);

  const response = await returnJob(2, version + 1);

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "too_late" });
  expect(await fetchJob(2)).toMatchObject({ status: "cancelled", version: version + 1 });
  expect(await readReturnable()).toEqual([]);
});

test("a job that was cancelled at 00.00 can come back on the whole new day", async () => {
  setTime(midnight);
  await saved(cancel(1, 1));
  setTime("2026-12-30T16:59:59.999Z");
  await saved(returnJob(1, 2));
});

test("a collected job can go back to ready for 24 hours, and not later", async () => {
  await saved(correct(1, { status: "ready", repairMechanicId: agus }));
  await saved(correct(3, { status: "ready", repairMechanicId: agus }));
  await saved(changeStatus(1, 2, "collected"));
  await saved(changeStatus(3, 2, "collected"));
  setTime("2026-12-30T01:59:59.999Z");
  expect(await readReturnable()).toEqual([3, 1]);

  const job = await saved(returnJob(1, 3));

  expect(job).toMatchObject({ status: "ready", repairMechanic: { id: agus }, version: 4 });
  expect(job.history.at(-1)).toMatchObject({ change: "ready", staffName: "Dewi" });
  expect(await readTimes(1)).toEqual({ readyTime: morning, closingTime: null });

  setTime("2026-12-30T02:00:00.000Z");
  expect(await readReturnable()).toEqual([]);
  expect(await (await returnJob(3, 3)).json()).toEqual({ error: "too_late" });
  expect(await fetchJob(3)).toMatchObject({ status: "collected" });
});

test("the same request to return a job makes one change, also after the end of the day", async () => {
  await saved(cancel(1, 1));
  const requestNumber = crypto.randomUUID();
  const answers = await Promise.all(
    Array.from({ length: 5 }, () => saved(returnJob(1, 2, { requestNumber }))),
  );
  for (const answer of answers) expect(answer).toEqual(answers[0]);
  expect(await readChanges(1)).toEqual(["added", "cancelled", "returned"]);

  await takeNext(agus);
  setTime(midnight);
  expect(await saved(returnJob(1, 2, { requestNumber }))).toEqual(answers[0]);
  expect(await readChanges(1)).toEqual(["added", "cancelled", "returned", "in_repair"]);
});

test("the same request to cancel a job makes one change, also after the return", async () => {
  await takeNext(agus);
  const requestNumber = crypto.randomUUID();
  const first = await saved(cancel(1, 2, { requestNumber }));
  await saved(returnJob(1, 3));

  expect(await saved(cancel(1, 2, { requestNumber }))).toEqual(first);
  expect(await fetchJob(1)).toMatchObject({ status: "in_repair", version: 4 });
});

test("the front desk can cancel and return the same job again, and the time starts again", async () => {
  await takeNext(agus);
  await saved(cancel(1, 2));
  await saved(returnJob(1, 3));
  setTime(midnight);
  await saved(cancel(1, 4));
  setTime("2026-12-30T10:00:00.000Z");

  expect(await saved(returnJob(1, 5))).toMatchObject({
    status: "in_repair",
    repairMechanic: { id: agus },
  });
  expect(await readChanges(1)).toEqual([
    "added",
    "in_repair",
    "cancelled",
    "returned",
    "cancelled",
    "returned",
  ]);
});

test("the numbers in front are the same as before after the return of a waiting job", async () => {
  async function readNumbers(): Promise<readonly (number | null)[]> {
    const jobs = await fetchOpenJobs();
    return jobs.map((job) => numberInFront(job, jobs));
  }
  const before = await readNumbers();
  await saved(cancel(1, 1));
  expect((await readNumbers())[0]).toBe(0);
  await saved(returnJob(1, 2));

  expect(await readNumbers()).toEqual(before);
});

test("a returned repair stays in repair when its mechanic has another job in repair", async () => {
  await takeNext(agus);
  await saved(cancel(1, 2));
  await takeNext(agus);

  await saved(returnJob(1, 3));

  const jobs = (await fetchOpenJobs()).filter(({ status }) => status === "in_repair");
  expect(jobs.map(({ id, repairMechanic }) => [id, repairMechanic?.id])).toEqual([
    [1, agus],
    [3, agus],
  ]);
});

test.each(["cancelled", "collected"] as const)(
  "the return of a job that is %s asks first if its plate has another open job",
  async (status) => {
    if (status === "cancelled") await saved(cancel(1, 1));
    else {
      await saved(correct(1, { status: "ready", repairMechanicId: agus }));
      await saved(changeStatus(1, 2, status));
    }
    const { version } = await fetchJob(1);
    const added = { plate: "B1234XYZ", customerName: "Pak Yanto", problem: "Servis rutin" };
    expect((await post("/api/jobs", added)).status).toBe(201);

    const response = await returnJob(1, version);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: "plate_has_open_job",
      job: { id: 7, status: "waiting" },
    });
    expect(await fetchJob(1)).toMatchObject({ status, version });

    await saved(returnJob(1, version, { acceptsSecondJob: true }));
    expect((await fetchOpenJobs()).map(({ id }) => id)).toContain(1);
  },
);

test.each(["in_repair", "waiting_for_parts"] as const)(
  "a job that was %s needs another mechanic if its mechanic was removed",
  async (status) => {
    const version = await prepareJob(status);
    await saved(cancel(2, version));
    await endAccess(agus, "remove");

    for (const data of [{}, { mechanicId: agus }, { mechanicId: frontDesk }]) {
      const response = await returnJob(2, version + 1, { ...data, acceptsSecondJob: true });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: "mechanic_unavailable",
        field: "repairMechanic",
      });
    }
    // Somebody must complete the repair.
    expect((await returnJob(2, version + 1, { mechanicId: null })).status).toBe(400);
    expect(await fetchJob(2)).toMatchObject({ status: "cancelled", version: version + 1 });

    const job = await saved(returnJob(2, version + 1, { mechanicId: rian }));
    expect(job).toMatchObject({
      status,
      namedMechanic: { id: joko },
      repairMechanic: { id: rian },
      version: version + 2,
    });
    expect(job.history.slice(-2)).toMatchObject([
      { change: "returned", mechanicName: null },
      { change: "repair_mechanic_changed", mechanicName: "Rian" },
    ]);
  },
);

test.each([agus, null])(
  "a waiting job gets the new name %j if its named mechanic was removed",
  async (mechanicId) => {
    await saved(cancel(2, 1));
    await endAccess(joko, "remove");
    const response = await returnJob(2, 2);
    expect(await response.json()).toEqual({
      error: "mechanic_unavailable",
      field: "namedMechanic",
    });

    const requestNumber = crypto.randomUUID();
    const job = await saved(returnJob(2, 2, { mechanicId, requestNumber }));

    expect(job).toMatchObject({
      status: "waiting",
      namedMechanic: mechanicId === null ? null : { id: agus, name: "Agus" },
      repairMechanic: null,
    });
    await saved(cancel(2, 3));
    expect(await saved(returnJob(2, 2, { mechanicId, requestNumber }))).toEqual(job);
  },
);

test("a job that was ready comes back without a question after the removal of its mechanic", async () => {
  await saved(correct(1, { status: "ready", repairMechanicId: agus }));
  await saved(cancel(1, 2));
  await endAccess(agus, "remove");

  expect((await returnJob(1, 3, { mechanicId: rian })).status).toBe(400);
  expect(await saved(returnJob(1, 3))).toMatchObject({
    status: "ready",
    repairMechanic: { id: agus },
  });
});

test("a job of a mechanic who is only stopped comes back, and is then a job to move", async () => {
  await saved(cancel(2, 1));
  await endAccess(joko, "stop");

  expect(await saved(returnJob(2, 2))).toMatchObject({ namedMechanic: { id: joko } });

  const answer = await (await fetchAs(owner, "/api/jobs")).json<{ jobIdsToMove: unknown }>();
  expect(answer.jobIdsToMove).toEqual([2, 5]);
});

test("a mechanic who is removed during the return does not get the job", async () => {
  await saved(cancel(2, 1));
  const db = env.DB;
  const batch = db.batch.bind(db);
  const phone = readCookie(await signIn("Dewi"));
  vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
    await endAccess(joko, "remove");
    return batch(statements);
  });
  const request = new Request<unknown, IncomingRequestCfProperties>(`${origin}/api/jobs/2/return`, {
    method: "POST",
    headers: { Origin: origin, Cookie: phone },
    body: JSON.stringify({ requestNumber: crypto.randomUUID(), version: 2 }),
  });
  const response = await worker.fetch(request, { ...env, DB: db });

  expect(await response.json()).toEqual({ error: "mechanic_unavailable", field: "namedMechanic" });
  expect(await fetchJob(2)).toMatchObject({ status: "cancelled", version: 2 });
});

test("of two returns at the same moment, the second person gets the open job", async () => {
  await saved(cancel(1, 1));
  const db = env.DB;
  const prepare = db.prepare.bind(db);
  const phone = readCookie(await signIn("Dewi"));
  // The other return comes after the server read the job, and before it reads the closing time.
  const spy = vi.spyOn(db, "prepare").mockImplementation((sql) => {
    const statement = prepare(sql);
    if (!sql.startsWith("SELECT status, closing_time AS closingTime FROM job WHERE id = ?")) {
      return statement;
    }
    const bind = statement.bind.bind(statement);
    vi.spyOn(statement, "bind").mockImplementation((...values) => {
      const bound = bind(...values);
      const first = bound.first.bind(bound);
      vi.spyOn(bound, "first").mockImplementation(async () => {
        spy.mockImplementation(prepare);
        await saved(returnJob(1, 2));
        return first();
      });
      return bound;
    });
    return statement;
  });
  const request = new Request<unknown, IncomingRequestCfProperties>(`${origin}/api/jobs/1/return`, {
    method: "POST",
    headers: { Origin: origin, Cookie: phone },
    body: JSON.stringify({ requestNumber: crypto.randomUUID(), version: 2 }),
  });
  const response = await worker.fetch(request, { ...env, DB: db });

  expect(await response.json()).toMatchObject({ error: "job_changed", job: { status: "waiting" } });
});

test("the list has the newest closed job first, and only the front desk and the owner get it", async () => {
  expect(await readReturnable()).toEqual([]);
  await saved(correct(4, { status: "ready", repairMechanicId: agus }));
  await saved(cancel(5, 1));
  setTime("2026-12-29T03:00:00.000Z");
  await saved(changeStatus(4, 2, "collected"));
  setTime("2026-12-29T04:00:00.000Z");
  await saved(cancel(1, 1));

  expect(await readReturnable()).toEqual([1, 4, 5]);
  expect(await readReturnable(owner)).toEqual([1, 4, 5]);
  expect(await readReturnable(rian)).toEqual([1, 4, 5]);
  expect(await readReturnable(agus)).toBeUndefined();

  await saved(returnJob(4, 3));
  expect(await readReturnable()).toEqual([1, 5]);
  // On the next day, only a collected job can come back.
  await saved(changeStatus(4, 4, "collected"));
  setTime(midnight);
  expect(await readReturnable()).toEqual([4]);
});

test("an open job cannot come back, and a closed job cannot be cancelled", async () => {
  expect((await returnJob(1, 1)).status).toBe(403);
  await saved(cancel(1, 1));
  expect((await cancel(1, 2)).status).toBe(403);
  await saved(correct(3, { status: "ready", repairMechanicId: agus }));
  await saved(changeStatus(3, 2, "collected"));
  expect((await cancel(3, 3)).status).toBe(403);
});

test("of a cancellation and another change at the same moment, only one happens", async () => {
  await takeNext(agus);
  const responses = await Promise.all([cancel(1, 2), changeStatus(1, 2, "ready", agus)]);

  expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(await fetchJob(1)).toMatchObject({ version: 3 });
  expect(await readChanges(1)).toHaveLength(3);
});

test("if another person returned the job first, the answer has the new data", async () => {
  await saved(cancel(1, 1));
  await saved(returnJob(1, 2));

  const response = await returnJob(1, 2);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "job_changed",
    job: { status: "waiting", version: 3 },
  });
});

test.each([
  { version: "2" },
  { version: null },
  { requestNumber: "1" },
  { mechanicId: "4" },
  { mechanicId: 0.5 },
])("a return with the data %j is refused", async (data) => {
  await saved(cancel(1, 1));
  expect((await returnJob(1, 2, data)).status).toBe(400);
  expect(await fetchJob(1)).toMatchObject({ status: "cancelled" });
});

test("a cancellation without a version or of an unknown job is refused", async () => {
  expect((await post("/api/jobs/1/cancellation", {})).status).toBe(400);
  expect((await cancel(99, 1)).status).toBe(404);
  expect((await returnJob(99, 1)).status).toBe(404);
  expect(await fetchJob(1)).toMatchObject({ status: "waiting", version: 1 });
});
