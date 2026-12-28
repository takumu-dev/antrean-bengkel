import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import addSampleData from "../../sample-data/shop.sql?raw";

// These names, numbers and this PIN are in the sample data.
export const sampleNames = { 1: "Wulan", 2: "Dewi", 3: "Agus", 4: "Joko", 5: "Rian" } as const;
export type StaffId = keyof typeof sampleNames;
export const samplePin = "246810";

export const origin = "https://queue.test";

const cookies = new Map<StaffId, Promise<string>>();

export async function prepareShop(): Promise<void> {
  cookies.clear();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec(addSampleData);
}

/** The cookie of an answer, as the browser sends it back. */
export function readCookie(response: Response): string {
  return response.headers.get("Set-Cookie")?.split(";")[0] ?? "";
}

export function signIn(name: string, pin = samplePin, headers = {}): Promise<Response> {
  return exports.default.fetch(`${origin}/api/sign-in`, {
    method: "POST",
    headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.1", ...headers },
    body: JSON.stringify({ name, pin }),
  });
}

async function signInAs(staffId: StaffId): Promise<string> {
  const response = await signIn(sampleNames[staffId]);
  expect(response.status).toBe(200);
  return readCookie(response);
}

/** A request from the phone of this staff member. The phone signs in at its first request. */
export async function fetchAs(
  staffId: StaffId,
  address: string,
  init: { readonly method?: string; readonly body?: string; readonly headers?: object } = {},
): Promise<Response> {
  // Requests at the same moment use one sign-in.
  const cookie = cookies.get(staffId) ?? signInAs(staffId);
  cookies.set(staffId, cookie);
  return exports.default.fetch(origin + address, {
    ...init,
    headers: { Origin: origin, Cookie: await cookie, ...init.headers },
  });
}
