import {
  test as base,
  expect,
  request as requests,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

/** The people of the sample data. They all have the same PIN. */
export type Name = "Wulan" | "Dewi" | "Agus" | "Joko" | "Rian";
export const samplePin = "246810";

function readOrigin(): string {
  const { baseURL } = base.info().project.use;
  if (baseURL === undefined) throw new Error("The configuration has no address");
  return baseURL;
}

async function signInWith(phone: APIRequestContext, name: string): Promise<void> {
  const response = await phone.post("/api/sign-in", {
    headers: { Origin: readOrigin() },
    data: { name, pin: samplePin },
  });
  expect(response.ok()).toBe(true);
}

/** The next page of this browser is signed in, without the sign-in page. */
export function signIn(page: Page, name: Name): Promise<void> {
  return signInWith(page.context().request, name);
}

/** A phone that sends requests without a page. */
export async function newPhone(name: string, origin = readOrigin()): Promise<APIRequestContext> {
  const phone = await requests.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin },
  });
  await signInWith(phone, name);
  return phone;
}

/** `phoneOfDewi` can read each job, and it can make each change of the front desk. */
export const test = base.extend<{ readonly phoneOfDewi: APIRequestContext }>({
  phoneOfDewi: async ({ baseURL }, use) => {
    const phone = await newPhone("Dewi", baseURL);
    await use(phone);
    await phone.dispose();
  },
});
