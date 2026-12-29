import { expect, type Page } from "@playwright/test";
import { formatPlate } from "../../src/shared/plate.ts";
import { findProblems } from "./find-problems.ts";
import {
  addJob,
  addPerson,
  changeJob,
  endAccess,
  fetchJob,
  makeReady,
  newPhone,
  signIn,
  takeJob,
  test,
  title,
  type Name,
} from "./phone.ts";
import { stopTime, tap } from "./tap.ts";

const tooLate = "Motor ini tidak bisa dikembalikan lagi. Tambahkan motor ini sekali lagi.";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function returnButton(page: Page) {
  return button(page, "Kembalikan ke antrean");
}

function list(page: Page) {
  return page.getByRole("region", { name: "Bisa dikembalikan" });
}

function status(page: Page) {
  return page.getByRole("main").getByRole("status");
}

async function openJob(page: Page, jobId: number, person: Name = "Dewi"): Promise<void> {
  await signIn(page, person);
  await page.goto(`/#/job/${jobId.toString()}`);
}

async function cancelOnPage(page: Page): Promise<void> {
  await button(page, "Batalkan").click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, batalkan" }).click();
  await expect(status(page)).toHaveText("Dibatalkan");
}

test("the front desk cancels a motorcycle after a question, and returns it from the list", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8601KB");
  await openJob(page, job.id);
  await button(page, "Batalkan").click();
  await expect(page.getByRole("dialog")).toContainText(
    "Yakin mau membatalkan D 8601 KB? Motor ini bisa dikembalikan ke antrean sampai akhir hari ini.",
  );
  await page.getByRole("dialog").getByRole("button", { name: "Tidak" }).click();
  await expect(status(page)).toHaveText("Menunggu");
  await cancelOnPage(page);
  await expect(page.getByRole("link", { name: "Perbaiki data" })).toBeHidden();
  await expect(button(page, "Batalkan")).toBeHidden();

  await page.goto("/#/");
  await page.reload();
  // The newest one is first.
  await expect(list(page).getByRole("link").first()).toContainText("D 8601 KB");
  await expect(list(page).getByRole("link").first()).toContainText("Dibatalkan");
  await list(page).getByRole("link", { name: "D 8601 KB" }).click();
  await returnButton(page).click();

  await expect(status(page)).toHaveText("Menunggu");
  await expect(returnButton(page)).toBeHidden();
  await expect(page.getByRole("listitem").getByRole("strong")).toHaveText([
    "Motor ditambahkan",
    "Dibatalkan",
    "Dikembalikan ke antrean",
  ]);
  await expect(page.getByRole("listitem").last()).toContainText("Dewi");
  await page.goto("/#/");
  await expect(
    page.getByRole("region", { name: /^Menunggu \(/ }).getByRole("link", { name: "D 8601 KB" }),
  ).toBeVisible();
  await expect(list(page).getByRole("link", { name: "D 8601 KB" })).toBeHidden();
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test("the front desk brings a collected motorcycle back to ready", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const phone = await newPhone((await addPerson(phoneOfWulan)).name);
  await addJob(phoneOfDewi, "D8602KB");
  const job = await takeJob(phone);
  await makeReady(phone, job.id);
  await openJob(page, job.id, "Wulan");
  await button(page, "Sudah diambil pelanggan").click();
  await expect(status(page)).toHaveText("Sudah diambil");
  await expect(returnButton(page)).toBeHidden();

  await page.goto("/#/");
  const card = list(page).getByRole("link", { name: formatPlate(job.plate) });
  await expect(card.first()).toContainText("Sudah diambil");
  await card.first().click();
  await button(page, "Kembalikan ke Siap diambil").click();

  await expect(status(page)).toHaveText("Siap diambil");
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ status: "ready" });
  await phone.dispose();
});

test("a mechanic does not see the list and not the button", async ({ page, phoneOfDewi }) => {
  const job = await addJob(phoneOfDewi, "D8603KB");
  await changeJob(phoneOfDewi, job.id, "cancellation");
  await openJob(page, job.id, "Agus");
  await expect(status(page)).toHaveText("Dibatalkan");
  await expect(returnButton(page)).toBeHidden();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(title(page, "Antrean")).toBeVisible();
  await expect(page.getByRole("region", { name: /^Menunggu \(/ })).toBeVisible();
  await expect(list(page)).toBeHidden();
});

test("the list does not show when it is empty", async ({ page }) => {
  await page.route("/api/jobs", (route) =>
    route.fulfill({ json: { jobs: [], jobIdsToMove: [], mechanics: [], returnableJobs: [] } }),
  );
  await signIn(page, "Dewi");
  await page.goto("/");
  await expect(title(page, "Antrean")).toBeVisible();
  // These buttons come with the data.
  await expect(page.getByRole("button", { name: /^Menunggu\s*\(0\)/ })).toBeVisible();
  await expect(page.getByText("Bisa dikembalikan")).toBeHidden();
});

test("the return asks first when the plate is in the queue again", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8604KB");
  await changeJob(phoneOfDewi, job.id, "cancellation");
  const second = await addJob(phoneOfDewi, "D8604KB");
  await openJob(page, job.id);
  await returnButton(page).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    'D 8604 KB sudah ada di antrean dengan status "Menunggu". Tetap kembalikan?',
  );
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(status(page)).toHaveText("Dibatalkan");

  await returnButton(page).click();
  await dialog.getByRole("button", { name: "Ya, kembalikan" }).click();
  await expect(status(page)).toHaveText("Menunggu");
  for (const { id } of [job, second]) await changeJob(phoneOfDewi, id, "cancellation");
});

for (const { state, label } of [
  { state: "waiting", label: "Mekanik yang diminta" },
  { state: "in_repair", label: "Dikerjakan oleh" },
] as const) {
  test(`a motorcycle that was ${state} asks for another mechanic after a removal`, async ({
    page,
    phoneOfDewi,
    phoneOfWulan,
  }) => {
    const mechanic = await addPerson(phoneOfWulan);
    const choice = state === "waiting" ? "Siapa saja" : (await addPerson(phoneOfWulan)).name;
    const job = await addJob(phoneOfDewi, state === "waiting" ? "D8605KB" : "D8606KB", mechanic);
    if (state === "in_repair") {
      const { plate, customerName, problem } = job;
      const mechanics = { namedMechanicId: null, repairMechanicId: mechanic.id };
      const data = { plate, customerName, problem, status: state, ...mechanics };
      await changeJob(phoneOfDewi, job.id, "correction", data);
    }
    await changeJob(phoneOfDewi, job.id, "cancellation");
    await endAccess(phoneOfWulan, mechanic, "remove");
    await openJob(page, job.id);
    await expect(page.getByRole("combobox")).toBeHidden();

    await returnButton(page).click();
    const select = page.getByLabel(label);
    await expect(page.locator(".error")).toHaveText(
      "Mekanik ini tidak bisa dipilih lagi. Pilih mekanik lain.",
    );
    await expect(select).toBeFocused();
    await expect(select.getByRole("option", { name: mechanic.name })).not.toBeAttached();
    // Somebody must complete a repair.
    await expect(select.getByRole("option", { name: "Siapa saja" })).toHaveCount(
      state === "waiting" ? 1 : 0,
    );
    await returnButton(page).click();
    await expect(page.locator(".error")).toHaveText("Pilih mekanik");
    await select.selectOption(choice);
    await returnButton(page).click();

    await expect(status(page)).toHaveText(state === "waiting" ? "Menunggu" : "Dikerjakan");
    await expect(page.getByRole("listitem").last()).toContainText(`${label}: ${choice}`);
    if (state === "in_repair") await makeReady(phoneOfDewi, job.id);
    else await changeJob(phoneOfDewi, job.id, "cancellation");
  });
}

test("a page that was open before midnight says why the motorcycle cannot come back", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8607KB");
  await changeJob(phoneOfDewi, job.id, "cancellation");
  await openJob(page, job.id);
  await expect(returnButton(page)).toBeVisible();
  // After midnight, the server refuses the return, and its list is empty.
  await page.route("**/return", (route) =>
    route.fulfill({ status: 409, json: { error: "too_late" } }),
  );
  await page.route("/api/jobs", (route) =>
    route.fulfill({ json: { jobs: [], jobIdsToMove: [], mechanics: [], returnableJobs: [] } }),
  );
  await returnButton(page).click();

  await expect(page.getByRole("alert")).toHaveText(tooLate);
  await expect(returnButton(page)).toBeHidden();
  await expect(status(page)).toHaveText("Dibatalkan");
});

test("a page that is open at midnight says why its button goes away", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8613KB");
  await changeJob(phoneOfDewi, job.id, "cancellation");
  await openJob(page, job.id);
  await expect(returnButton(page)).toBeVisible();
  await expect(page.getByText(tooLate)).toBeHidden();
  await page.route("/api/jobs", (route) =>
    route.fulfill({ json: { jobs: [], jobIdsToMove: [], mechanics: [], returnableJobs: [] } }),
  );

  await expect(page.getByRole("alert")).toHaveText(tooLate, { timeout: 12_000 });
  await expect(returnButton(page)).toBeHidden();
});

for (const { change, name, first } of [
  { change: "cancellation", name: "Batalkan", first: "Menunggu" },
  { change: "return", name: "Kembalikan ke antrean", first: "Dibatalkan" },
] as const) {
  test(`after a lost answer to "${name}", the page says so, and the next tap makes one change`, async ({
    page,
    phoneOfDewi,
  }) => {
    const job = await addJob(phoneOfDewi, change === "return" ? "D8608KB" : "D8609KB");
    if (change === "return") await changeJob(phoneOfDewi, job.id, "cancellation");
    const { version } = await fetchJob(phoneOfDewi, job.id);
    await openJob(page, job.id);
    await expect(status(page)).toHaveText(first);
    await expect(button(page, name)).toBeVisible();
    const requests: unknown[] = [];
    // The next update would show the saved change.
    await page.route("/api/jobs", (route) => route.abort());
    await page.route(`**/${change}`, async (route) => {
      requests.push(route.request().postDataJSON());
      const response = await route.fetch();
      if (requests.length === 1) await route.abort();
      else await route.fulfill({ response });
    });
    async function press(): Promise<void> {
      await button(page, name).click();
      if (change === "cancellation") await button(page, "Ya, batalkan").click();
    }
    await press();
    await expect(page.getByRole("alert").filter({ hasText: "KB" })).toHaveText(
      `Status ${formatPlate(job.plate)} belum tersimpan. Periksa koneksi internet, lalu coba lagi.`,
    );
    await expect(status(page)).toHaveText(first);
    await press();

    await expect(status(page)).not.toHaveText(first);
    await expect(page.getByRole("alert").filter({ hasText: "KB" })).toBeHidden();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect((await fetchJob(phoneOfDewi, job.id)).version).toBe(version + 1);
    if (change === "return") await changeJob(phoneOfDewi, job.id, "cancellation");
  });
}

test("two fast taps do not cancel, and do not return what was just cancelled", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8610KB");
  await page.clock.install();
  await openJob(page, job.id);
  // This part comes with the list of the queue, and moves the button.
  await expect(page.getByLabel("Pindahkan ke")).toBeVisible();
  await stopTime(page);
  await page.clock.runFor(1000);
  // At the end of the screen, the links to the other screens would cover the button.
  await button(page, "Batalkan").evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await tap(button(page, "Batalkan"));
  // The question comes with the next picture of the page.
  await page.clock.runFor(100);
  await expect(page.getByRole("dialog")).toBeVisible();
  await tap(button(page, "Ya, batalkan"));
  await page.clock.runFor(900);
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ version: 1 });

  await page.clock.runFor(200);
  // The answer comes later than the pause after the question.
  await page.route("**/cancellation", async (route) => {
    const response = await route.fetch();
    await page.clock.runFor(2000);
    await route.fulfill({ response });
  });
  await tap(button(page, "Ya, batalkan"));
  await expect(status(page)).toHaveText("Dibatalkan");
  await tap(returnButton(page));
  await page.clock.runFor(900);
  await tap(returnButton(page));
  await expect(status(page)).toHaveText("Dibatalkan");
  expect(await fetchJob(phoneOfDewi, job.id)).toMatchObject({ status: "cancelled", version: 2 });

  await page.clock.runFor(200);
  await tap(returnButton(page));
  await expect(status(page)).toHaveText("Menunggu");
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test("the question goes away if another person closes the motorcycle first", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8611KB");
  await openJob(page, job.id);
  await button(page, "Batalkan").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await changeJob(phoneOfDewi, job.id, "cancellation");

  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 12_000 });
  await expect(status(page)).toHaveText("Dibatalkan");
  await expect(returnButton(page)).toBeVisible();
});

test("the page shows that another person returned and cancelled the motorcycle again", async ({
  page,
  phoneOfDewi,
}) => {
  const job = await addJob(phoneOfDewi, "D8612KB");
  await changeJob(phoneOfDewi, job.id, "cancellation");
  await openJob(page, job.id);
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await changeJob(phoneOfDewi, job.id, "return");
  await changeJob(phoneOfDewi, job.id, "cancellation");

  await expect(page.getByRole("listitem")).toHaveCount(4, { timeout: 12_000 });
  await returnButton(page).click();
  await expect(status(page)).toHaveText("Menunggu");
  await changeJob(phoneOfDewi, job.id, "cancellation");
});

test("the list and the pages of a closed motorcycle are easy to read and to tap", async ({
  page,
  phoneOfDewi,
  phoneOfWulan,
}) => {
  const mechanic = await addPerson(phoneOfWulan);
  const job = await addJob(phoneOfDewi, "WWWWWWWWWWWW", mechanic);
  await page.setViewportSize({ width: 360, height: 640 });
  await openJob(page, job.id);
  await button(page, "Batalkan").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);
  await page.getByRole("dialog").getByRole("button", { name: "Ya, batalkan" }).click();
  await expect(returnButton(page)).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  await endAccess(phoneOfWulan, mechanic, "remove");
  await returnButton(page).click();
  await expect(page.getByRole("combobox")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  await page.goto("/#/");
  await expect(list(page)).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);
});
