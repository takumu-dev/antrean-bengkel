import { expect, test, type Page } from "@playwright/test";

const waiting = { id: 1, plate: "B1234XYZ", status: "waiting" };
const inRepair = { ...waiting, status: "in_repair" };

function job(page: Page) {
  return page.getByRole("article", { name: "B 1234 XYZ" });
}

async function setVisibility(page: Page, state: "hidden" | "visible"): Promise<void> {
  await page.evaluate((newState) => {
    Object.defineProperty(document, "visibilityState", { value: newState, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

test("a page that is not visible asks for nothing, and asks at once when it is visible again", async ({
  page,
}) => {
  let requests = 0;
  await page.route("/api/jobs", async (route) => {
    requests += 1;
    await route.fulfill({ json: { jobs: [requests === 1 ? waiting : inRepair] } });
  });
  await page.clock.install();
  await page.goto("/");
  await expect(job(page)).toContainText("Menunggu");

  await setVisibility(page, "hidden");
  await page.clock.runFor(60_000);
  expect(requests).toBe(1);

  await setVisibility(page, "visible");
  await expect(job(page)).toContainText("Dikerjakan");
  expect(requests).toBe(2);
});

test("the page keeps the last data when an update fails, and tries again", async ({ page }) => {
  const answers = ["waiting", "failure", "wrong", "in_repair"];
  await page.route("/api/jobs", async (route) => {
    const answer = answers.shift();
    if (answer === "failure") await route.abort();
    else if (answer === "wrong")
      await route.fulfill({ json: { jobs: [{ ...waiting, status: "sold" }] } });
    else await route.fulfill({ json: { jobs: [{ ...waiting, status: answer }] } });
  });
  await page.clock.install();
  await page.goto("/");
  await expect(job(page)).toContainText("Menunggu");

  await page.clock.runFor(10_000);
  await expect.poll(() => answers.length).toBe(2);
  await expect(job(page)).toContainText("Menunggu");
  await page.clock.runFor(10_000);
  await expect.poll(() => answers.length).toBe(1);
  await expect(job(page)).toContainText("Menunggu");

  await page.clock.runFor(10_000);
  await expect(job(page)).toContainText("Dikerjakan");
});

test("the page says when a change is not saved, until a change is saved", async ({ page }) => {
  let online = false;
  await page.route("/api/jobs", (route) => route.fulfill({ json: { jobs: [waiting] } }));
  await page.route("/api/jobs/1/status", async (route) => {
    if (online) await route.fulfill({ json: inRepair });
    else await route.abort();
  });
  await page.goto("/");

  await page.getByRole("button", { name: "Mulai kerjakan" }).click();
  await expect(page.getByRole("alert")).toHaveText("Perubahan tidak tersimpan. Coba lagi.");
  await expect(job(page)).toContainText("Menunggu");

  online = true;
  await page.getByRole("button", { name: "Mulai kerjakan" }).click();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a late answer with old data does not replace a saved change", async ({ page }) => {
  let sendOldList: (() => void) | undefined;
  let requests = 0;
  await page.route("/api/jobs", async (route) => {
    requests += 1;
    const jobs = [requests <= 2 ? waiting : inRepair];
    if (requests === 2) {
      await new Promise<void>((resolve) => {
        sendOldList = resolve;
      });
    }
    await route.fulfill({ json: { jobs } });
  });
  await page.route("/api/jobs/1/status", (route) => route.fulfill({ json: inRepair }));
  await page.clock.install();
  await page.goto("/");
  await expect(job(page)).toContainText("Menunggu");
  await page.clock.runFor(10_000);
  await expect.poll(() => sendOldList).toBeDefined();

  await page.getByRole("button", { name: "Mulai kerjakan" }).click();
  await expect(job(page)).toContainText("Dikerjakan");
  const oldAnswer = page.waitForResponse("/api/jobs");
  sendOldList?.();
  await (await oldAnswer).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));

  await expect(job(page)).toContainText("Dikerjakan");
});

test("an answer that takes longer than the time between two updates still shows", async ({
  page,
}) => {
  let sendSecondList: (() => void) | undefined;
  let requests = 0;
  await page.route("/api/jobs", async (route) => {
    requests += 1;
    if (requests === 3) return;
    if (requests === 2) {
      await new Promise<void>((resolve) => {
        sendSecondList = resolve;
      });
      await route.fulfill({ json: { jobs: [inRepair] } });
    } else {
      await route.fulfill({ json: { jobs: [waiting] } });
    }
  });
  await page.clock.install();
  await page.goto("/");
  await expect(job(page)).toContainText("Menunggu");
  await page.clock.runFor(20_000);
  await expect.poll(() => requests).toBe(3);

  sendSecondList?.();

  await expect(job(page)).toContainText("Dikerjakan");
});

test("a saved change shows at once, also when the next update fails", async ({ page }) => {
  let requests = 0;
  await page.route("/api/jobs", async (route) => {
    requests += 1;
    if (requests === 1) await route.fulfill({ json: { jobs: [waiting] } });
    else await route.abort();
  });
  await page.route("/api/jobs/1/status", (route) => route.fulfill({ json: inRepair }));
  await page.goto("/");

  await page.getByRole("button", { name: "Mulai kerjakan" }).click();

  await expect(job(page)).toContainText("Dikerjakan");
});

test("a late update does not replace a newer update", async ({ page }) => {
  let sendOldList: (() => void) | undefined;
  let requests = 0;
  await page.route("/api/jobs", async (route) => {
    requests += 1;
    const jobs = [requests <= 2 ? waiting : inRepair];
    if (requests === 2) {
      await new Promise<void>((resolve) => {
        sendOldList = resolve;
      });
    }
    await route.fulfill({ json: { jobs } });
  });
  await page.clock.install();
  await page.goto("/");
  await expect(job(page)).toContainText("Menunggu");
  await page.clock.runFor(20_000);
  await expect(job(page)).toContainText("Dikerjakan");

  const oldAnswer = page.waitForResponse("/api/jobs");
  sendOldList?.();
  await (await oldAnswer).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));

  await expect(job(page)).toContainText("Dikerjakan");
});
