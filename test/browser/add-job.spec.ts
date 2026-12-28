import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { findProblems } from "./find-problems.ts";

const waitingGroup = /^Menunggu \(\d+\)$/;

function waitingCards(page: Page) {
  return page.getByRole("region", { name: waitingGroup }).getByRole("article");
}

function card(page: Page, plate: string) {
  return waitingCards(page).filter({ hasText: plate });
}

function formButton(page: Page) {
  return page.getByRole("button", { name: "Tambah motor" });
}

async function openForm(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Coba sebagai").selectOption("Dewi · Meja depan");
  await page.getByRole("link", { name: "Tambah motor" }).click();
}

async function fillForm(page: Page, plate: string, problem = "Ganti oli"): Promise<void> {
  await page.getByLabel("Nomor plat").fill(plate);
  await page.getByLabel("Nama pelanggan").fill("Bu Tuti");
  await page.getByLabel("Keluhan").fill(problem);
}

async function countJobs(request: APIRequestContext, plate: string): Promise<number> {
  const response = await request.get("/api/jobs");
  const { jobs } = (await response.json()) as { jobs: { plate: string }[] };
  return jobs.filter((job) => job.plate === plate).length;
}

test("a new job shows at the end of the queue on a second phone in 12 seconds", async ({
  browser,
}) => {
  const first = await (await browser.newContext()).newPage();
  const second = await (await browser.newContext()).newPage();
  await second.goto("/");
  await expect(waitingCards(second).first()).toBeVisible();
  await openForm(first);

  await fillForm(first, "d 1234-abc");
  await formButton(first).click();

  await expect(first.getByRole("status")).toHaveText("D 1234 ABC sudah tersimpan.");
  for (const page of [first, second]) {
    const newest = waitingCards(page).last();
    await expect(newest).toContainText("D 1234 ABC", { timeout: 12_000 });
    await expect(newest).toContainText("Bu Tuti");
    await expect(newest).toContainText("Ganti oli");
  }
});

test("a plate with an unusual shape gives a note, but the app saves it", async ({ page }) => {
  await openForm(page);
  await fillForm(page, "7654321");
  await expect(page.getByText("tidak seperti plat biasa")).toBeVisible();

  await formButton(page).click();

  await expect(card(page, "7654321")).toBeVisible();
});

test("a plate with an open job gives a question, and the front desk can continue", async ({
  page,
  request,
}) => {
  await openForm(page);
  await fillForm(page, "ae 3365 jm");
  await formButton(page).click();

  const question = page.getByRole("dialog");
  await expect(question).toContainText('AE 3365 JM sudah ada di antrean dengan status "Menunggu"');
  await question.getByRole("button", { name: "Batal" }).click();
  await expect(question).toBeHidden();
  await expect(page.getByLabel("Keluhan")).toHaveValue("Ganti oli");
  expect(await countJobs(request, "AE3365JM")).toBe(1);

  await formButton(page).click();
  await question.getByRole("button", { name: "Ya, tambahkan" }).click();
  await expect(card(page, "AE 3365 JM")).toHaveCount(2);
});

test("without a connection the app says that the job is not saved, and keeps the text", async ({
  page,
}) => {
  await openForm(page);
  await fillForm(page, "F 1111 AA");
  await page.route("/api/jobs", (route) => route.abort());
  await formButton(page).click();

  await expect(page.getByRole("alert").filter({ hasText: "belum tersimpan" })).toBeVisible();
  await expect(page.getByLabel("Nomor plat")).toHaveValue("F 1111 AA");
  await expect(page.getByLabel("Nama pelanggan")).toHaveValue("Bu Tuti");
  await expect(page.getByLabel("Keluhan")).toHaveValue("Ganti oli");

  await page.unroute("/api/jobs");
  await formButton(page).click();
  await expect(card(page, "F 1111 AA")).toBeVisible();
});

/** The server saves the job, but the phone does not get the answer. */
async function loseNextAnswer(page: Page): Promise<void> {
  await page.route(
    "/api/jobs",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
}

test("a second try after a lost answer makes no second job", async ({ page, request }) => {
  await openForm(page);
  await page.clock.install();
  await fillForm(page, "F 2222 AA");
  await loseNextAnswer(page);
  await formButton(page).click();
  await expect(page.getByRole("alert")).toContainText("belum tersimpan");

  await formButton(page).click();

  await expect(card(page, "F 2222 AA")).toHaveCount(1);
  expect(await countJobs(request, "F2222AA")).toBe(1);
});

test("a changed text after a lost answer is a new job, so the app asks first", async ({ page }) => {
  await openForm(page);
  await page.clock.install();
  await fillForm(page, "F 3333 AA");
  await loseNextAnswer(page);
  await formButton(page).click();
  await expect(page.getByRole("alert")).toContainText("belum tersimpan");

  await page.getByLabel("Keluhan").fill("Ganti ban");
  await formButton(page).click();

  await expect(page.getByRole("dialog")).toContainText("F 3333 AA sudah ada di antrean");
});

test("two fast taps on the button make one job", async ({ page, request }) => {
  await openForm(page);
  await fillForm(page, "F 4444 AA");
  await formButton(page).dblclick();

  await expect(card(page, "F 4444 AA")).toHaveCount(1);
  expect(await countJobs(request, "F4444AA")).toBe(1);
});

test("the button cannot be pressed while the app saves", async ({ page }) => {
  await openForm(page);
  await fillForm(page, "F 5555 AA");
  await page.route("/api/jobs", () => undefined);
  await formButton(page).click();

  await expect(page.getByRole("button", { name: "Menyimpan…" })).toBeDisabled();
});

test("a mechanic cannot add a job, and the phone remembers who uses it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Tambah motor" })).toBeVisible();
  await page.getByLabel("Coba sebagai").selectOption("Agus · Mekanik");
  await expect(page.getByRole("link", { name: "Tambah motor" })).toBeHidden();

  await page.goto("/#/add");
  await page.reload();
  await expect(page.getByLabel("Coba sebagai")).toContainText("Agus");
  await expect(waitingCards(page).first()).toBeVisible();
  await expect(page.getByLabel("Nomor plat")).toBeHidden();
});

test("the back button of the form and of the phone go to the queue", async ({ page }) => {
  await openForm(page);
  await page.getByRole("button", { name: "Kembali" }).click();
  await expect(waitingCards(page).first()).toBeVisible();

  await openForm(page);
  await fillForm(page, "F 6666 AA");
  await formButton(page).click();
  await expect(card(page, "F 6666 AA")).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Nomor plat")).toBeHidden();
});

test("a server that does not answer counts as a failed connection", async ({ page }) => {
  await openForm(page);
  await fillForm(page, "F 7777 AA");
  await page.route("/api/jobs", () => undefined);
  await formButton(page).click();

  await expect(page.getByRole("alert").filter({ hasText: "belum tersimpan" })).toBeVisible({
    timeout: 17_000,
  });
  await expect(formButton(page)).toBeEnabled();
});

test("all states of the pages are easy to read and to tap on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.install();
  await openForm(page);
  await formButton(page).click();
  await expect(page.getByText("Wajib diisi")).toHaveCount(3);
  expect(await page.evaluate(findProblems)).toEqual([]);

  await fillForm(page, "F 8888 AA");
  await formButton(page).click();
  await expect(page.getByRole("status")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  await page.route("/api/jobs", (route) => route.abort());
  await page.clock.runFor(20_000);
  await expect(page.getByRole("alert")).toContainText("Koneksi terputus");
  await page.getByRole("link", { name: "Tambah motor" }).click();
  await fillForm(page, "F 9999 AA");
  await formButton(page).click();
  await expect(page.getByText("belum tersimpan")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);
});
