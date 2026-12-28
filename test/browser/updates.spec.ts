import { expect, type Page } from "@playwright/test";
import { signIn, test } from "./phone.ts";

const waiting = {
  id: 1,
  plate: "B1234XYZ",
  customerName: "Pak Yanto",
  problem: "Servis rutin",
  status: "waiting",
  namedMechanic: null,
  repairMechanic: null,
  version: 1,
};
const inRepair = {
  ...waiting,
  status: "in_repair",
  repairMechanic: { id: 3, name: "Agus" },
};
const newJob = { ...waiting, id: 2, plate: "D1234ABC" };

function group(page: Page, status: string) {
  return page.getByRole("region", { name: `${status} (1)`, exact: true });
}

function connectionLost(page: Page) {
  return page.getByRole("alert").filter({ hasText: "Koneksi terputus" });
}

async function setVisibility(page: Page, state: "hidden" | "visible"): Promise<void> {
  await page.evaluate((newState) => {
    Object.defineProperty(document, "visibilityState", { value: newState, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

/** Lets the page show the answers that it has. */
async function waitForScreen(page: Page): Promise<void> {
  await page.evaluate(() => new Promise(requestAnimationFrame));
}

test.beforeEach(async ({ page }) => {
  await signIn(page, "Dewi");
});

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
  await expect(group(page, "Menunggu")).toContainText("B 1234 XYZ");

  await setVisibility(page, "hidden");
  await page.clock.runFor(60_000);
  expect(requests).toBe(1);

  await setVisibility(page, "visible");
  await expect(group(page, "Dikerjakan")).toContainText("B 1234 XYZ");
  expect(requests).toBe(2);
});

test("one failed update shows nothing, and two show the time of the last update", async ({
  page,
}) => {
  const answers = ["good", "failure", "good", "failure", "wrong", "good"];
  await page.route("/api/jobs", async (route) => {
    const answer = answers.shift();
    if (answer === "failure") await route.abort();
    else if (answer === "wrong") {
      await route.fulfill({ json: { jobs: [{ ...waiting, status: "sold" }] } });
    } else await route.fulfill({ json: { jobs: [waiting] } });
  });
  async function goToAnswer(number: number): Promise<void> {
    await page.clock.runFor(10_000);
    await expect.poll(() => answers.length).toBe(6 - number);
    await waitForScreen(page);
  }
  // 14:30:00 in the time zone of the shop.
  await page.clock.install({ time: new Date("2026-12-16T07:30:00Z") });
  await page.goto("/");
  await expect(group(page, "Menunggu")).toContainText("B 1234 XYZ");

  await goToAnswer(2);
  await expect(connectionLost(page)).toBeHidden();
  await goToAnswer(3);
  await goToAnswer(4);
  await expect(connectionLost(page)).toBeHidden();

  await goToAnswer(5);
  await expect(connectionLost(page)).toContainText("16 Des 2026, 14.30");
  await expect(connectionLost(page)).toBeInViewport({ ratio: 1 });
  await expect(group(page, "Menunggu")).toContainText("B 1234 XYZ");

  await goToAnswer(6);
  await expect(connectionLost(page)).toBeHidden();
});

test("a page that never got the queue says that the connection is lost", async ({ page }) => {
  await page.route("/api/jobs", (route) => route.abort());
  await page.clock.install();
  await page.goto("/");
  // Before the answer about the sign-in, the page shows the same text.
  await expect(page.getByRole("button", { name: "Keluar" })).toBeVisible();
  await expect(page.getByText("Memuat antrean")).toBeVisible();

  await page.clock.runFor(10_000);

  await expect(connectionLost(page)).toBeVisible();
  await expect(page.getByText("Memuat antrean")).toBeHidden();
});

async function addNewJob(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Tambah motor" }).click();
  await page.getByLabel("Nomor plat").fill("D 1234 ABC");
  await page.getByLabel("Nama pelanggan").fill("Bu Tuti");
  await page.getByLabel("Keluhan").fill("Ganti oli");
  await page.getByRole("button", { name: "Tambah motor" }).click();
}

test("a late answer with an old list does not remove a new job", async ({ page }) => {
  let sendOldList: (() => void) | undefined;
  let updates = 0;
  await page.route("/api/jobs", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 201, json: newJob });
      return;
    }
    updates += 1;
    if (updates > 2) {
      await route.abort();
      return;
    }
    if (updates === 2) {
      await new Promise<void>((resolve) => {
        sendOldList = resolve;
      });
    }
    await route.fulfill({ json: { jobs: [waiting] } });
  });
  await page.clock.install();
  await page.goto("/");
  await expect(group(page, "Menunggu")).toContainText("B 1234 XYZ");
  await page.clock.runFor(10_000);
  await expect.poll(() => sendOldList).toBeDefined();

  await addNewJob(page);
  await expect(page.getByText("D 1234 ABC", { exact: true })).toBeVisible();
  const oldAnswer = page.waitForResponse("/api/jobs");
  sendOldList?.();
  await (await oldAnswer).finished();
  await waitForScreen(page);

  await expect(page.getByText("D 1234 ABC", { exact: true })).toBeVisible();
});

test("a new job shows at once, also when the next update fails", async ({ page }) => {
  let updates = 0;
  await page.route("/api/jobs", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 201, json: newJob });
      return;
    }
    updates += 1;
    if (updates === 1) await route.fulfill({ json: { jobs: [waiting] } });
    else await route.abort();
  });
  await page.goto("/");

  await addNewJob(page);

  await expect(page.getByRole("region", { name: "Menunggu (2)" })).toContainText("D 1234 ABC");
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
  await expect(group(page, "Menunggu")).toBeVisible();
  await page.clock.runFor(20_000);
  await expect.poll(() => requests).toBe(3);

  sendSecondList?.();

  await expect(group(page, "Dikerjakan")).toBeVisible();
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
  await expect(group(page, "Menunggu")).toBeVisible();
  await page.clock.runFor(20_000);
  await expect(group(page, "Dikerjakan")).toBeVisible();

  const oldAnswer = page.waitForResponse("/api/jobs");
  sendOldList?.();
  await (await oldAnswer).finished();
  await waitForScreen(page);

  await expect(group(page, "Dikerjakan")).toBeVisible();
});
