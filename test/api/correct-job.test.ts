import { reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { numberInFront } from "../../src/shared/queue-rules.ts";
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
  readTimes,
  rian,
  saved,
  takeNext,
} from "./job-changes.ts";
import { fetchAs, prepareShop } from "./requests.ts";

// Section 5.1 of the specification, "Corrections by the front desk".

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T02:00:00Z") });
  await prepareShop();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

test("the front desk corrects the plate, and the history has the old and the new number", async () => {
  const job = await saved(correct(1, { plate: "b 1234-xyy" }));

  expect(job).toMatchObject({ id: 1, plate: "B1234XYY", status: "waiting", version: 2 });
  expect(job.history).toHaveLength(2);
  expect(job.history[1]).toEqual({
    time: "2026-12-29T02:00:00.000Z",
    staffName: "Dewi",
    change: "plate_corrected",
    mechanicName: null,
    oldPlate: "B1234XYZ",
    newPlate: "B1234XYY",
  });
  expect(await fetchJob(1)).toEqual(job);
});

test("the history says that a name changed, but it has no name", async () => {
  const log = vi.spyOn(console, "error");
  const job = await saved(correct(1, { customerName: "Pak Yanto Wibowo" }));

  expect(job).toMatchObject({ customerName: "Pak Yanto Wibowo" });
  expect(job.history.at(-1)).toMatchObject({ change: "name_corrected", staffName: "Dewi" });
  expect(JSON.stringify(job.history)).not.toContain("Yanto");
  const { results } = await env.DB.prepare("SELECT * FROM job_event").all();
  expect(JSON.stringify(results)).not.toContain("Yanto");
  expect(log).not.toHaveBeenCalled();
});

test("one correction can change all data, and each change has its row in the history", async () => {
  const job = await saved(
    correct(1, {
      plate: "D1234ABC",
      customerName: "Bu Tuti",
      problem: "Ganti oli",
      namedMechanicId: joko,
      status: "in_repair",
      repairMechanicId: agus,
    }),
  );

  expect(job).toMatchObject({
    plate: "D1234ABC",
    customerName: "Bu Tuti",
    problem: "Ganti oli",
    status: "in_repair",
    namedMechanic: { id: joko, name: "Joko" },
    repairMechanic: { id: agus, name: "Agus" },
    version: 2,
  });
  expect(job.history.map(({ change, mechanicName }) => [change, mechanicName])).toEqual([
    ["added", null],
    ["plate_corrected", null],
    ["name_corrected", null],
    ["corrected", null],
    ["named_mechanic_changed", "Joko"],
    ["repair_mechanic_changed", "Agus"],
    ["in_repair", null],
  ]);
});

const openStates = ["waiting", "in_repair", "waiting_for_parts", "ready"] as const;

test.each(openStates.flatMap((from) => openStates.map((to) => ({ from, to }))))(
  "the front desk can correct a job from $from to $to",
  async ({ from, to }) => {
    if (from !== "waiting") await saved(correct(1, { status: from, repairMechanicId: agus }));
    vi.setSystemTime(new Date("2026-12-29T03:00:00Z"));
    const repairMechanicId = to === "waiting" ? null : agus;
    // A correction must change something.
    const job = await saved(correct(1, { status: to, repairMechanicId, problem: "Ganti oli" }));

    expect(job).toMatchObject({
      status: to,
      repairMechanic: to === "waiting" ? null : { id: agus },
    });
    // A job that stays ready keeps its time.
    const hour = from === "ready" ? "02" : "03";
    expect(await readTimes(1)).toEqual({
      readyTime: to === "ready" ? `2026-12-29T${hour}:00:00.000Z` : null,
      closingTime: null,
    });
  },
);

test.each(["in_repair", "waiting_for_parts", "ready"] as const)(
  "a job that is %s needs a repair mechanic, and a waiting job has none",
  async (status) => {
    expect((await correct(1, { status })).status).toBe(400);
    expect((await correct(1, { repairMechanicId: agus })).status).toBe(400);
    expect(await fetchJob(1)).toMatchObject({ status: "waiting", version: 1 });
  },
);

test("a job that goes back to waiting has its old place and its named mechanic", async () => {
  await takeNext(joko);
  await takeNext(joko);
  expect(await fetchJob(2)).toMatchObject({ status: "in_repair", repairMechanic: { id: joko } });

  const job = await saved(correct(2, { status: "waiting", repairMechanicId: null }));

  expect(job).toMatchObject({ namedMechanic: { id: joko }, repairMechanic: null });
  const jobs = await fetchOpenJobs();
  // Job 1 is in repair. Jobs 3, 5 and 6 have job 2 in front again.
  expect(jobs.map((other) => numberInFront(other, jobs))).toEqual([null, 0, 1, 1, 2, 4]);
});

test("the front desk gives a repair to a different mechanic who has access", async () => {
  await takeNext(joko);

  const job = await saved(correct(1, { repairMechanicId: rian }));

  expect(job).toMatchObject({ status: "in_repair", repairMechanic: { id: rian }, version: 3 });
  expect(await readChanges(1)).toEqual(["added", "in_repair", "repair_mechanic_changed"]);
});

test.each([
  ["namedMechanicId", "namedMechanic", { status: "waiting", repairMechanicId: null }],
  ["repairMechanicId", "repairMechanic", { status: "in_repair" }],
])("a new %s must be a mechanic who can sign in", async (name, field, data) => {
  await endAccess(joko, "stop");
  await endAccess(agus, "remove");

  // Dewi is not a mechanic, and nobody has the number 99.
  for (const mechanicId of [joko, agus, frontDesk, 99]) {
    const response = await correct(1, { ...data, [name]: mechanicId });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "mechanic_unavailable", field });
  }
  expect(await fetchJob(1)).toMatchObject({ version: 1 });
});

test("a job that already has a stopped or removed mechanic can get other corrections", async () => {
  await takeNext(joko);
  await endAccess(joko, "stop");
  await saved(correct(1, { plate: "D1234ABC" }));
  await endAccess(joko, "remove");
  await saved(correct(1, { problem: "Ganti oli" }));
  await saved(correct(1, { status: "waiting_for_parts" }));
  await saved(correct(2, { problem: "Ganti oli" }));

  expect(await fetchJob(1)).toMatchObject({ repairMechanic: { id: joko } });
  expect(await fetchJob(2)).toMatchObject({ namedMechanic: { id: joko } });
});

test.each(["in_repair", "waiting_for_parts"] as const)(
  "a ready job that goes back to %s needs another mechanic if its mechanic was removed",
  async (status) => {
    await takeNext(joko);
    await saved(changeStatus(1, 2, "ready", joko));
    await endAccess(joko, "remove");

    const response = await correct(1, { status });
    expect(await response.json()).toEqual({
      error: "mechanic_unavailable",
      field: "repairMechanic",
    });
    expect(await fetchJob(1)).toMatchObject({ status: "ready", version: 3 });

    await saved(correct(1, { status, repairMechanicId: agus }));
  },
);

test("a job that goes back to waiting needs another name if its named mechanic was removed", async () => {
  await takeNext(joko);
  await takeNext(joko);
  await saved(correct(2, { repairMechanicId: agus }));
  await endAccess(joko, "remove");

  const waiting = { status: "waiting", repairMechanicId: null };
  const response = await correct(2, waiting);
  expect(await response.json()).toEqual({ error: "mechanic_unavailable", field: "namedMechanic" });

  expect(await saved(correct(2, { ...waiting, namedMechanicId: null }))).toMatchObject({
    status: "waiting",
    namedMechanic: null,
  });
});

test("a ready job that goes back to repair stays with a mechanic who is only stopped", async () => {
  await takeNext(joko);
  await saved(changeStatus(1, 2, "ready", joko));
  await endAccess(joko, "stop");

  await saved(correct(1, { status: "in_repair" }));

  const answer = await (await fetchAs(frontDesk, "/api/jobs")).json<{ jobIdsToMove: unknown }>();
  expect(answer.jobIdsToMove).toEqual([1, 2, 5]);
});

test("a correction without a difference changes nothing, so that the history shows only real changes", async () => {
  const job = await fetchJob(1);
  expect(await saved(correct(1, {}))).toEqual(job);
  expect(await saved(correct(1, { plate: "b 1234 xyz", customerName: " Pak Yanto " }))).toEqual(
    job,
  );
  expect(await fetchJob(1)).toEqual(job);
});

test.each([
  { plate: "" },
  { plate: "A" },
  { plate: "ABCDEFGHIJKLM" },
  { customerName: " " },
  { customerName: "a".repeat(101) },
  { problem: "" },
  { problem: "a".repeat(501) },
  { status: "collected" },
  { status: "cancelled" },
  { status: undefined, problem: "Ganti oli" },
  { namedMechanicId: "4" },
  { namedMechanicId: undefined, problem: "Ganti oli" },
  { repairMechanicId: undefined, problem: "Ganti oli" },
  { version: "1", problem: "Ganti oli" },
  { requestNumber: "1", problem: "Ganti oli" },
])("a correction with the data %j is refused", async (data) => {
  expect((await correct(1, data)).status).toBe(400);
  expect(await fetchJob(1)).toMatchObject({ version: 1 });
});

test("a closed job gets no correction", async () => {
  await saved(cancel(1, 1));
  await saved(correct(3, { status: "ready", repairMechanicId: agus }));
  await saved(changeStatus(3, 2, "collected"));

  for (const id of [1, 3]) {
    const data = { status: "waiting", repairMechanicId: null, problem: "Ganti oli" };
    expect((await correct(id, data)).status).toBe(403);
  }
});

test("if a mechanic took the job first, nothing is saved and the answer has the new data", async () => {
  await takeNext(rian);

  const response = await correct(1, {
    version: 1,
    status: "waiting",
    repairMechanicId: null,
    plate: "D1234ABC",
  });

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "job_changed",
    job: { plate: "B1234XYZ", status: "in_repair", version: 2 },
  });
});

test("the same correction many times makes one change, also after a later change", async () => {
  const data = {
    version: 1,
    requestNumber: crypto.randomUUID(),
    plate: "B1234XYZ",
    customerName: "Bu Tuti",
    problem: "Ganti oli",
    status: "in_repair",
    namedMechanicId: null,
    repairMechanicId: agus,
  };
  const answers = await Promise.all(
    Array.from({ length: 5 }, () => saved(post("/api/jobs/1/correction", data))),
  );
  for (const answer of answers) expect(answer).toEqual(answers[0]);
  expect(answers[0]?.history).toHaveLength(5);

  await saved(correct(1, { status: "waiting", repairMechanicId: null }));
  expect(await saved(post("/api/jobs/1/correction", data))).toEqual(answers[0]);
  expect(await fetchJob(1)).toMatchObject({ status: "waiting", repairMechanic: null, version: 3 });
});

test("the number of a request of a different job is refused", async () => {
  const requestNumber = crypto.randomUUID();
  await saved(correct(1, { problem: "Ganti oli", requestNumber }));

  expect((await correct(3, { problem: "Ganti oli", requestNumber })).status).toBe(400);
  expect(await fetchJob(3)).toMatchObject({ version: 1 });
});

test("a correction of an unknown job is refused", async () => {
  const { version, plate, customerName, problem } = await fetchJob(1);
  const data = { version, plate, customerName, problem, status: "waiting" };
  const mechanics = { namedMechanicId: null, repairMechanicId: null };
  expect((await post("/api/jobs/99/correction", { ...data, ...mechanics })).status).toBe(404);
  expect((await fetchAs(owner, "/api/jobs/1/correction")).status).toBe(405);
});
