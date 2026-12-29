import { reset } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import worker from "../../src/worker/index.ts";
import { fetchAs, origin, prepareShop, readCookie, samplePin, signIn } from "./requests.ts";

const wrongPin = "135792";
const start = new Date("2026-12-28T02:00:00Z");
const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

function setTime(msAfterStart: number): void {
  vi.setSystemTime(start.getTime() + msAfterStart);
}

function fetchWith(cookie: string, address = "/api/jobs", init = {}): Promise<Response> {
  return exports.default.fetch(origin + address, {
    ...init,
    headers: { Origin: origin, Cookie: cookie },
  });
}

async function tryWrongPins(name: string, count: number, headers = {}): Promise<void> {
  for (let index = 0; index < count; index += 1) await signIn(name, wrongPin, headers);
}

/** All that a person can see of an answer. */
async function read(response: Response): Promise<object> {
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.json(),
  };
}

async function readDatabase(): Promise<string> {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB '_cf*'",
  ).all<{ name: string }>();
  const tables = await env.DB.batch(
    results.map(({ name }) => env.DB.prepare(`SELECT * FROM "${name}"`)),
  );
  return JSON.stringify(tables.map((table) => table.results));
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

test("a person signs in with their name and PIN, and the server knows them again", async () => {
  const response = await signIn("Rian");

  expect(response.status).toBe(200);
  const rian = { id: 5, name: "Rian", roles: ["mechanic", "front_desk"] };
  expect(await response.json()).toEqual(rian);
  const session = await fetchWith(readCookie(response), "/api/session");
  expect(session.status).toBe(200);
  expect(await session.json()).toEqual(rian);
});

test("scripts and other websites cannot use the cookie", async () => {
  expect((await signIn("Dewi")).headers.get("Set-Cookie")).toMatch(
    /^__Host-session=[0-9a-f]{64}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Strict; Secure$/,
  );
});

test("the local server without HTTPS uses a cookie that the browser accepts there", async () => {
  const local = "http://localhost:8787";
  const response = await exports.default.fetch(`${local}/api/sign-in`, {
    method: "POST",
    headers: { Origin: local },
    body: JSON.stringify({ name: "Dewi", pin: samplePin }),
  });

  expect(response.headers.get("Set-Cookie")).toMatch(
    /^session=[0-9a-f]{64}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Strict$/,
  );
});

test.each(["dewi", "DEWI", "  Dewi "])("the name %j is the same as Dewi", async (name) => {
  expect((await signIn(name)).status).toBe(200);
});

test.each([
  ["GET", "/api/jobs"],
  ["POST", "/api/jobs"],
  ["GET", "/api/jobs/1"],
  ["POST", "/api/jobs/1/changes"],
  ["POST", "/api/jobs/take-next"],
  ["GET", "/api/session"],
  ["POST", "/api/sign-out"],
  ["GET", "/api/staff"],
  ["POST", "/api/staff"],
  ["POST", "/api/staff/3/pin"],
  ["POST", "/api/staff/3/stop"],
  ["POST", "/api/staff/3/remove"],
  ["GET", "/api/unknown"],
  ["DELETE", "/api/jobs"],
])("the server refuses %s %s without a valid sign-in", async (method, address) => {
  const wrongToken = "a".repeat(64);
  for (const cookie of ["", "__Host-session=", `__Host-session=${wrongToken}`]) {
    const response = await fetchWith(cookie, address, { method });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "not_signed_in" });
  }
});

test("a sign-in ends 30 days after its start, also if the phone uses it each day", async () => {
  const cookie = readCookie(await signIn("Agus"));
  for (let day = 1; day < 30; day += 1) {
    setTime(day * dayMs);
    expect((await fetchWith(cookie)).status).toBe(200);
  }

  setTime(30 * dayMs - 1000);
  expect((await fetchWith(cookie)).status).toBe(200);
  setTime(30 * dayMs);
  expect((await fetchWith(cookie)).status).toBe(401);
});

test("five wrong PINs lock the name for 15 minutes, and signed-in phones continue to work", async () => {
  const cookie = readCookie(await signIn("Agus"));
  await tryWrongPins("Agus", 4);
  const fifth = await signIn("Agus", wrongPin);

  const locked = { error: "locked", lockEnd: "2026-12-28T02:15:00.000Z" };
  expect(fifth.status).toBe(429);
  expect(await fifth.json()).toEqual(locked);
  // The answer does not say that this PIN is right.
  setTime(15 * minuteMs - 1000);
  const right = await signIn("Agus");
  expect(right.status).toBe(429);
  expect(await right.json()).toEqual(locked);
  expect(right.headers.get("Set-Cookie")).toBeNull();
  expect((await fetchWith(cookie)).status).toBe(200);
  expect((await signIn("Joko")).status).toBe(200);

  setTime(15 * minuteMs);
  expect((await signIn("Agus")).status).toBe(200);
});

test("after a lock, a person has five new tries", async () => {
  await tryWrongPins("Agus", 5);
  setTime(15 * minuteMs);

  await tryWrongPins("Agus", 4);

  expect((await signIn("Agus")).status).toBe(200);
});

test("a right PIN starts the count of wrong PINs again", async () => {
  for (let round = 0; round < 3; round += 1) {
    await tryWrongPins("Agus", 4);
    expect((await signIn("Agus")).status).toBe(200);
  }
});

test("slow tries count too, and capital letters give no extra tries", async () => {
  for (const [index, name] of ["Agus", "agus", "AGUS", " aGus "].entries()) {
    setTime(index * 60 * minuteMs);
    expect((await signIn(name, wrongPin)).status).toBe(401);
  }

  expect((await signIn("Agus", wrongPin)).status).toBe(429);
});

test("one day after the first wrong PIN, the count starts again", async () => {
  await tryWrongPins("Agus", 4);
  setTime(dayMs);

  expect((await signIn("Agus", wrongPin)).status).toBe(401);
});

test("a sign-in with the old PIN does not start while the person gets a new PIN", async () => {
  // The new PIN comes after the check of the old one, and before the start of the sign-in.
  const db = env.DB;
  const batch = db.batch.bind(db);
  vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
    const results = await batch(statements);
    await db.exec("UPDATE staff SET pin_hash = 'new' WHERE name = 'Agus'");
    return results;
  });
  const request = new Request<unknown, IncomingRequestCfProperties>(`${origin}/api/sign-in`, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify({ name: "Agus", pin: samplePin }),
  });

  const response = await worker.fetch(request, { ...env, DB: db });

  expect(response.status).toBe(401);
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(await env.DB.prepare("SELECT count(*) AS count FROM session").first("count")).toBe(0);
});

test("a wrong PIN and an unknown name give the same answers until the lock and after it", async () => {
  for (let count = 0; count < 7; count += 1) {
    const wrong = await read(await signIn("Agus", wrongPin));
    const unknown = await read(await signIn("Bambang", wrongPin));
    expect(unknown).toEqual(wrong);
    expect(wrong).toMatchObject({ status: count < 4 ? 401 : 429 });
  }
});

test("many tries at the same moment do not give more than five tries", async () => {
  const responses = await Promise.all(
    Array.from({ length: 25 }, () => signIn("Agus", wrongPin)).concat(signIn("Agus")),
  );

  const statuses = responses.map(({ status }) => status);
  expect(statuses.filter((status) => status === 401)).toHaveLength(4);
  expect(statuses.filter((status) => status === 429)).toHaveLength(22);
});

test("30 wrong tries in 15 minutes from one internet address lock this address", async () => {
  const cookie = readCookie(await signIn("Agus"));
  for (let count = 0; count < 29; count += 1) {
    expect((await signIn(`name ${count.toString()}`, wrongPin)).status).toBe(401);
  }
  // Right sign-ins do not count, and do not start the count again.
  expect((await signIn("Dewi")).status).toBe(200);
  setTime(minuteMs);
  expect((await signIn("Rian", wrongPin)).status).toBe(429);

  const locked = await signIn("Dewi");
  expect(locked.status).toBe(429);
  // A new PIN does not help here, but a different network does.
  expect(await locked.json()).toEqual({
    error: "address_locked",
    lockEnd: "2026-12-28T02:16:00.000Z",
  });
  expect((await fetchWith(cookie)).status).toBe(200);
  expect((await signIn("Dewi", samplePin, { "CF-Connecting-IP": "192.0.2.2" })).status).toBe(200);

  setTime(16 * minuteMs);
  expect((await signIn("Dewi")).status).toBe(200);
});

test("with a locked name and a locked address, the answer says when both are open", async () => {
  await tryWrongPins("Agus", 5);
  setTime(minuteMs);
  for (let count = 0; count < 25; count += 1) await signIn(`name ${count.toString()}`, wrongPin);

  // A different network does not help for this name.
  expect(await (await signIn("Agus")).json()).toEqual({
    error: "locked",
    lockEnd: "2026-12-28T02:16:00.000Z",
  });
});

test("if the lock of the name ends after the lock of the address, the answer has its time", async () => {
  for (let count = 0; count < 29; count += 1) await signIn(`name ${count.toString()}`, wrongPin);
  await tryWrongPins("Agus", 4, { "CF-Connecting-IP": "192.0.2.2" });
  setTime(minuteMs);
  await signIn("Dewi", wrongPin);
  setTime(2 * minuteMs);
  await tryWrongPins("Agus", 1, { "CF-Connecting-IP": "192.0.2.2" });

  expect(await (await signIn("Agus")).json()).toEqual({
    error: "locked",
    lockEnd: "2026-12-28T02:17:00.000Z",
  });
});

test("the count of an internet address starts again after 15 minutes", async () => {
  for (let count = 0; count < 29; count += 1) await signIn(`name ${count.toString()}`, wrongPin);
  setTime(15 * minuteMs);

  expect((await signIn("Dewi", wrongPin)).status).toBe(401);
  expect((await signIn("Dewi")).status).toBe(200);
});

test("a try on a locked name does not count for the address, and the reverse", async () => {
  await tryWrongPins("Agus", 40);
  expect((await signIn("Dewi")).status).toBe(200);

  for (let count = 0; count < 30; count += 1) await signIn(`name ${count.toString()}`, wrongPin);
  await tryWrongPins("Dewi", 10);
  expect((await signIn("Dewi", samplePin, { "CF-Connecting-IP": "192.0.2.2" })).status).toBe(200);
});

test("all IPv6 addresses of one connection count as one address", async () => {
  for (let count = 0; count < 30; count += 1) {
    const address = `2001:db8:0:1:${count.toString(16)}::1`;
    await signIn(`name ${count.toString()}`, wrongPin, { "CF-Connecting-IP": address });
  }

  const same = { "CF-Connecting-IP": "2001:db8:0:1::99" };
  expect((await signIn("Dewi", samplePin, same)).status).toBe(429);
  const other = { "CF-Connecting-IP": "2001:db8:0:2::99" };
  expect((await signIn("Dewi", samplePin, other)).status).toBe(200);
});

test("the database has no PIN, no sign-in token, no typed name and no internet address", async () => {
  const cookie = readCookie(await signIn("Dewi"));
  await signIn("Dewi", wrongPin);
  // A person can type the PIN into the wrong field.
  await signIn("864213", wrongPin);

  const database = await readDatabase();

  expect(database).toContain("Dewi");
  const token = cookie.split("=")[1] ?? "";
  expect(token).toHaveLength(64);
  for (const secret of [samplePin, wrongPin, "864213", token, "192.0.2.1"]) {
    expect(database).not.toContain(secret);
  }
});

test("two people with the same PIN have different hashes", async () => {
  const hashes = await env.DB.prepare("SELECT DISTINCT pin_hash FROM staff").all();

  expect(hashes.results).toHaveLength(5);
});

test("the logs have no PIN, also after an error", async () => {
  const lines: unknown[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...line: unknown[]) => {
      lines.push(...line.map((part) => (part instanceof Error ? part.stack : part)));
    });
  }
  await signIn("Dewi", wrongPin);
  await signIn("Dewi");
  await env.DB.exec("DROP TABLE sign_in_failure");
  expect((await signIn("Dewi")).status).toBe(500);

  expect(lines).not.toHaveLength(0);
  expect(JSON.stringify(lines)).not.toContain(samplePin);
  expect(JSON.stringify(lines)).not.toContain(wrongPin);
});

test.each([
  "https://other.test",
  "http://queue.test",
  "https://queue.test:8443",
  "null",
  undefined,
])("the server refuses a change from the origin %j", async (otherOrigin) => {
  const cookie = readCookie(await signIn("Rian"));
  const before = await readDatabase();
  const headers = { Cookie: cookie, ...(otherOrigin === undefined ? {} : { Origin: otherOrigin }) };
  const requestNumber = crypto.randomUUID();
  const job = { plate: "D1234ABC", customerName: "Bu Tuti", problem: "Ganti oli" };

  for (const [address, body] of [
    ["/api/jobs", { requestNumber, ...job }],
    ["/api/jobs/take-next", { requestNumber }],
    ["/api/jobs/1/changes", { requestNumber, change: "ready", version: 1 }],
    ["/api/sign-in", { name: "Dewi", pin: samplePin }],
    ["/api/sign-out", {}],
    ["/api/setup", { code: "A", name: "Sari", pin: samplePin }],
  ] as const) {
    const response = await exports.default.fetch(origin + address, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    expect(response.status, address).toBe(403);
    expect(await response.json()).toEqual({ error: "wrong_origin" });
  }
  expect(await readDatabase()).toBe(before);
});

test.each([
  {},
  { name: "Dewi" },
  { name: "", pin: samplePin },
  { name: "a".repeat(101), pin: samplePin },
  { name: "Dewi", pin: 246810 },
  { name: "Dewi", pin: "24681" },
  { name: "Dewi", pin: "2468100" },
  { name: "Dewi", pin: "24681a" },
  { name: ["Dewi"], pin: samplePin },
])("a sign-in with the wrong data %j is refused", async (body) => {
  const response = await exports.default.fetch(`${origin}/api/sign-in`, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify(body),
  });

  expect(response.status).toBe(400);
});

test("a person without a PIN cannot sign in", async () => {
  await env.DB.exec("INSERT INTO staff (name, roles) VALUES ('Sari', '[\"owner\"]')");

  expect((await signIn("Sari")).status).toBe(401);
});

test("the sign-out ends the sign-in of this phone only", async () => {
  const first = readCookie(await signIn("Dewi"));
  const second = readCookie(await signIn("Dewi"));

  const response = await fetchWith(first, "/api/sign-out", { method: "POST" });

  expect(response.status).toBe(200);
  expect(response.headers.get("Set-Cookie")).toMatch(/^__Host-session=; Path=\/; Max-Age=0;/);
  expect((await fetchWith(first)).status).toBe(401);
  expect((await fetchWith(second)).status).toBe(200);
});

test("a new sign-in on the same phone ends the old one", async () => {
  const old = readCookie(await signIn("Dewi"));

  expect((await signIn("Agus", samplePin, { Cookie: old })).status).toBe(200);

  expect((await fetchWith(old)).status).toBe(401);
});

test("the server refuses a change from a page that shows a different person", async () => {
  const body = JSON.stringify({ requestNumber: crypto.randomUUID() });
  const init = { method: "POST", body };

  const other = await fetchAs(4, "/api/jobs/take-next", { ...init, headers: { "Staff-Id": "3" } });
  expect(other.status).toBe(401);
  const same = await fetchAs(4, "/api/jobs/take-next", { ...init, headers: { "Staff-Id": "4" } });
  expect(same.status).toBe(200);
});

test("old sign-ins and old wrong tries do not stay in the database", async () => {
  await signIn("Dewi");
  await signIn("Bambang", wrongPin);
  setTime(31 * dayMs);

  await signIn("Agus");

  expect(await env.DB.prepare("SELECT count(*) AS count FROM session").first("count")).toBe(1);
  expect((await env.DB.prepare("SELECT * FROM sign_in_failure").all()).results).toEqual([]);
});

test.each(["", "too short"])("without a good secret (%j) nobody can sign in", async (secret) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const request = new Request<unknown, IncomingRequestCfProperties>(`${origin}/api/sign-in`, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify({ name: "Dewi", pin: samplePin }),
  });

  const response = await worker.fetch(request, { ...env, PIN_SECRET: secret });

  expect(response.status).toBe(500);
});
