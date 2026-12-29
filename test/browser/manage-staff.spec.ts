import { expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { isQueueJob, isStaffRecord, readJob } from "../../src/pages/api.ts";
import type { QueueJob } from "../../src/shared/job.ts";
import { formatPlate } from "../../src/shared/plate.ts";
import type { StaffRecord } from "../../src/shared/staff-record.ts";
import type { StaffRole } from "../../src/shared/staff.ts";
import { findProblems } from "./find-problems.ts";
import { newPhone, samplePin, signIn, test as base } from "./phone.ts";
import { stopTime, tap } from "./tap.ts";

const newPin = "482915";
const listTitle = "Motor yang masih perlu mekanik lain";
const notComplete = "Penghapusan selesai setelah semua motor dipindahkan.";

/** `phoneOfWulan` can make each change of the staff. */
const test = base.extend<{ readonly phoneOfWulan: APIRequestContext }>({
  phoneOfWulan: async ({ baseURL }, use) => {
    const phone = await newPhone("Wulan", baseURL);
    await use(phone);
    await phone.dispose();
  },
});

// All tests use one database. Each test has its own people, so that the sample people keep their
// access for the other tests.
function newName(): string {
  return `Orang ${crypto.randomUUID().slice(0, 8)}`;
}

async function addPerson(
  phone: APIRequestContext,
  roles: readonly StaffRole[] = ["mechanic"],
): Promise<StaffRecord> {
  const response = await phone.post("/api/staff", {
    data: { name: newName(), roles, pin: samplePin, requestNumber: crypto.randomUUID() },
  });
  expect(response.status()).toBe(201);
  const person: unknown = await response.json();
  if (!isStaffRecord(person)) throw new Error("The answer is not a staff member");
  return person;
}

/** Takes the oldest waiting job. */
async function takeJob(phone: APIRequestContext): Promise<QueueJob> {
  const response = await phone.post("/api/jobs/take-next", {
    data: { requestNumber: crypto.randomUUID(), acceptsOneMore: true },
  });
  expect(response.status()).toBe(200);
  const job: unknown = await response.json();
  if (!isQueueJob(job)) throw new Error("The answer is not a motorcycle");
  return job;
}

async function addJob(phone: APIRequestContext, plate: string): Promise<void> {
  const response = await phone.post("/api/jobs", {
    data: {
      plate,
      customerName: "Bu Tuti",
      problem: "Ganti oli",
      requestNumber: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
}

async function makeReady(phone: APIRequestContext, jobId: number): Promise<void> {
  const address = `/api/jobs/${jobId.toString()}`;
  const version = readJob(await (await phone.get(address)).json())?.version;
  const response = await phone.post(`${address}/changes`, {
    data: { requestNumber: crypto.randomUUID(), change: "ready", version },
  });
  expect(response.status()).toBe(200);
}

/** A second phone with the app, on which this person is signed in. */
async function openPhone(browser: Browser, name: string, baseURL?: string): Promise<Page> {
  const page = await browser.newPage({ ...(baseURL !== undefined && { baseURL }) });
  await page.goto("/");
  await fillSignIn(page, name, samplePin);
  return page;
}

async function fillSignIn(page: Page, name: string, pin: string): Promise<void> {
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("PIN").fill(pin);
  await page.getByRole("button", { name: "Masuk" }).click();
}

function title(page: Page, name: string) {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function person(page: Page, name: string) {
  return page.getByRole("main").getByRole("link", { name });
}

function plateLink(page: Page, plate: string) {
  return page.getByRole("link", { name: plate });
}

async function openPerson(page: Page, { id, name }: StaffRecord): Promise<void> {
  await page.goto(`/#/staff/${id.toString()}`);
  await expect(title(page, name)).toBeVisible();
}

async function confirm(page: Page, action: string, yes: string): Promise<void> {
  await button(page, action).click();
  await page.getByRole("dialog").getByRole("button", { name: yes }).click();
}

test.beforeEach(async ({ page }) => {
  await signIn(page, "Wulan");
});

test("the owner adds a person, who can then sign in on a different phone", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Karyawan" }).click();
  await expect(title(page, "Karyawan")).toBeVisible();
  await expect(person(page, "Rian")).toContainText("Mekanik, Meja depan");
  await page.getByRole("link", { name: "Tambah karyawan" }).click();

  await page.getByLabel("Nama").fill("AGUS");
  await page.getByLabel("PIN").fill("123456");
  await button(page, "Tambah karyawan").click();
  await expect(page.getByText("Nama ini sudah dipakai")).toBeVisible();
  await expect(page.getByText("Pilih satu peran atau lebih")).toBeVisible();
  await expect(page.getByText("PIN ini terlalu mudah ditebak")).toBeVisible();

  const name = newName();
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("Meja depan").check();
  await page.getByLabel("PIN").fill(samplePin);
  await button(page, "Tambah karyawan").click();

  await expect(title(page, "Karyawan")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(`${name} sudah tersimpan.`);
  await expect(person(page, name)).toContainText("Meja depan");
  // "Back" does not open the form again.
  await page.goBack();
  await expect(page.getByLabel("PIN")).toBeHidden();

  const other = await openPhone(browser, name, baseURL);
  await expect(other.getByText(`${name} · Meja depan`)).toBeVisible();
  await other.close();
});

test("without a connection a new person is not saved, and the next tap adds one person", async ({
  page,
}) => {
  await page.goto("/#/staff/add");
  const name = newName();
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("Mekanik").check();
  await page.getByLabel("PIN").fill(newPin);
  await page.route("/api/staff", (route) => route.abort());
  await button(page, "Tambah karyawan").click();
  await expect(page.getByRole("alert")).toContainText("Belum tersimpan.");
  await expect(page.getByLabel("Nama")).toHaveValue(name);

  // The server saves the person, but the answer does not come.
  await page.unroute("/api/staff");
  await page.route(
    "/api/staff",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await button(page, "Tambah karyawan").click();
  await expect(button(page, "Tambah karyawan")).toBeEnabled();
  await expect(page.getByRole("alert")).toContainText("Belum tersimpan.");
  await button(page, "Tambah karyawan").click();

  await expect(title(page, "Karyawan")).toBeVisible();
  await expect(person(page, name)).toHaveCount(1);
});

test("after a lost answer, a changed form shows the person of the first try", async ({
  page,
  phoneOfWulan,
}) => {
  await page.goto("/#/staff/add");
  const name = newName();
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("Pemilik").check();
  await page.getByLabel("PIN").fill(newPin);
  await page.route(
    "/api/staff",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await button(page, "Tambah karyawan").click();
  await expect(page.getByRole("alert")).toContainText("Belum tersimpan.");

  await page.getByLabel("Pemilik").uncheck();
  await page.getByLabel("Mekanik").check();
  await button(page, "Tambah karyawan").click();
  await expect(page.getByRole("alert")).toContainText(
    "Karyawan ini sudah tersimpan dengan data yang Anda kirim pertama kali. Periksa lagi datanya.",
  );
  expect(await page.evaluate(findProblems)).toEqual([]);

  await page.getByRole("link", { name }).click();
  await expect(title(page, name)).toBeVisible();
  await expect(page.getByText("Pemilik", { exact: true })).toBeVisible();

  // The last owner of the other tests is Wulan.
  await confirm(page, "Hapus karyawan", "Ya, hapus");
  await expect(title(page, "Karyawan")).toBeVisible();
  const response = await phoneOfWulan.get("/api/staff");
  expect(await response.text()).not.toContain(name);
});

test("a stop asks first, and the list on the phone of that person goes away in 12 seconds", async ({
  page,
  browser,
  baseURL,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await openPhone(browser, mechanic.name, baseURL);
  await phone.getByRole("link", { name: "Antrean" }).click();
  await expect(title(phone, "Antrean")).toBeVisible();

  await openPerson(page, mechanic);
  await button(page, "Hentikan akses").click();
  const question = page.getByRole("dialog");
  await expect(question).toContainText(`Hentikan akses ${mechanic.name}?`);
  await question.getByRole("button", { name: "Batal" }).click();
  await expect(page.getByText("Akses dihentikan")).toBeHidden();
  await expect(phone.getByText(mechanic.name)).toBeVisible();

  await confirm(page, "Hentikan akses", "Ya, hentikan");
  await expect(page.getByText("Akses dihentikan")).toBeVisible();
  await expect(button(page, "Hentikan akses")).toBeHidden();

  await expect(title(phone, "Masuk")).toBeVisible({ timeout: 12_000 });
  await expect(title(phone, "Antrean")).toBeHidden();
  await fillSignIn(phone, mechanic.name, samplePin);
  await expect(phone.getByRole("alert")).toHaveText("Nama atau PIN salah.");
  await phone.close();

  // The person stays in the list, and a new PIN gives the access back.
  await page.getByRole("link", { name: "Karyawan" }).click();
  await expect(person(page, mechanic.name)).toContainText("Akses dihentikan");
});

test("a new PIN opens the lock, and the person signs in with it immediately", async ({
  page,
  browser,
  baseURL,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await browser.newPage({ ...(baseURL !== undefined && { baseURL }) });
  await phone.goto("/");
  for (let count = 0; count < 5; count += 1) {
    await phone.request.post("/api/sign-in", {
      headers: { Origin: baseURL ?? "" },
      data: { name: mechanic.name, pin: "135792" },
    });
  }
  await fillSignIn(phone, mechanic.name, samplePin);
  await expect(phone.getByRole("alert")).toContainText("Terlalu banyak percobaan yang salah.");

  await openPerson(page, mechanic);
  await button(page, "Buat PIN baru").click();
  await expect(page.getByText("harus masuk lagi di semua HP")).toBeVisible();
  await page.getByLabel("PIN").fill("111111");
  await button(page, "Simpan").click();
  await expect(page.getByText("PIN ini terlalu mudah ditebak")).toBeVisible();
  await page.getByLabel("PIN").fill(newPin);
  await button(page, "Simpan").click();
  await expect(page.getByRole("status")).toHaveText("PIN sudah diganti.");

  await fillSignIn(phone, mechanic.name, newPin);
  await expect(title(phone, "Pekerjaan saya")).toBeVisible();
  await phone.close();
});

test("a lock of the internet address has its own message", async ({ page }) => {
  await page.context().clearCookies();
  await page.route("/api/sign-in", (route) =>
    route.fulfill({
      status: 429,
      json: { error: "address_locked", lockEnd: "2026-12-28T03:15:00.000Z" },
    }),
  );
  await page.goto("/");
  await fillSignIn(page, "Agus", newPin);

  const message = page.getByRole("alert");
  await expect(message).toContainText("dari jaringan internet ini");
  await expect(message).toContainText("10.15");
  await expect(message).toContainText("data seluler");
});

test("the last owner has no button to stop or to remove, and stays signed in after a new PIN", async ({
  page,
}) => {
  await page.goto("/#/staff/1");
  await expect(title(page, "Wulan")).toBeVisible();
  await expect(page.getByText("Ini satu-satunya pemilik")).toBeVisible();
  await expect(button(page, "Hentikan akses")).toBeHidden();
  await expect(button(page, "Hapus karyawan")).toBeHidden();

  await button(page, "Buat PIN baru").click();
  await expect(page.getByText("Anda harus masuk lagi di semua HP lain.")).toBeVisible();
  // The sample PIN again, because the other tests need it.
  await page.getByLabel("PIN").fill(samplePin);
  await button(page, "Simpan").click();
  await expect(page.getByRole("status")).toHaveText("PIN sudah diganti.");
  await page.reload();
  await expect(title(page, "Wulan")).toBeVisible();
});

test("a removal without jobs is complete immediately", async ({ page, phoneOfWulan }) => {
  const mechanic = await addPerson(phoneOfWulan);
  await openPerson(page, mechanic);

  await button(page, "Hapus karyawan").click();
  await expect(page.getByRole("dialog")).toContainText(
    `Hapus ${mechanic.name}? Aksesnya langsung berhenti. Nama ini tetap ada di data motor dan laporan lama.`,
  );
  await page.getByRole("dialog").getByRole("button", { name: "Ya, hapus" }).click();

  await expect(title(page, "Karyawan")).toBeVisible();
  await expect(person(page, "Rian")).toBeVisible();
  await expect(person(page, mechanic.name)).toBeHidden();
});

test("a removal with jobs shows them until no job needs the person, also after a reload", async ({
  page,
  browser,
  baseURL,
  phoneOfWulan,
  phoneOfDewi,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name, baseURL);
  await addJob(phoneOfDewi, "D7001RM");
  await addJob(phoneOfDewi, "D7002RM");
  const [first, second] = [await takeJob(phone), await takeJob(phone)];
  const [firstPlate, secondPlate] = [formatPlate(first.plate), formatPlate(second.plate)];

  await openPerson(page, mechanic);
  await expect(page.getByText(listTitle)).toBeHidden();
  await confirm(page, "Hapus karyawan", "Ya, hapus");

  await expect(page.getByText(notComplete)).toBeVisible();
  await expect(page.getByRole("heading", { name: listTitle })).toBeVisible();
  await expect(plateLink(page, firstPlate)).toContainText("Dikerjakan");
  await expect(plateLink(page, secondPlate)).toBeVisible();
  await expect(button(page, "Buat PIN baru")).toBeHidden();
  await expect(button(page, "Hapus karyawan")).toBeHidden();
  expect((await phone.get("/api/jobs")).status()).toBe(401);

  await page.reload();
  await expect(plateLink(page, firstPlate)).toBeVisible();
  await page.getByRole("link", { name: "Karyawan" }).click();
  await expect(page.getByRole("heading", { name: "Penghapusan belum selesai" })).toBeVisible();
  await expect(person(page, mechanic.name)).toContainText(notComplete);

  // The front desk sees the notice, and a mechanic does not.
  const desk = await openPhone(browser, "Dewi", baseURL);
  const notice = desk.getByRole("group").filter({ hasText: `${listTitle} (2)` });
  await expect(notice.getByRole("link", { name: firstPlate })).toContainText(
    `Mekanik: ${mechanic.name}`,
  );
  await notice.getByRole("link", { name: firstPlate }).click();
  await expect(title(desk, firstPlate)).toBeVisible();
  await desk.close();
  const other = await openPhone(browser, "Agus", baseURL);
  await other.getByRole("link", { name: "Antrean" }).click();
  await expect(plateLink(other, firstPlate)).toBeVisible();
  await expect(other.getByText(listTitle)).toBeHidden();
  await other.close();

  await person(page, mechanic.name).click();
  await makeReady(phoneOfDewi, first.id);
  await expect(plateLink(page, firstPlate)).toBeHidden({ timeout: 12_000 });
  await expect(plateLink(page, secondPlate)).toBeVisible();
  await makeReady(phoneOfDewi, second.id);
  await expect(title(page, "Karyawan")).toBeVisible({ timeout: 12_000 });
  await expect(person(page, "Rian")).toBeVisible();
  await expect(person(page, mechanic.name)).toBeHidden();
  await phone.dispose();
});

test("without a connection, the owner sees that the access is not stopped", async ({
  page,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  await openPerson(page, mechanic);
  await page.route("/api/staff/*/*", (route) => route.abort());

  await confirm(page, "Hentikan akses", "Ya, hentikan");
  await expect(page.getByRole("alert")).toContainText("Belum tersimpan.");
  await expect(page.getByText("Akses dihentikan")).toBeHidden();

  await page.unroute("/api/staff/*/*");
  await confirm(page, "Hentikan akses", "Ya, hentikan");
  await expect(page.getByText("Akses dihentikan")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("after a lost answer to a stop, the next update shows that the access is stopped", async ({
  page,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  await openPerson(page, mechanic);
  await page.route("/api/staff/*/stop", async (route) => {
    await route.fetch();
    await route.abort();
  });

  await confirm(page, "Hentikan akses", "Ya, hentikan");
  await expect(page.getByText("Akses dihentikan")).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

test("after a lost answer to a new PIN, the owner knows that it is possibly saved", async ({
  page,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  await openPerson(page, mechanic);
  await page.route(
    "/api/staff/*/pin",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await button(page, "Buat PIN baru").click();
  await page.getByLabel("PIN").fill(newPin);
  await button(page, "Simpan").click();
  await expect(page.getByRole("alert")).toContainText("PIN baru mungkin sudah tersimpan.");
  expect(await page.evaluate(findProblems)).toEqual([]);

  await button(page, "Simpan").click();
  await expect(page.getByText("PIN sudah diganti.")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("the owner cannot leave the page before the answer to a stop", async ({
  page,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  await page.goto("/#/staff");
  await person(page, mechanic.name).click();
  await expect(title(page, mechanic.name)).toBeVisible();
  let answer: () => void = () => undefined;
  const isReleased = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("/api/staff/*/stop", async (route) => {
    await isReleased;
    await route.continue();
  });

  await confirm(page, "Hentikan akses", "Ya, hentikan");
  await expect(button(page, "Menyimpan…")).toBeDisabled();
  await expect(button(page, "Kembali")).toBeDisabled();
  await expect(button(page, "Hapus karyawan")).toBeDisabled();
  await page.goBack();
  await expect(title(page, mechanic.name)).toBeVisible();
  answer();
  await expect(page.getByText("Akses dihentikan")).toBeVisible();
  await expect(button(page, "Kembali")).toBeEnabled();
});

test("two fast taps on the button to stop only open the question", async ({
  page,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  await page.clock.install();
  await openPerson(page, mechanic);
  await stopTime(page);

  await tap(button(page, "Hentikan akses"));
  // The question opens with the next picture of the page.
  await page.clock.runFor(100);
  await expect(page.getByRole("dialog")).toBeVisible();
  await tap(page.getByRole("dialog").getByRole("button", { name: "Ya, hentikan" }));
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.clock.runFor(1000);
  await tap(page.getByRole("dialog").getByRole("button", { name: "Ya, hentikan" }));
  await expect(page.getByText("Akses dihentikan")).toBeVisible();

  // "Hapus karyawan" is now near the place of the button before.
  await tap(button(page, "Hapus karyawan"));
  await page.clock.runFor(100);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.clock.runFor(1000);
  await tap(button(page, "Hapus karyawan"));
  await page.clock.runFor(100);
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("an owner who stops their own sign-in goes to the sign-in page", async ({
  page,
  phoneOfWulan,
  baseURL,
}) => {
  const owner = await addPerson(phoneOfWulan, ["owner"]);
  await page.context().clearCookies();
  await page.context().request.post("/api/sign-in", {
    headers: { Origin: baseURL ?? "" },
    data: { name: owner.name, pin: samplePin },
  });
  await openPerson(page, owner);

  await confirm(page, "Hentikan akses", "Ya, hentikan");

  await expect(title(page, "Masuk")).toBeVisible();
});

for (const name of ["Dewi", "Agus", "Rian"] as const) {
  test(`${name} is not an owner and has no page about the staff`, async ({ page }) => {
    await signIn(page, name);
    for (const address of ["/#/staff", "/#/staff/add", "/#/staff/1"]) {
      await page.goto(address);
      await expect(title(page, "Antrean")).toBeVisible();
      await expect(page.getByRole("link", { name: "Karyawan" })).toBeHidden();
    }
  });
}

test("all states of the pages are easy to read and to tap on a small phone", async ({
  page,
  phoneOfWulan,
  phoneOfDewi,
  baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name, baseURL);
  await addJob(phoneOfDewi, "WWWWWWWWWWWW");
  const job = await takeJob(phone);
  async function check(): Promise<void> {
    expect(await page.evaluate(findProblems)).toEqual([]);
  }

  await page.goto("/#/staff");
  await expect(person(page, mechanic.name)).toBeVisible();
  await check();
  await page.goto("/#/staff/add");
  await button(page, "Tambah karyawan").click();
  await expect(page.getByText("Pilih satu peran atau lebih")).toBeVisible();
  await check();
  await openPerson(page, mechanic);
  await check();
  await button(page, "Buat PIN baru").click();
  await check();
  await confirm(page, "Hentikan akses", "Ya, hentikan");
  await expect(page.getByRole("heading", { name: listTitle })).toBeVisible();
  await check();
  await confirm(page, "Hapus karyawan", "Ya, hapus");
  await expect(page.getByText(notComplete)).toBeVisible();
  await check();
  await page.getByRole("link", { name: "Karyawan" }).click();
  await expect(page.getByText(notComplete)).toBeVisible();
  await check();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByText(`${listTitle} (1)`)).toBeVisible();
  await check();

  await makeReady(phoneOfDewi, job.id);
  await phone.dispose();
});
