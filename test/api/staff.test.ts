import { reset } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { StatusChange } from "../../src/shared/job.ts";
import type { StaffRecord } from "../../src/shared/staff-record.ts";
import worker from "../../src/worker/index.ts";
import {
  fetchAs,
  origin,
  prepareShop,
  readCookie,
  samplePin,
  signIn,
  type StaffId,
} from "./requests.ts";

const [wulan, dewi, agus, joko] = [1, 2, 3, 4] as const;
const newPin = "482915";
const wrongPin = "135792";
const start = new Date("2026-12-28T02:00:00Z");
const minuteMs = 60_000;

function post(sender: StaffId, address: string, data: object = {}): Promise<Response> {
  return fetchAs(sender, address, { method: "POST", body: JSON.stringify(data) });
}

function add(data: object = {}, sender: StaffId = wulan): Promise<Response> {
  const sari = { name: "Sari", roles: ["mechanic"], pin: newPin };
  return post(sender, "/api/staff", { ...sari, requestNumber: crypto.randomUUID(), ...data });
}

function setPin(staffId: number, pin = newPin, sender: StaffId = wulan): Promise<Response> {
  return post(sender, `/api/staff/${staffId.toString()}/pin`, { pin });
}

function stop(staffId: number, sender: StaffId = wulan): Promise<Response> {
  return post(sender, `/api/staff/${staffId.toString()}/stop`);
}

function remove(staffId: number, sender: StaffId = wulan): Promise<Response> {
  return post(sender, `/api/staff/${staffId.toString()}/remove`);
}

async function listStaff(sender: StaffId = wulan): Promise<readonly StaffRecord[]> {
  const response = await fetchAs(sender, "/api/staff");
  expect(response.status).toBe(200);
  return (await response.json<{ staff: readonly StaffRecord[] }>()).staff;
}

async function findRecord(staffId: number): Promise<StaffRecord | undefined> {
  return (await listStaff()).find(({ id }) => id === staffId);
}

/** The numbers of the jobs that the notice on the queue screen shows. */
async function noticeOf(sender: StaffId): Promise<unknown> {
  const response = await fetchAs(sender, "/api/jobs");
  return (await response.json<{ jobIdsToMove?: unknown }>()).jobIdsToMove;
}

function idsOf(items: readonly { readonly id: number }[] | undefined): readonly number[] {
  return (items ?? []).map(({ id }) => id);
}

function fetchWith(cookie: string, address = "/api/jobs", init = {}): Promise<Response> {
  return exports.default.fetch(origin + address, {
    ...init,
    headers: { Origin: origin, Cookie: cookie },
  });
}

async function signInOnPhone(name: string, pin = samplePin): Promise<string> {
  const response = await signIn(name, pin);
  expect(response.status).toBe(200);
  return readCookie(response);
}

async function takeNext(sender: StaffId, acceptsOneMore = false): Promise<number> {
  const requestNumber = crypto.randomUUID();
  const response = await post(sender, "/api/jobs/take-next", { requestNumber, acceptsOneMore });
  expect(response.status).toBe(200);
  return (await response.json<{ id: number }>()).id;
}

async function change(
  sender: StaffId,
  jobId: number,
  newChange: StatusChange,
  version: number,
): Promise<void> {
  const data = { requestNumber: crypto.randomUUID(), change: newChange, version };
  const response = await post(sender, `/api/jobs/${jobId.toString()}/changes`, data);
  expect(response.status).toBe(200);
}

async function addOwner(name = "Tono"): Promise<{ readonly id: number; readonly phone: string }> {
  const response = await add({ name, roles: ["owner"] });
  const { id } = await response.json<StaffRecord>();
  return { id, phone: await signInOnPhone(name, newPin) };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  await prepareShop();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

test("the owner sees all staff with their roles, and no PIN or hash", async () => {
  const response = await fetchAs(wulan, "/api/staff");

  const others = { accessStopped: false, isRemoved: false, jobsToMove: [] };
  expect(await response.json()).toEqual({
    staff: [
      { id: 1, name: "Wulan", roles: ["owner"], ...others },
      { id: 2, name: "Dewi", roles: ["front_desk"], ...others },
      { id: 3, name: "Agus", roles: ["mechanic"], ...others },
      { id: 4, name: "Joko", roles: ["mechanic"], ...others },
      { id: 5, name: "Rian", roles: ["mechanic", "front_desk"], ...others },
    ],
  });
});

test("the owner adds a person, who can sign in with the name and the PIN", async () => {
  const response = await add({ name: "  Sari   Dewi ", roles: ["mechanic", "front_desk"] });

  expect(response.status).toBe(201);
  const sari = { id: 6, name: "Sari Dewi", roles: ["front_desk", "mechanic"] };
  expect(await response.json()).toEqual({
    ...sari,
    accessStopped: false,
    isRemoved: false,
    jobsToMove: [],
  });
  expect(await (await signIn("sari dewi", newPin)).json()).toEqual(sari);
  expect(idsOf(await listStaff())).toEqual([1, 2, 3, 4, 5, 6]);
});

test("a new person can sign in also if the name was locked before", async () => {
  for (let count = 0; count < 5; count += 1) await signIn("Sari", wrongPin);
  expect((await signIn("Sari", newPin)).status).toBe(429);

  await add();

  expect((await signIn("Sari", newPin)).status).toBe(200);
});

test.each(["Agus", "agus", "  AGUS "])("a second active person cannot be %j", async (name) => {
  const response = await add({ name });

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "name_taken" });
  expect(await listStaff()).toHaveLength(5);
  expect((await signIn("Agus")).status).toBe(200);
});

test("of two people with one new name at the same moment, only one is added", async () => {
  const responses = await Promise.all([add(), add({ roles: ["owner"] })]);

  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(await listStaff()).toHaveLength(6);
});

test("the same request again adds no second person and gives the same answer", async () => {
  const requestNumber = crypto.randomUUID();
  const first = await add({ requestNumber });
  const second = await add({ requestNumber });

  expect(second.status).toBe(201);
  expect(await second.json()).toEqual(await first.json());
  expect(await listStaff()).toHaveLength(6);
});

test.each([{ roles: ["mechanic"] }, { name: "Seno" }, { pin: "739204" }])(
  "after a lost answer, a changed form with %j gives the person of the earlier try",
  async (data) => {
    const earlier = crypto.randomUUID();
    const { id } = await (
      await add({ roles: ["owner"], requestNumber: earlier })
    ).json<{
      id: number;
    }>();

    const response = await add({ ...data, earlierRequestNumbers: [crypto.randomUUID(), earlier] });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: "earlier_try_saved",
      person: { id, name: "Sari", roles: ["owner"] },
    });
    expect(await listStaff()).toHaveLength(6);
    expect((await signIn("Sari", newPin)).status).toBe(200);
  },
);

test("an earlier try that is not saved, or whose person is removed, has no effect", async () => {
  const earlier = crypto.randomUUID();
  const { id } = await (await add({ requestNumber: earlier })).json<{ id: number }>();
  await remove(id);

  const response = await add({ earlierRequestNumbers: [crypto.randomUUID(), earlier] });

  expect(response.status).toBe(201);
  expect((await listStaff()).filter(({ name }) => name === "Sari")).toHaveLength(1);
});

test("a refused new person does not open the lock of the person with that name", async () => {
  for (let count = 0; count < 5; count += 1) await signIn("Agus", wrongPin);

  expect((await add({ name: "Agus" })).status).toBe(409);

  expect((await signIn("Agus")).status).toBe(429);
});

test.each([
  { name: "" },
  { name: "a".repeat(101) },
  { name: 5 },
  { roles: [] },
  { roles: ["admin"] },
  { roles: ["mechanic", "admin"] },
  { roles: "owner" },
  { roles: null },
  { pin: "" },
  { pin: "12345" },
  { pin: "4829156" },
  { pin: "48291a" },
  { pin: "000000" },
  { pin: "123456" },
  { pin: "654321" },
  { requestNumber: "" },
  { earlierRequestNumbers: ["1"] },
])("the server refuses a new person with %j", async (data) => {
  const response = await add(data);

  expect(response.status).toBe(400);
  expect(await listStaff()).toHaveLength(5);
});

test("after a stop, the next request of each phone fails, and the old PIN does not work", async () => {
  const phones = [await signInOnPhone("Agus"), await signInOnPhone("Agus")];

  const response = await stop(agus);

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: agus, accessStopped: true, isRemoved: false });
  for (const phone of phones) {
    const refused = await fetchWith(phone);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: "not_signed_in" });
  }
  const oldPin = await signIn("Agus");
  expect(oldPin.status).toBe(401);
  // The answer does not say that the access is stopped.
  expect(await oldPin.json()).toEqual({ error: "wrong_name_or_pin" });
  expect((await fetchWith(await signInOnPhone("Joko"))).status).toBe(200);
});

test("a stopped mechanic cannot send a change from an open page", async () => {
  const phone = await signInOnPhone("Agus");
  await stop(agus);

  const body = JSON.stringify({ requestNumber: crypto.randomUUID() });
  const response = await fetchWith(phone, "/api/jobs/take-next", { method: "POST", body });

  expect(response.status).toBe(401);
  expect(await (await fetchAs(wulan, "/api/jobs/1")).json()).toMatchObject({ status: "waiting" });
});

test("a stopped person stays in the list and gets access again with a new PIN", async () => {
  await stop(agus);
  expect(await findRecord(agus)).toMatchObject({ accessStopped: true });
  expect((await add({ name: "Agus" })).status).toBe(409);

  const response = await setPin(agus);

  expect(await response.json()).toMatchObject({ id: agus, accessStopped: false });
  expect((await signIn("Agus")).status).toBe(401);
  expect((await signIn("Agus", newPin)).status).toBe(200);
});

test("a new PIN ends all sign-ins of that person, and of nobody else", async () => {
  const phones = [await signInOnPhone("Agus"), await signInOnPhone("Agus")];
  const other = await signInOnPhone("Joko");

  expect((await setPin(agus)).status).toBe(200);

  for (const phone of phones) expect((await fetchWith(phone)).status).toBe(401);
  expect((await fetchWith(other)).status).toBe(200);
  expect((await signIn("Agus")).status).toBe(401);
  expect((await signIn("Agus", newPin)).status).toBe(200);
});

test.each(["12345", "000000", "123456", "987654", ""])(
  "the server refuses the new PIN %j, and the old one still works",
  async (pin) => {
    expect((await setPin(agus, pin)).status).toBe(400);
    expect((await signIn("Agus")).status).toBe(200);
  },
);

test("a new PIN opens the lock of the name immediately, and the count starts again", async () => {
  for (let count = 0; count < 5; count += 1) await signIn("Agus", wrongPin);
  expect((await signIn("Agus")).status).toBe(429);

  await setPin(agus);

  for (let count = 0; count < 4; count += 1) {
    expect((await signIn("Agus", wrongPin)).status).toBe(401);
  }
  expect((await signIn("Agus", newPin)).status).toBe(200);
});

test("a new PIN starts the count of wrong PINs again also before the lock", async () => {
  for (let count = 0; count < 4; count += 1) await signIn("Agus", wrongPin);
  await setPin(agus);

  for (let count = 0; count < 4; count += 1) {
    expect((await signIn("Agus", wrongPin)).status).toBe(401);
  }
  expect((await signIn("Agus", newPin)).status).toBe(200);
});

test("a new PIN does not open the lock of another name or of an internet address", async () => {
  await listStaff();
  for (let count = 0; count < 5; count += 1) await signIn("Joko", wrongPin);
  for (let count = 0; count < 25; count += 1) await signIn(`name ${count.toString()}`, wrongPin);

  await setPin(agus);

  const here = await signIn("Agus", newPin);
  expect(here.status).toBe(429);
  expect(await here.json()).toEqual({
    error: "address_locked",
    lockEnd: "2026-12-28T02:15:00.000Z",
  });
  const otherAddress = { "CF-Connecting-IP": "192.0.2.2" };
  expect((await signIn("Agus", newPin, otherAddress)).status).toBe(200);
  expect(await (await signIn("Joko", samplePin, otherAddress)).json()).toMatchObject({
    error: "locked",
  });
});

test("the last owner cannot be stopped or removed", async () => {
  for (const response of [await stop(wulan), await remove(wulan)]) {
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "last_owner" });
  }
  expect((await fetchAs(wulan, "/api/staff")).status).toBe(200);
  expect((await signIn("Wulan")).status).toBe(200);
});

test("an owner without access does not count, so the other owner is the last one", async () => {
  const { id } = await addOwner();
  expect((await stop(id)).status).toBe(200);
  expect((await stop(wulan)).status).toBe(409);
  expect((await remove(wulan)).status).toBe(409);

  await setPin(id);
  expect((await stop(wulan)).status).toBe(200);
});

test("when two owners stop each other at the same moment, one of them keeps the access", async () => {
  const { id, phone } = await addOwner();

  const responses = await Promise.all([
    stop(id),
    fetchWith(phone, "/api/staff/1/stop", { method: "POST", body: "{}" }),
  ]);

  expect(responses.filter(({ status }) => status === 200)).toHaveLength(1);
  const { results } = await env.DB.prepare(
    `SELECT id FROM staff WHERE pin_hash IS NOT NULL AND roles LIKE '%owner%'`,
  ).all();
  expect(results).toHaveLength(1);
});

test("the last owner sets a new PIN, which ends all other sign-ins but not this one", async () => {
  const otherPhone = await signInOnPhone("Wulan");

  expect((await setPin(wulan)).status).toBe(200);

  expect((await fetchWith(otherPhone)).status).toBe(401);
  expect((await fetchAs(wulan, "/api/staff")).status).toBe(200);
  expect((await signIn("Wulan")).status).toBe(401);
  expect((await signIn("Wulan", newPin)).status).toBe(200);
});

test.each([
  ["/api/staff", { name: "Sari", roles: ["owner"], requestNumber: crypto.randomUUID() }],
  ["/api/staff/3/pin", {}],
  ["/api/staff/6/pin", {}],
  ["/api/staff/3/stop", {}],
  ["/api/staff/3/remove", {}],
])("an owner who loses the access during the request %s changes nothing", async (address, data) => {
  const { id, phone } = await addOwner();
  expect(id).toBe(6);
  const staff = await listStaff();
  // The stop comes after the check of the sign-in, and before the change.
  const db = env.DB;
  const batch = db.batch.bind(db);
  vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
    expect((await stop(id)).status).toBe(200);
    return batch(statements);
  });
  const request = new Request<unknown, IncomingRequestCfProperties>(origin + address, {
    method: "POST",
    headers: { Origin: origin, Cookie: phone },
    body: JSON.stringify({ pin: "592604", ...data }),
  });

  const response = await worker.fetch(request, { ...env, DB: db });

  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ error: "not_signed_in" });
  expect(await listStaff()).toEqual([...staff.slice(0, 5), { ...staff[5], accessStopped: true }]);
  expect((await signIn("Agus")).status).toBe(200);
});

test("a removed person without jobs leaves the list, and loses the access immediately", async () => {
  const phone = await signInOnPhone("Dewi");

  const response = await remove(dewi);

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ isRemoved: true, jobsToMove: [] });
  expect((await fetchWith(phone)).status).toBe(401);
  expect((await signIn("Dewi")).status).toBe(401);
  expect(idsOf(await listStaff())).toEqual([1, 3, 4, 5]);
});

test("a removed person cannot get a new PIN, and a second removal changes nothing", async () => {
  await remove(dewi);
  const readTime = () => env.DB.prepare("SELECT removed_time FROM staff WHERE id = 2").first();
  const time = await readTime();
  vi.setSystemTime(start.getTime() + minuteMs);

  const response = await setPin(dewi);
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "unknown_person" });
  expect((await signIn("Dewi", newPin)).status).toBe(401);
  expect((await remove(dewi)).status).toBe(200);
  expect(await readTime()).toEqual(time);
});

test("the owner can add a removed person again, and the old jobs keep the old person", async () => {
  await takeNext(agus);
  await change(agus, 1, "ready", 2);
  await remove(agus);

  const response = await add({ name: "Agus" });

  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ id: 6, name: "Agus" });
  expect(await (await signIn("Agus", newPin)).json()).toMatchObject({ id: 6 });
  expect((await signIn("Agus")).status).toBe(401);
  const job = await (await fetchAs(wulan, "/api/jobs/1")).json();
  expect(job).toMatchObject({
    repairMechanic: { id: agus, name: "Agus" },
    history: [{ staffName: "Dewi" }, { staffName: "Agus" }, { staffName: "Agus" }],
  });
});

test("an unknown person gives 404", async () => {
  for (const response of [await setPin(99), await stop(99), await remove(99)]) {
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "unknown_person" });
  }
});

test("a stop shows the jobs that still need this mechanic, in queue order", async () => {
  await takeNext(joko);
  await takeNext(joko, true);
  await change(joko, 1, "waiting_for_parts", 2);

  const response = await stop(joko);

  // Job 5 waits with his name.
  const jobs = [
    { id: 1, status: "waiting_for_parts" },
    { id: 2, status: "in_repair" },
    { id: 5, status: "waiting" },
  ];
  expect(await response.json()).toMatchObject({ jobsToMove: jobs });
  expect(await findRecord(joko)).toMatchObject({ jobsToMove: jobs });
});

test("a removal is complete when no job needs the removed mechanic any more", async () => {
  await takeNext(joko);
  await takeNext(joko, true);
  await takeNext(joko, true);
  await takeNext(joko, true);
  await change(joko, 1, "ready", 2);
  await remove(joko);
  // Ready jobs keep their mechanic.
  expect(await findRecord(joko)).toMatchObject({
    isRemoved: true,
    jobsToMove: [{ id: 2 }, { id: 3 }, { id: 5 }],
  });

  await change(dewi, 2, "ready", 2);
  await change(dewi, 5, "ready", 2);
  await env.DB.exec("UPDATE job SET repair_mechanic_id = 3 WHERE id = 3");

  expect(await findRecord(joko)).toBeUndefined();
});

test.each([
  ["another mechanic", "named_mechanic_id = 3"],
  ["no named mechanic", "named_mechanic_id = NULL"],
  ["a cancellation", "status = 'cancelled'"],
])("a waiting job does not need a removed mechanic after %s", async (_name, newValue) => {
  await remove(joko);
  expect(idsOf((await findRecord(joko))?.jobsToMove)).toEqual([2, 5]);

  await env.DB.exec(`UPDATE job SET ${newValue} WHERE id = 2`);
  expect(idsOf((await findRecord(joko))?.jobsToMove)).toEqual([5]);
  await env.DB.exec(`UPDATE job SET ${newValue} WHERE id = 5`);
  expect(await findRecord(joko)).toBeUndefined();
});

test("the owner and the front desk get the notice about these jobs, and a mechanic does not", async () => {
  expect(await noticeOf(dewi)).toEqual([]);
  await stop(joko);
  await remove(agus);

  expect(await noticeOf(wulan)).toEqual([2, 4, 5]);
  expect(await noticeOf(dewi)).toEqual([2, 4, 5]);
  expect(await noticeOf(5)).toEqual([2, 4, 5]);
  await add();
  const mechanic = await fetchWith(await signInOnPhone("Sari", newPin));
  expect(Object.keys(await mechanic.json<object>())).toEqual(["jobs"]);

  await setPin(joko);
  expect(await noticeOf(dewi)).toEqual([4]);
});

test("a person who takes the job of a stopped mechanic over does not need the stopped one", async () => {
  // Joko is the named mechanic of job 2, but Agus repairs it.
  await env.DB.exec("UPDATE job SET status = 'in_repair', repair_mechanic_id = 3 WHERE id = 2");
  await stop(joko);

  expect(idsOf((await findRecord(joko))?.jobsToMove)).toEqual([5]);
});

test("the start of the local server gives a stopped or removed sample person no access", async () => {
  await stop(agus);
  await remove(dewi);

  const { default: sampleData } = await import("../../sample-data/shop.sql?raw");
  await env.DB.exec(sampleData);

  expect((await signIn("Agus")).status).toBe(401);
  expect((await signIn("Dewi")).status).toBe(401);
});

test("the database and the logs have no new PIN", async () => {
  const lines: unknown[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...line: unknown[]) => {
      lines.push(...line.map((part) => (part instanceof Error ? part.stack : part)));
    });
  }
  await add();
  await setPin(agus, "592604");
  const { results } = await env.DB.prepare("SELECT * FROM staff").all();
  expect(results).toHaveLength(6);
  expect(new Set(results.map((row) => row["pin_salt"])).size).toBe(6);
  await env.DB.exec("ALTER TABLE staff RENAME COLUMN pin_salt TO other");
  expect((await add({ name: "Tono" })).status).toBe(500);
  expect((await setPin(agus, "592604")).status).toBe(500);

  for (const pin of [newPin, "592604"]) {
    expect(JSON.stringify(results)).not.toContain(pin);
    expect(lines.join("\n")).not.toContain(pin);
  }
});
