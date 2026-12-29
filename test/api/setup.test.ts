import { reset } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { hashSetupCode, makeSetupCode, saveSetupCode } from "../../src/worker/setup-code.ts";
import { fetchAs, origin, prepareShop, readCookie, samplePin, signIn } from "./requests.ts";

const newPin = "975310";
const start = new Date("2026-12-28T02:00:00Z");
const dayMs = 24 * 60 * 60_000;

/** The same statement as the command of the operator. */
async function addCode(): Promise<string> {
  const code = makeSetupCode();
  await env.DB.exec(saveSetupCode(await hashSetupCode(code), new Date()));
  return code;
}

function setUp(code: string, name = "Sari", pin = newPin): Promise<Response> {
  return exports.default.fetch(`${origin}/api/setup`, {
    method: "POST",
    headers: { Origin: origin },
    body: JSON.stringify({ code, name, pin }),
  });
}

async function sendAsOwner(address: string, data: object): Promise<Response> {
  const response = await fetchAs(1, address, { method: "POST", body: JSON.stringify(data) });
  expect(response.ok).toBe(true);
  return response;
}

function fetchSession(cookie: string): Promise<Response> {
  return exports.default.fetch(`${origin}/api/session`, { headers: { Cookie: cookie } });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  await prepareShop();
});

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

test("a setup code has 20 random characters without similar pairs", () => {
  const codes = Array.from({ length: 200 }, makeSetupCode);

  for (const code of codes) expect(code).toMatch(/^([A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$/);
  expect(new Set(codes).size).toBe(codes.length);
});

test("the first owner starts with a setup code in an empty shop", async () => {
  await env.DB.exec("DELETE FROM job_event");
  await env.DB.exec("DELETE FROM job");
  await env.DB.exec("DELETE FROM staff");
  const code = await addCode();

  const response = await setUp(code);

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ name: "Sari", roles: ["owner"] });
  expect((await fetchSession(readCookie(response))).status).toBe(200);
  expect((await signIn("Sari", newPin)).status).toBe(200);
});

test("a setup code works one time", async () => {
  const code = await addCode();
  expect((await setUp(code)).status).toBe(200);

  const second = await setUp(code, "Tono");

  expect(second.status).toBe(403);
  expect(await second.json()).toEqual({ error: "wrong_code" });
  expect((await signIn("Tono", newPin)).status).toBe(401);
});

test("of two uses of one setup code at the same moment, only one works", async () => {
  const code = await addCode();

  const responses = await Promise.all([setUp(code, "Sari"), setUp(code, "Tono")]);

  expect(responses.map(({ status }) => status).sort()).toEqual([200, 403]);
});

test("a setup code stops after 24 hours", async () => {
  const [first, second] = [await addCode(), await addCode()];

  vi.setSystemTime(start.getTime() + dayMs - 1000);
  expect((await setUp(first)).status).toBe(200);
  vi.setSystemTime(start.getTime() + dayMs);
  expect((await setUp(second, "Tono")).status).toBe(403);
});

test.each(["", "ABCD", "ABCD-EFGH-JKLM-NPQR-STUV"])("the code %j does not work", async (code) => {
  await addCode();

  expect((await setUp(code)).status).toBe(403);
});

test("small letters and missing signs in the code are not a problem", async () => {
  const code = await addCode();

  expect((await setUp(` ${code.toLowerCase().replaceAll("-", " ")} `)).status).toBe(200);
});

test("an owner who lost the PIN sets a new one, which ends all old sign-ins and the lock", async () => {
  const oldPhone = readCookie(await signIn("Wulan"));
  for (let count = 0; count < 5; count += 1) await signIn("Wulan", "135792");

  const response = await setUp(await addCode(), "wulan");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: 1, name: "Wulan", roles: ["owner"] });
  expect((await fetchSession(oldPhone)).status).toBe(401);
  expect((await fetchSession(readCookie(response))).status).toBe(200);
  expect((await signIn("Wulan")).status).toBe(401);
  expect((await signIn("Wulan", newPin)).status).toBe(200);
});

test("the name of a person who is not an owner is refused, and the code still works", async () => {
  const code = await addCode();

  const response = await setUp(code, "agus");

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "name_taken" });
  expect((await signIn("Agus")).status).toBe(200);
  expect((await setUp(code)).status).toBe(200);
});

test("a removed person does not keep a name from a new owner", async () => {
  await sendAsOwner("/api/staff/3/remove", {});

  const response = await setUp(await addCode(), "Agus");

  expect(response.status).toBe(200);
  const owner = await response.json<{ id: number }>();
  expect(owner).toMatchObject({ name: "Agus", roles: ["owner"] });
  expect(owner.id).not.toBe(3);
});

test("for an owner who was removed and added again, a code ends the sign-ins of the new person", async () => {
  // The first Tono is removed and has the lower number.
  for (const isRemoved of [true, false]) {
    const data = { name: "Tono", roles: ["owner"], pin: "482915" };
    const requestNumber = crypto.randomUUID();
    const { id } = await (
      await sendAsOwner("/api/staff", { ...data, requestNumber })
    ).json<{
      id: number;
    }>();
    if (isRemoved) await sendAsOwner(`/api/staff/${id.toString()}/remove`, {});
  }
  const oldPhone = readCookie(await signIn("Tono", "482915"));
  expect((await fetchSession(oldPhone)).status).toBe(200);

  expect((await setUp(await addCode(), "Tono")).status).toBe(200);

  expect((await fetchSession(oldPhone)).status).toBe(401);
  expect((await signIn("Tono", "482915")).status).toBe(401);
});

test("only a person with a working code learns that a name is in use", async () => {
  expect(await (await setUp("ABCD", "Agus")).json()).toEqual({ error: "wrong_code" });
});

test.each([
  ["", newPin],
  ["a".repeat(101), newPin],
  ["Sari", "12345"],
  ["Sari", "000000"],
  ["Sari", "123456"],
  ["Sari", "987654"],
])("the name %j with the PIN %j is refused, and the code still works", async (name, pin) => {
  const code = await addCode();

  expect((await setUp(code, name, pin)).status).toBe(400);
  expect((await setUp(code)).status).toBe(200);
});

test("the database has no setup code as readable text", async () => {
  const code = await addCode();

  const rows = JSON.stringify((await env.DB.prepare("SELECT * FROM setup_code").all()).results);
  expect(rows).not.toContain(code);
  expect(rows).not.toContain(code.replaceAll("-", ""));
});

test("a setup code does not sign out other people", async () => {
  expect((await fetchAs(2, "/api/session")).status).toBe(200);
  await setUp(await addCode(), "Wulan");

  expect((await fetchAs(2, "/api/session")).status).toBe(200);
  expect((await signIn("Dewi", samplePin)).status).toBe(200);
});
