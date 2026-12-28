import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { findProblems } from "./find-problems.ts";
import { tap } from "./tap.ts";

const waitingGroup = /^Menunggu \(\d+\)$/;

function waitingCards(page: Page) {
  return page.getByRole("region", { name: waitingGroup }).getByRole("link");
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
  return (await response.text()).split(`"plate":"${plate}"`).length - 1;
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

test("the widest plate fits in the form on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openForm(page);
  await fillForm(page, "WWWWWWWWWWWW");

  const hiddenWidth = await page
    .getByLabel("Nomor plat")
    .evaluate((input) => input.scrollWidth - input.clientWidth);

  expect(hiddenWidth).toBe(0);
});

test("a plate with an open job gives a question, and the front desk can continue", async ({
  page,
  request,
}) => {
  await openForm(page);
  await fillForm(page, "F 1234 AA");
  await formButton(page).click();
  await expect(card(page, "F 1234 AA")).toBeVisible();

  await openForm(page);
  await fillForm(page, "f 1234 aa");
  await formButton(page).click();

  const question = page.getByRole("dialog");
  await expect(question).not.toContainText("data pertama");
  await expect(question).toContainText('F 1234 AA sudah ada di antrean dengan status "Menunggu"');
  await question.getByRole("button", { name: "Batal" }).click();
  await expect(question).toBeHidden();
  await expect(page.getByLabel("Keluhan")).toHaveValue("Ganti oli");
  expect(await countJobs(request, "F1234AA")).toBe(1);

  await formButton(page).click();
  await question.getByRole("button", { name: "Ya, tambahkan" }).click();
  await expect(card(page, "F 1234 AA")).toHaveCount(2);
});

test("the second of two fast taps does not answer the question or open the form again", async ({
  page,
  request,
}) => {
  await openForm(page);
  await fillForm(page, "F 9292 AA");
  // Only this test moves the time of the page, so that a slow computer changes nothing.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await formButton(page).click();
  await expect(card(page, "F 9292 AA")).toBeVisible();
  const addLink = page.getByRole("link", { name: "Tambah motor" });
  await page.clock.runFor(900);
  await tap(addLink);
  await page.clock.runFor(100);
  await expect(page).toHaveURL(/#\/$/);
  await tap(addLink);
  await expect(page).toHaveURL(/#\/add$/);

  await fillForm(page, "F 9292 AA");
  await formButton(page).click();
  // The page opens the question in its next frame, so its time must go on.
  await expect(page.locator("dialog")).toBeAttached();
  await page.clock.runFor(100);
  const yes = page.getByRole("dialog").getByRole("button", { name: "Ya, tambahkan" });
  await expect(yes).toBeVisible();
  await page.clock.runFor(800);
  await tap(yes);
  await page.clock.runFor(200);
  await expect(yes).toBeVisible();
  expect(await countJobs(request, "F9292AA")).toBe(1);
  await tap(yes);
  await expect(card(page, "F 9292 AA")).toHaveCount(2);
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

const firstTextIsSaved = "Motor ini sudah tersimpan dengan data pertama. Periksa lagi datanya.";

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
  await expect(page.getByRole("dialog")).toContainText(firstTextIsSaved);
});

test("a changed name after a lost answer gives a message that the first text is saved", async ({
  page,
  request,
}) => {
  await openForm(page);
  await page.clock.install();
  await fillForm(page, "F 3333 EE");
  await loseNextAnswer(page);
  await formButton(page).click();
  await expect(page.getByRole("alert")).toContainText("belum tersimpan");

  await page.getByLabel("Nama pelanggan").fill("Bu Wati");
  await formButton(page).click();

  await expect(page.getByRole("dialog")).toContainText(firstTextIsSaved);
  await page.getByRole("button", { name: "Batal" }).click();
  await expect(page.getByLabel("Nama pelanggan")).toHaveValue("Bu Wati");
  expect(await countJobs(request, "F3333EE")).toBe(1);
});

test("a changed plate after a lost answer makes no second job, because the app asks first", async ({
  page,
  request,
}) => {
  await openForm(page);
  await page.clock.install();
  await fillForm(page, "F 3333 CC");
  await loseNextAnswer(page);
  await formButton(page).click();
  await expect(page.getByRole("alert")).toContainText("belum tersimpan");

  await page.getByLabel("Nomor plat").fill("F 3333 CD");
  await formButton(page).click();

  await expect(page.getByRole("dialog")).toContainText("F 3333 CC sudah ada di antrean");
  await expect(page.getByRole("dialog")).toContainText(firstTextIsSaved);
  expect(await countJobs(request, "F3333CC")).toBe(1);
  expect(await countJobs(request, "F3333CD")).toBe(0);
});

test("after a lost answer and a reload, the app asks before it adds the plate again", async ({
  page,
  request,
}) => {
  await openForm(page);
  await page.clock.install();
  await fillForm(page, "F 3333 DD");
  await loseNextAnswer(page);
  await formButton(page).click();
  await expect(page.getByText("belum tersimpan")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Nomor plat")).toHaveValue("");
  await fillForm(page, "F 3333 DD");
  await formButton(page).click();

  await expect(page.getByRole("dialog")).toContainText("F 3333 DD sudah ada di antrean");
  expect(await countJobs(request, "F3333DD")).toBe(1);
});

test("the first text again after a lost answer and a changed text makes no second job", async ({
  page,
  request,
}) => {
  await openForm(page);
  await page.clock.install();
  await fillForm(page, "F 3333 BB");
  await loseNextAnswer(page);
  await formButton(page).click();
  await expect(page.getByRole("alert")).toContainText("belum tersimpan");
  await page.getByLabel("Keluhan").fill("Ganti ban");
  await formButton(page).click();
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();

  await page.getByLabel("Keluhan").fill("Ganti oli");
  await formButton(page).click();

  await expect(card(page, "F 3333 BB")).toHaveCount(1);
  expect(await countJobs(request, "F3333BB")).toBe(1);
});

/** Holds the request with a new job, until the test continues or aborts it. */
async function saveSlowly(page: Page): Promise<Route> {
  const request = new Promise<Route>((resolve) => {
    void page.route("/api/jobs", async (route) => {
      if (route.request().method() === "POST") resolve(route);
      else await route.continue();
    });
  });
  await formButton(page).click();
  return request;
}

function savingButton(page: Page) {
  return page.getByRole("button", { name: "Menyimpan…" });
}

test("a person who goes back during a save sees that the job is not saved", async ({ page }) => {
  await openForm(page);
  await fillForm(page, "F 5555 BB");
  const request = await saveSlowly(page);
  await expect(page.getByRole("button", { name: "Kembali" })).toBeDisabled();
  await page.goBack();
  await expect(savingButton(page)).toBeVisible();

  await request.abort();

  await expect(page.getByText("belum tersimpan")).toBeVisible();
  await expect(page.getByLabel("Nomor plat")).toHaveValue("F 5555 BB");
  await expect(page.getByLabel("Keluhan")).toHaveValue("Ganti oli");
  await page.getByRole("button", { name: "Kembali" }).click();
  await expect(waitingCards(page).first()).toBeVisible();
});

test("a person who goes back during a save sees the queue after the job is saved", async ({
  page,
}) => {
  await openForm(page);
  await fillForm(page, "F 5555 CC");
  const request = await saveSlowly(page);
  await page.goBack();
  await expect(savingButton(page)).toBeVisible();

  await request.continue();

  await expect(page.getByRole("status")).toHaveText("F 5555 CC sudah tersimpan.");
  await expect(card(page, "F 5555 CC")).toBeVisible();
});

test("the text and the person cannot change while the app saves", async ({ page }) => {
  await openForm(page);
  await fillForm(page, "F 5555 DD");
  await saveSlowly(page);

  await expect(savingButton(page)).toBeDisabled();
  for (const label of ["Nomor plat", "Nama pelanggan", "Keluhan"]) {
    await expect(page.getByLabel(label)).not.toBeEditable();
  }
  await expect(page.getByLabel("Coba sebagai")).toBeDisabled();
});

test("the message about the saved job goes away after 10 seconds", async ({ page }) => {
  await openForm(page);
  await page.clock.install();
  await fillForm(page, "F 5555 EE");
  await formButton(page).click();
  await expect(page.getByRole("status")).toBeVisible();

  await page.clock.runFor(10_000);

  await expect(page.getByRole("status")).toBeHidden();
  await expect(card(page, "F 5555 EE")).toBeVisible();
});

test("the app asks for the staff again after a failure", async ({ page }) => {
  await page.route("/api/sample-staff", (route) => route.abort(), { times: 1 });
  await page.clock.install();
  await page.goto("/");
  await expect(waitingCards(page).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Tambah motor" })).toBeHidden();

  await page.clock.runFor(10_000);

  await expect(page.getByRole("link", { name: "Tambah motor" })).toBeVisible();
});

test("a late failure of the staff list does not close the form", async ({ page }) => {
  const requests: Route[] = [];
  await page.route("/api/sample-staff", (route) => {
    requests.push(route);
  });
  await page.clock.install();
  await page.goto("/");
  await expect.poll(() => requests.length).toBe(1);
  await page.clock.runFor(10_000);
  await expect.poll(() => requests.length).toBe(2);
  const [first, second] = requests;
  await first?.continue();
  await page.getByRole("link", { name: "Tambah motor" }).click();
  await fillForm(page, "F 5555 FF");

  const failure = page.waitForEvent("requestfailed");
  await second?.abort();
  await failure;
  await page.evaluate(() => new Promise(requestAnimationFrame));

  await expect(page.getByLabel("Keluhan")).toHaveValue("Ganti oli");
});

test("two fast taps on the button make one job", async ({ page, request }) => {
  await openForm(page);
  await fillForm(page, "F 4444 AA");
  await formButton(page).dblclick();

  await expect(card(page, "F 4444 AA")).toHaveCount(1);
  expect(await countJobs(request, "F4444AA")).toBe(1);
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

test("a small phone shows the whole message that the job is not saved", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openForm(page);
  // The note about an unusual plate makes the form longer.
  await fillForm(page, "9999999");
  const request = await saveSlowly(page);
  await request.abort();

  await expect(page.getByText("belum tersimpan")).toBeInViewport({ ratio: 1 });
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
