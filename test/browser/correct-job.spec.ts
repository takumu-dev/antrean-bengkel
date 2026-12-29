import { expect, type Page } from "@playwright/test";
import type { QueueJob } from "../../src/shared/job.ts";
import { formatPlate } from "../../src/shared/plate.ts";
import { findProblems } from "./find-problems.ts";
import {
  addJob,
  addPerson,
  changeJob,
  endAccess,
  fetchJob,
  fetchJobs,
  makeReady,
  newPhone,
  signIn,
  takeJob,
  test,
  title,
  type Name,
} from "./phone.ts";
import { stopTime, tap } from "./tap.ts";

function save(page: Page) {
  return page.getByRole("button", { name: "Simpan" });
}

async function openForm(page: Page, job: QueueJob, person: Name = "Dewi"): Promise<void> {
  await signIn(page, person);
  await page.goto(`/#/job/${job.id.toString()}`);
  await page.getByRole("link", { name: "Perbaiki data" }).click();
  await expect(title(page, "Perbaiki data")).toBeVisible();
}

test("the front desk corrects a motorcycle, and the history shows each change", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8501KR");
  await openForm(page, job);
  await expect(page.getByLabel("Nomor plat")).toHaveValue("D 8501 KR");
  await expect(page.getByLabel("Nama pelanggan")).toHaveValue("Bu Tuti");
  await expect(page.getByLabel("Keluhan")).toHaveValue("Ganti oli");

  await page.getByLabel("Nomor plat").fill("D 8502 KR");
  await page.getByLabel("Nama pelanggan").fill("Bu Tuti Handayani");
  await page.getByLabel("Status").selectOption("Dikerjakan");
  await save(page).click();
  await expect(page.locator(".error")).toHaveText("Pilih mekanik");
  await page.getByLabel("Dikerjakan oleh").selectOption(mechanic.name);
  await save(page).click();

  await expect(title(page, "D 8502 KR")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Dikerjakan");
  await expect(page.getByRole("definition").filter({ hasText: mechanic.name })).toBeVisible();
  await expect(page.getByRole("listitem").getByRole("strong")).toHaveText([
    "Motor ditambahkan",
    "Nomor plat diubah dari D 8501 KR ke D 8502 KR",
    "Nama pelanggan diubah",
    `Dikerjakan oleh: ${mechanic.name}`,
    "Dikerjakan",
  ]);
  await expect(page.getByRole("listitem").last()).toContainText("Dewi");
  await makeReady(phoneOfDewi, job.id);
});

test("a motorcycle that goes back to waiting has its old place in the queue", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name);
  await addJob(phoneOfDewi, "D8503KR");
  const job = await takeJob(phone);
  await openForm(page, job, "Wulan");

  await page.getByLabel("Status").selectOption("Menunggu");
  await expect(page.getByLabel("Dikerjakan oleh")).toBeHidden();
  await save(page).click();

  await expect(page.getByRole("status")).toHaveText("Menunggu");
  // It is the oldest one without a name, so only jobs with the name of a mechanic are in front.
  const jobs = await fetchJobs(phoneOfDewi);
  const older = jobs.filter(({ id, status }) => status === "waiting" && id < job.id);
  expect(older.filter(({ namedMechanic }) => namedMechanic === null)).toEqual([]);
  const count = older.length === 0 ? "Tidak ada" : older.length.toString();
  await expect(page.getByText(`${count} motor di depan`, { exact: true })).toBeVisible();
  expect((await takeJob(phone)).id).toBe(job.id);
  await makeReady(phone, job.id);
  await phone.dispose();
});

test("a ready motorcycle of a removed mechanic needs a different one for more repair", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const next = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name);
  await addJob(phoneOfDewi, "D8504KR");
  const job = await takeJob(phone);
  await makeReady(phone, job.id);
  await endAccess(phoneOfWulan, mechanic, "remove");
  await openForm(page, job);
  const select = page.getByLabel("Dikerjakan oleh");
  await expect(select.getByRole("option", { name: mechanic.name, selected: true })).toBeAttached();

  await page.getByLabel("Keluhan").fill("Rem masih bunyi");
  await page.getByLabel("Status").selectOption("Dikerjakan");
  await save(page).click();

  await expect(page.locator(".error")).toHaveText(
    "Mekanik ini tidak bisa dipilih lagi. Pilih mekanik lain.",
  );
  await expect(select).toBeFocused();
  await expect(page.getByLabel("Keluhan")).toHaveValue("Rem masih bunyi");
  await select.selectOption(next.name);
  await save(page).click();

  await expect(page.getByRole("status")).toHaveText("Dikerjakan");
  await makeReady(phoneOfDewi, job.id);
  await phone.dispose();
});

test("the form never changes a stopped named mechanic to 'Siapa saja' without a word", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "D8505KR", mechanic);
  await endAccess(phoneOfWulan, mechanic, "stop");
  await openForm(page, job);
  await page.getByLabel("Keluhan").fill("Rem bunyi");
  await save(page).click();

  await expect(title(page, "D 8505 KR")).toBeVisible();
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({
    problem: "Rem bunyi",
    namedMechanic: { id: mechanic.id },
  });
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test("a form without a change goes back, and the history stays the same", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8506KR");
  await openForm(page, job);
  await save(page).click();

  await expect(title(page, "D 8506 KR")).toBeVisible();
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ version: 1 });
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test("a form that was open before a mechanic took the motorcycle does not undo this", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const phone = await newPhone(mechanic.name);
  const job = await addJob(phoneOfDewi, "D8507KR", mechanic);
  await openForm(page, job);
  const update = page.waitForResponse("/api/jobs", { timeout: 12_000 });
  // The oldest one without a name comes first.
  while ((await takeJob(phone)).id !== job.id);
  await update;
  await page.getByLabel("Keluhan").fill("Rem bunyi");
  await save(page).click();

  await expect(title(page, "D 8507 KR")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText(
    "Perubahan untuk D 8507 KR tidak tersimpan, karena datanya baru saja berubah. Periksa lagi di antrean.",
  );
  await expect(page.getByRole("status")).toHaveText("Dikerjakan");
  await expect(page.getByText("Ganti oli")).toBeVisible();
  await phone.dispose();
});

test("without an answer the form keeps its text, and the next tap makes one correction", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8508KR");
  await openForm(page, job);
  const numbers: unknown[] = [];
  await page.route("**/correction", async (route) => {
    const body: unknown = route.request().postDataJSON();
    numbers.push(body);
    // The server saves the change, but the first answer is lost.
    const response = await route.fetch();
    if (numbers.length === 1) await route.abort();
    else await route.fulfill({ response });
  });
  await page.getByLabel("Keluhan").fill("Rem bunyi");
  await save(page).click();

  await expect(page.getByRole("alert")).toHaveText(
    "Belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
  );
  await expect(page.getByLabel("Keluhan")).toHaveValue("Rem bunyi");
  await save(page).click();

  await expect(title(page, "D 8508 KR")).toBeVisible();
  expect(numbers).toHaveLength(2);
  expect(numbers[1]).toEqual(numbers[0]);
  expect((await fetchJob(phoneOfDewi, job.id)).history).toHaveLength(2);
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test('after a correction, one tap on "Kembali" goes to the screen before the motorcycle', async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8511KR");
  await signIn(page, "Dewi");
  await page.goto("/");
  await page.getByRole("link", { name: "D 8511 KR" }).click();
  for (const problem of ["Rem bunyi", "Rantai kendur"]) {
    await page.getByRole("link", { name: "Perbaiki data" }).click();
    await page.getByLabel("Keluhan").fill(problem);
    await save(page).click();
    await expect(page.getByRole("definition").filter({ hasText: problem })).toBeVisible();
  }
  await page.getByRole("button", { name: "Kembali", exact: true }).click();

  await expect(title(page, "Antrean")).toBeVisible();
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

for (const { plate, problem } of [
  { plate: "D8512KR", problem: "Rantai kendur" },
  // The person types the first text again.
  { plate: "D8513KR", problem: "Ganti oli" },
]) {
  test(`after a lost answer, the form saves the newer text "${problem}"`, async ({
    page,
    phoneOfDewi,
  }) => {
    const job = await addJob(phoneOfDewi, plate);
    await openForm(page, job);
    await page.route(
      "**/correction",
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await page.getByLabel("Keluhan").fill("Rem bunyi");
    await save(page).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
    );
    await page.getByLabel("Keluhan").fill(problem);
    await save(page).click();

    await expect(title(page, formatPlate(plate))).toBeVisible();
    await expect(page.getByRole("alert")).toBeHidden();
    await expect(page.getByRole("definition").filter({ hasText: problem })).toBeVisible();
    await expect(page.getByRole("listitem").getByRole("strong")).toHaveText([
      "Motor ditambahkan",
      "Data diperbaiki",
      "Data diperbaiki",
    ]);
    await changeJob(phoneOfDewi, job.id, "cancellation");
  });
}

test("two fast taps on the button of the form make one correction and press nothing else", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8509KR");
  await page.clock.install();
  await openForm(page, job);
  await page.getByLabel("Keluhan").fill("Rem bunyi");
  await stopTime(page);
  await page.clock.runFor(1500);
  const button = save(page);
  await button.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  const box = await button.boundingBox();
  if (box === null) throw new Error("There is nothing to tap");
  await tap(button);
  await expect(title(page, formatPlate(job.plate))).toBeVisible();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.clock.runFor(100);

  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(title(page, formatPlate(job.plate))).toBeVisible();
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ version: 2 });
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test("a mechanic has no button to correct or to cancel, and no form", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8510KR");
  await signIn(page, "Agus");
  for (const address of [`#/job/${job.id.toString()}`, `#/job/${job.id.toString()}/correct`]) {
    await page.goto(`/${address}`);
    await expect(title(page, "D 8510 KR")).toBeVisible();
    await expect(page.getByRole("link", { name: "Perbaiki data" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Batalkan" })).toBeHidden();
    await expect(save(page)).toBeHidden();
  }
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test("the form is easy to read and to tap on a small phone", async ({ page, phoneOfDewi }) => {
  const job = await addJob(phoneOfDewi, "WWWWWWWWWWWW");
  await page.setViewportSize({ width: 360, height: 640 });
  await signIn(page, "Dewi");
  await page.goto(`/#/job/${job.id.toString()}`);
  await expect(page.getByRole("link", { name: "Perbaiki data" })).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  await page.getByRole("link", { name: "Perbaiki data" }).click();
  await page.getByLabel("Status").selectOption("Siap diambil");
  await save(page).click();
  await expect(page.locator(".error")).toHaveText("Pilih mekanik");
  expect(await page.evaluate(findProblems)).toEqual([]);
  await page.getByLabel("Dikerjakan oleh").selectOption("Agus");
  await page.route("**/correction", (route) => route.abort());
  await save(page).click();
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(findProblems)).toEqual([]);
  await changeJob(phoneOfDewi, job.id, "cancellation");
});
