import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { readJob } from "../../src/pages/api.ts";
import type { JobWithHistory, QueueJob } from "../../src/shared/job.ts";
import { formatPlate } from "../../src/shared/plate.ts";
import type { StaffRecord } from "../../src/shared/staff-record.ts";
import { findProblems } from "./find-problems.ts";
import {
  addJob,
  addPerson,
  makeReady,
  newPhone,
  samplePin,
  signIn,
  takeJob,
  test,
} from "./phone.ts";
import { stopTime, tap } from "./tap.ts";

const unavailable = "Mekanik ini tidak bisa dipilih lagi. Pilih mekanik lain.";
const notComplete = "Penghapusan selesai setelah semua motor dipindahkan.";

function changedFirst(plate: string): string {
  return `Perubahan untuk ${plate} tidak tersimpan, karena datanya baru saja berubah. Periksa lagi di antrean.`;
}

async function fetchJob(phone: APIRequestContext, jobId: number): Promise<JobWithHistory> {
  const job = readJob(await (await phone.get(`/api/jobs/${jobId.toString()}`)).json());
  if (job === undefined) throw new Error("The answer is not a motorcycle");
  return job;
}

async function endAccess(
  phoneOfWulan: APIRequestContext,
  { id }: StaffRecord,
  way: "stop" | "remove",
): Promise<void> {
  const response = await phoneOfWulan.post(`/api/staff/${id.toString()}/${way}`, { data: {} });
  expect(response.status()).toBe(200);
}

function title(page: Page, name: string) {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function moveForm(page: Page, plate: string) {
  return page.getByRole("form", { name: `Pindahkan ${formatPlate(plate)}` });
}

async function moveTo(page: Page, plate: string, mechanic: string): Promise<void> {
  await moveForm(page, plate).getByLabel("Pindahkan ke").selectOption(mechanic);
  await moveForm(page, plate).getByRole("button", { name: "Pindahkan" }).click();
}

async function openJob(page: Page, { id, plate }: QueueJob): Promise<void> {
  await page.goto(`/#/job/${id.toString()}`);
  await expect(title(page, formatPlate(plate))).toBeVisible();
}

async function fillForm(page: Page, plate: string): Promise<void> {
  await page.getByLabel("Nomor plat").fill(plate);
  await page.getByLabel("Nama pelanggan").fill("Bu Tuti");
  await page.getByLabel("Keluhan").fill("Ganti oli");
}

function card(page: Page, plate: string) {
  return page.getByRole("region", { name: /^Menunggu \(/ }).getByRole("link", { name: plate });
}

test("the front desk adds a motorcycle for a named mechanic, and a mechanic only sees the name", async ({
  page,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const stopped = await addPerson(phoneOfWulan);
  await endAccess(phoneOfWulan, stopped, "stop");
  await signIn(page, "Dewi");
  await page.goto("/#/add");
  const select = page.getByLabel("Mekanik yang diminta (boleh kosong)");
  await expect(select.getByRole("option", { name: mechanic.name })).toBeAttached();
  // A stopped mechanic, and a person with a different role.
  await expect(select.getByRole("option", { name: stopped.name })).not.toBeAttached();
  await expect(select.getByRole("option", { name: "Dewi" })).not.toBeAttached();
  await expect(select.getByRole("option", { name: "Siapa saja", selected: true })).toBeAttached();

  await fillForm(page, "D 8001 NM");
  await select.selectOption(mechanic.name);
  await page.getByRole("button", { name: "Tambah motor" }).click();

  await expect(page.getByRole("status")).toHaveText("D 8001 NM sudah tersimpan.");
  await expect(card(page, "D 8001 NM")).toContainText(`Untuk ${mechanic.name}`);

  await signIn(page, "Agus");
  await page.reload();
  await page.getByRole("link", { name: "Antrean" }).click();
  await card(page, "D 8001 NM").click();
  await expect(page.getByText(mechanic.name, { exact: true })).toBeVisible();
  await expect(page.getByLabel("Pindahkan ke")).toBeHidden();
});

test("the front desk gives a waiting motorcycle a name and removes it, and the history shows it", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8002NM", null);
  await signIn(page, "Dewi");
  await openJob(page, job);
  const select = moveForm(page, job.plate).getByLabel("Pindahkan ke");
  // The job has no name, so there is no name to remove.
  await expect(select.getByRole("option", { name: "Siapa saja" })).not.toBeAttached();

  await moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }).click();
  await expect(moveForm(page, job.plate).locator(".error")).toHaveText("Pilih mekanik");
  await moveTo(page, job.plate, mechanic.name);
  const newest = page.getByRole("listitem").last();
  await expect(newest).toContainText(`Mekanik yang diminta: ${mechanic.name}`);
  await expect(newest).toContainText("Dewi");
  await expect(moveForm(page, job.plate).locator(".error")).toHaveCount(0);
  await expect(select.getByRole("option", { name: mechanic.name })).not.toBeAttached();

  await page.getByRole("button", { name: "Kembali" }).click();
  await page.goto("/#/");
  await expect(card(page, "D 8002 NM")).toContainText(`Untuk ${mechanic.name}`);
  await card(page, "D 8002 NM").click();
  await moveTo(page, job.plate, "Siapa saja");

  await expect(newest).toContainText("Mekanik yang diminta: Siapa saja");
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ namedMechanic: null, version: 3 });
});

test("the owner moves each motorcycle of a removed mechanic, and the last one completes the removal", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const next = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name);
  await addJob(phoneOfDewi, "D8015NM");
  const inRepair = await takeJob(phone);
  const first = await addJob(phoneOfDewi, "D8003NM", mechanic);
  const second = await addJob(phoneOfDewi, "D8004NM", mechanic);
  await signIn(page, "Wulan");
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  await page.getByRole("button", { name: "Hapus karyawan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, hapus" }).click();
  await expect(page.getByText(notComplete)).toBeVisible();
  await expect(page.getByRole("form")).toHaveCount(3);

  // Somebody must complete a repair.
  const mechanics = moveForm(page, inRepair.plate).getByRole("option");
  await expect(mechanics.filter({ hasText: next.name })).toBeAttached();
  await expect(mechanics.filter({ hasText: "Siapa saja" })).not.toBeAttached();
  await expect(mechanics.filter({ hasText: mechanic.name })).not.toBeAttached();

  await moveTo(page, inRepair.plate, next.name);
  await expect(moveForm(page, inRepair.plate)).toBeHidden();
  await moveTo(page, first.plate, "Siapa saja");
  await expect(moveForm(page, first.plate)).toBeHidden();
  await expect(page.getByText(notComplete)).toBeVisible();
  // The answer to the last move is sufficient, also if the next update fails.
  await page.route("/api/staff", (route) => route.abort());
  await moveTo(page, second.plate, next.name);

  await expect(title(page, "Karyawan")).toBeVisible();
  await expect(page.getByText(mechanic.name)).toBeHidden();
  await expect(page.getByText("Penghapusan belum selesai")).toBeHidden();
  const nextPerson = { id: next.id, name: next.name };
  expect(await fetchJob(phoneOfDewi, inRepair.id)).toMatchObject({
    status: "in_repair",
    repairMechanic: nextPerson,
  });
  expect(await fetchJob(phoneOfDewi, first.id)).toMatchObject({ namedMechanic: null });
  expect(await fetchJob(phoneOfDewi, second.id)).toMatchObject({ namedMechanic: nextPerson });

  await makeReady(phoneOfDewi, inRepair.id);
  await phone.dispose();
});

test("the front desk moves a motorcycle in repair only after a stop, and it keeps its status", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name);
  await addJob(phoneOfDewi, "D8016NM");
  const job = await takeJob(phone);
  await signIn(page, "Dewi");
  await openJob(page, job);
  await expect(page.getByRole("button", { name: "Selesai, siap diambil" })).toBeVisible();
  await expect(moveForm(page, job.plate)).toBeHidden();

  await endAccess(phoneOfWulan, mechanic, "stop");
  await expect(moveForm(page, job.plate)).toBeVisible({ timeout: 12_000 });
  // The form goes away with the answer, and not only with the next update.
  await page.route("/api/jobs", (route) => route.abort());
  await moveTo(page, job.plate, "Agus");

  await expect(page.getByRole("listitem").last()).toContainText("Dikerjakan oleh: Agus");
  await expect(moveForm(page, job.plate)).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Dikerjakan");
  await makeReady(phoneOfDewi, job.id);
  await phone.dispose();
});

test("a page that was open before the removal cannot give a motorcycle to the removed mechanic", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8005NM", null);
  await signIn(page, "Dewi");
  await openJob(page, job);
  await moveForm(page, job.plate).getByLabel("Pindahkan ke").selectOption(mechanic.name);
  // The page gets no update before the tap.
  await page.route("/api/jobs", (route) => route.abort());
  await endAccess(phoneOfWulan, mechanic, "remove");

  await moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }).click();

  await expect(moveForm(page, job.plate).locator(".error")).toHaveText(unavailable);
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ namedMechanic: null, version: 1 });
  await page.unroute("/api/jobs");
  await expect(page.getByRole("option", { name: mechanic.name })).not.toBeAttached({
    timeout: 12_000,
  });
});

test("a form for a new motorcycle keeps its text when the chosen mechanic is removed", async ({
  page,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  await signIn(page, "Dewi");
  await page.goto("/#/add");
  await fillForm(page, "D 8006 NM");
  const select = page.getByLabel("Mekanik yang diminta (boleh kosong)");
  await select.selectOption(mechanic.name);
  const update = page.waitForResponse(async (response) => {
    return response.url().endsWith("/api/jobs") && !(await response.text()).includes(mechanic.name);
  });
  await endAccess(phoneOfWulan, mechanic, "remove");
  await update;

  // The update does not change the choice to "Siapa saja" without a word.
  await expect(select.getByRole("option", { name: "Agus" })).toBeAttached();
  await expect(select.locator("option:checked")).toHaveText(mechanic.name);
  await page.getByRole("button", { name: "Tambah motor" }).click();
  await expect(page.locator(".error")).toHaveText(unavailable);
  await expect(select).toBeFocused();
  await expect(page.getByLabel("Nama pelanggan")).toHaveValue("Bu Tuti");

  await select.selectOption("Agus");
  await expect(select.getByRole("option", { name: mechanic.name })).not.toBeAttached();
  await page.getByRole("button", { name: "Tambah motor" }).click();
  await expect(card(page, "D 8006 NM")).toContainText("Untuk Agus");
});

test("after a lost answer, the next tap changes the mechanic one time only", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8007NM", null);
  await signIn(page, "Dewi");
  await openJob(page, job);
  // Without the regular update, only the next tap can show the change.
  await page.route("/api/jobs", (route) => route.abort());
  const requests: (string | null)[] = [];
  await page.route("/api/jobs/*/mechanic", async (route) => {
    requests.push(route.request().postData());
    const response = await route.fetch();
    await (requests.length === 1 ? route.abort() : route.fulfill({ response }));
  });

  await moveTo(page, job.plate, mechanic.name);
  const message = page.getByText(
    "Mekanik untuk D 8007 NM belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
  );
  await expect(message).toBeVisible();
  await moveTo(page, job.plate, mechanic.name);

  await expect(page.getByRole("listitem").last()).toContainText(mechanic.name);
  await expect(message).toBeHidden();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toBe(requests[0]);
  const { history, version } = await fetchJob(phoneOfDewi, job.id);
  expect(history).toHaveLength(2);
  expect(version).toBe(2);
});

test("if another person changed the motorcycle first, the page shows the new data", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8008NM", null);
  await signIn(page, "Wulan");
  await openJob(page, job);
  await moveForm(page, job.plate).getByLabel("Pindahkan ke").selectOption(mechanic.name);
  await page.route("/api/jobs", (route) => route.abort());
  const change = { requestNumber: crypto.randomUUID(), version: 1, mechanicId: 3 };
  const response = await phoneOfDewi.post(`/api/jobs/${job.id.toString()}/mechanic`, {
    data: change,
  });
  expect(response.status()).toBe(200);

  await moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }).click();

  await expect(page.getByRole("listitem").last()).toContainText("Mekanik yang diminta: Agus");
  await expect(page.getByText(changedFirst("D 8008 NM"))).toBeVisible();
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ namedMechanic: { name: "Agus" } });
});

test("the owner sees that a move was not saved, because another person was first", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8017NM", mechanic);
  await endAccess(phoneOfWulan, mechanic, "remove");
  await signIn(page, "Wulan");
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  await moveForm(page, job.plate).getByLabel("Pindahkan ke").selectOption("Agus");
  const response = await phoneOfDewi.post(`/api/jobs/${job.id.toString()}/mechanic`, {
    data: { requestNumber: crypto.randomUUID(), version: 1, mechanicId: null },
  });
  expect(response.status()).toBe(200);

  await moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }).click();

  await expect(title(page, "Karyawan")).toBeVisible();
  await expect(page.getByText(changedFirst("D 8017 NM"))).toBeVisible();
});

test("the owner sees that a repair stays with a mechanic who has access again", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name);
  await addJob(phoneOfDewi, "D8018NM");
  const job = await takeJob(phone);
  await phone.dispose();
  await endAccess(phoneOfWulan, mechanic, "stop");
  await signIn(page, "Wulan");
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  await moveForm(page, job.plate).getByLabel("Pindahkan ke").selectOption("Agus");
  const response = await phoneOfWulan.post(`/api/staff/${mechanic.id.toString()}/pin`, {
    data: { pin: samplePin },
  });
  expect(response.status()).toBe(200);

  await moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }).click();

  await expect(page.getByText(changedFirst(formatPlate(job.plate)))).toBeVisible();
  await expect(moveForm(page, job.plate)).toBeHidden();
  await expect(page.getByRole("button", { name: "Hentikan akses" })).toBeVisible();
  await makeReady(phoneOfDewi, job.id);
});

test("without the list of mechanics, no form offers only a part of the choices", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8019NM", mechanic);
  await endAccess(phoneOfWulan, mechanic, "stop");
  await signIn(page, "Wulan");
  await page.route("/api/jobs", (route) => route.abort());

  await page.goto("/#/add");
  await expect(page.getByRole("heading", { name: "Tambah motor" })).toBeVisible();
  await expect(page.getByLabel("Nomor plat")).toBeHidden();
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  await expect(page.getByRole("link", { name: "D 8019 NM" })).toBeVisible();
  await expect(moveForm(page, job.plate)).toBeHidden();

  await page.unroute("/api/jobs");
  await expect(moveForm(page, job.plate)).toBeVisible({ timeout: 12_000 });
  await page.goto("/#/add");
  await expect(page.getByRole("option", { name: "Agus" })).toBeAttached();
});

test("the second of two fast taps does not press the button of the next motorcycle", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const first = await addJob(phoneOfDewi, "D8009NM", mechanic);
  const second = await addJob(phoneOfDewi, "D8010NM", mechanic);
  await endAccess(phoneOfWulan, mechanic, "stop");
  await signIn(page, "Wulan");
  await page.clock.install();
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  await expect(page.getByRole("form")).toHaveCount(2);
  await stopTime(page);
  await page.clock.runFor(1000);
  for (const { plate } of [first, second]) {
    await moveForm(page, plate).getByLabel("Pindahkan ke").selectOption("Siapa saja");
  }

  await tap(moveForm(page, first.plate).getByRole("button", { name: "Pindahkan" }));
  await expect(moveForm(page, first.plate)).toBeHidden();
  await tap(moveForm(page, second.plate).getByRole("button", { name: "Pindahkan" }));
  await expect(moveForm(page, second.plate).getByRole("button")).toBeEnabled();
  expect(await fetchJob(phoneOfDewi, second.id)).toMatchObject({ version: 1 });

  await page.clock.runFor(1000);
  await tap(moveForm(page, second.plate).getByRole("button", { name: "Pindahkan" }));
  await expect(page.getByRole("form")).toHaveCount(0);
  expect(await fetchJob(phoneOfDewi, second.id)).toMatchObject({ namedMechanic: null });
});

test("a tap directly after an update does not press the button of a different motorcycle", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const first = await addJob(phoneOfDewi, "D8012NM", mechanic);
  const second = await addJob(phoneOfDewi, "D8013NM", mechanic);
  await endAccess(phoneOfWulan, mechanic, "stop");
  await signIn(page, "Wulan");
  await page.clock.install();
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  await expect(page.getByRole("form")).toHaveCount(2);
  await stopTime(page);
  await page.clock.runFor(1000);
  await moveForm(page, second.plate).getByLabel("Pindahkan ke").selectOption("Siapa saja");

  const response = await phoneOfDewi.post(`/api/jobs/${first.id.toString()}/mechanic`, {
    data: { requestNumber: crypto.randomUUID(), version: 1, mechanicId: null },
  });
  expect(response.status()).toBe(200);
  await page.clock.runFor(10_000);
  await expect(moveForm(page, first.plate)).toBeHidden();
  await tap(moveForm(page, second.plate).getByRole("button", { name: "Pindahkan" }));

  await expect(moveForm(page, second.plate).getByRole("button")).toBeEnabled();
  expect(await fetchJob(phoneOfDewi, second.id)).toMatchObject({ version: 1 });
});

test("two fast taps on the page of a motorcycle move it one time, without an error", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8014NM", null);
  await signIn(page, "Dewi");
  await page.clock.install();
  await openJob(page, job);
  await stopTime(page);
  await page.clock.runFor(1000);
  await moveForm(page, job.plate).getByLabel("Pindahkan ke").selectOption(mechanic.name);

  await tap(moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }));
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await tap(moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }));

  await expect(moveForm(page, job.plate).getByRole("button")).toBeEnabled();
  await expect(moveForm(page, job.plate).locator(".error")).toHaveCount(0);
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ version: 2 });
});

test("the owner cannot leave the page before the answer to a move", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8011NM", mechanic);
  await endAccess(phoneOfWulan, mechanic, "remove");
  await signIn(page, "Wulan");
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  let answer: () => void = () => undefined;
  const isReleased = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("/api/jobs/*/mechanic", async (route) => {
    await isReleased;
    await route.continue();
  });

  await moveTo(page, job.plate, "Siapa saja");
  await expect(page.getByRole("button", { name: "Menyimpan…" })).toBeDisabled();
  await expect(page.getByLabel("Pindahkan ke")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Kembali" })).toBeDisabled();
  answer();
  await expect(title(page, "Karyawan")).toBeVisible();
});

test("the forms are easy to read and to tap on a small phone", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "WWWWWWWWWWWW", mechanic);
  await signIn(page, "Wulan");
  await openJob(page, job);
  await moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }).click();
  expect(await page.evaluate(findProblems)).toEqual([]);
  await endAccess(phoneOfWulan, mechanic, "remove");
  await page.goto(`/#/staff/${mechanic.id.toString()}`);
  await moveForm(page, job.plate).getByRole("button", { name: "Pindahkan" }).click();
  await expect(page.locator(".error")).toHaveText("Pilih mekanik");
  expect(await page.evaluate(findProblems)).toEqual([]);
  await moveTo(page, job.plate, "Siapa saja");
  await expect(title(page, "Karyawan")).toBeVisible();
});
