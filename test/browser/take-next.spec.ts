import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import type { QueueJob, TakeNextRequest } from "../../src/shared/job.ts";
import { formatPlate } from "../../src/shared/plate.ts";
import { jobsToTake, numberInFront } from "../../src/shared/queue-rules.ts";
import { findProblems } from "./find-problems.ts";

const agus = { id: 3, name: "Agus" };
const joko = { id: 4, name: "Joko" };
const rian = { id: 5, name: "Rian" };

function waiting(id: number, plate: string, namedMechanic: QueueJob["namedMechanic"] = null) {
  const job: QueueJob = {
    id,
    plate,
    customerName: "Bu Tuti",
    problem: "Ganti oli",
    status: "waiting",
    namedMechanic,
    repairMechanic: null,
  };
  return job;
}

function takenBy(mechanic: typeof agus, job: QueueJob): QueueJob {
  return { ...job, status: "in_repair", repairMechanic: mechanic };
}

function takeButton(page: Page) {
  return page.getByRole("button", { name: "Kerjakan motor berikutnya" });
}

function myJob(page: Page, plate: string) {
  return page.getByRole("article", { name: plate });
}

async function openMyWork(page: Page, person = "Agus · Mekanik"): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Coba sebagai").selectOption(person);
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pekerjaan saya" })).toBeVisible();
}

/** A finger does not wait until a button is ready. */
async function tap(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox();
  if (box === null) throw new Error("There is nothing to tap");
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function readJobs(request: APIRequestContext): Promise<readonly QueueJob[]> {
  const response = await request.get("/api/jobs");
  const { jobs } = (await response.json()) as { jobs: QueueJob[] };
  return jobs;
}

/** Answers for the real server. `take` gets the requests of the button. */
async function useServer(
  page: Page,
  server: { jobs: readonly QueueJob[] },
  take: (route: Route, request: TakeNextRequest) => Promise<void>,
): Promise<void> {
  await page.route("/api/jobs", (route) => route.fulfill({ json: { jobs: server.jobs } }));
  await page.route("/api/jobs/take-next", (route) =>
    take(route, route.request().postDataJSON() as TakeNextRequest),
  );
}

// The tests with the real server share one database, so each one uses a different mechanic.

test("a job that a mechanic takes shows on a second phone in 12 seconds", async ({
  browser,
  request,
}) => {
  const jobs = await readJobs(request);
  const next = jobsToTake(agus.id, jobs)[0];
  if (next === undefined) throw new Error("No job waits");
  const later = jobs.filter(({ id, status }) => status === "waiting" && id !== next.id);
  const first = await (await browser.newContext()).newPage();
  const second = await (await browser.newContext()).newPage();
  await second.goto("/");
  await expect(second.getByRole("region", { name: /^Menunggu \(/ })).toBeVisible();
  await openMyWork(first);

  await takeButton(first).click();

  await expect(myJob(first, formatPlate(next.plate))).toContainText("Dikerjakan");
  const inRepair = second.getByRole("region", { name: /^Dikerjakan \(/ }).getByRole("article");
  await expect(inRepair.filter({ hasText: formatPlate(next.plate) })).toContainText(
    "Mekanik: Agus",
    { timeout: 12_000 },
  );
  // The numbers in front of the other jobs are correct without this job.
  await expect(
    second.getByRole("region", { name: /^Menunggu \(/ }).getByRole("article"),
  ).toContainText(
    later.map((job) => {
      const count = numberInFront(job, later) ?? 0;
      return count === 0 ? "Tidak ada motor di depan" : `${count.toString()} motor di depan`;
    }),
  );
});

test("two fast taps take one job, and the second tap does not answer the question", async ({
  page,
  request,
}) => {
  async function countJobs(): Promise<number> {
    const jobs = await readJobs(request);
    return jobs.filter(({ repairMechanic }) => repairMechanic?.id === rian.id).length;
  }
  await openMyWork(page, "Rian · Mekanik, Meja depan");
  let requests = 0;
  page.on("request", (sent) => {
    if (sent.url().endsWith("/api/jobs/take-next")) requests += 1;
  });
  const question = page.getByRole("dialog");
  const yes = question.getByRole("button", { name: "Ya, kerjakan" });
  // Only this test moves the time of the page, so that a slow computer changes nothing.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));

  await tap(page, takeButton(page));
  await tap(page, page.getByRole("button", { name: /Menyimpan|Kerjakan motor berikutnya/ }));
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.clock.runFor(900);
  await tap(page, takeButton(page));
  await page.clock.runFor(99);
  expect(await countJobs()).toBe(1);
  expect(requests).toBe(1);
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.clock.runFor(1);
  await tap(page, takeButton(page));
  // The page opens the question in its next frame, so its time must go on.
  await expect(page.locator("dialog")).toBeAttached();
  await page.clock.runFor(100);
  await expect(yes).toBeVisible();
  await tap(page, yes);
  await page.clock.runFor(800);
  await tap(page, yes);
  await expect(question).toBeVisible();
  expect(await countJobs()).toBe(1);

  await page.clock.runFor(200);
  await tap(page, yes);
  await expect(page.getByRole("article")).toHaveCount(2);
  expect(await countJobs()).toBe(2);
});

test("the page ignores the second tap also after the question is closed", async ({ page }) => {
  const own = takenBy(agus, waiting(1, "B1234XYZ"));
  let requests = 0;
  await useServer(page, { jobs: [own, waiting(2, "AE3365JM")] }, async (route) => {
    requests += 1;
    await route.fulfill({ status: 409, json: { error: "has_job_in_repair", job: own } });
  });
  await openMyWork(page);
  await takeButton(page).click();
  const question = page.getByRole("dialog");
  await expect(question).toContainText("B 1234 XYZ masih Anda kerjakan. Yakin");
  await question.getByRole("button", { name: "Batal" }).click();
  await expect(question).toBeHidden();

  await tap(page, takeButton(page));
  await expect(page.locator("html")).not.toHaveClass(/ignores-taps/);

  expect(requests).toBe(1);
  await expect(question).toBeHidden();
});

test("a mechanic whose list is old sees that no job waits, and how many wait for others", async ({
  page,
}) => {
  const server = { jobs: [waiting(1, "B1234XYZ"), waiting(2, "AE3365JM", joko)] };
  await useServer(page, server, async (route) => {
    // No later update brings the new list.
    await page.route("/api/jobs", (update) => update.abort());
    const jobs = [
      takenBy(rian, waiting(1, "B1234XYZ")),
      waiting(2, "AE3365JM", joko),
      waiting(3, "B5739UZH", joko),
    ];
    await route.fulfill({ status: 409, json: { error: "no_job_waits", jobs } });
  });
  await openMyWork(page);
  await expect(page.getByText("1 motor menunggu untuk Anda")).toBeVisible();

  await takeButton(page).click();

  await expect(
    page.getByText("Tidak ada motor yang menunggu untuk Anda. 2 motor menunggu mekanik lain."),
  ).toBeVisible();
  await expect(takeButton(page)).toBeHidden();
  await expect(page.getByText("Anda belum mengerjakan motor.")).toBeVisible();
});

test("an older list that comes late does not replace the list of the answer", async ({ page }) => {
  const old = [waiting(1, "B1234XYZ")];
  await useServer(page, { jobs: old }, (route) =>
    route.fulfill({ status: 409, json: { error: "no_job_waits", jobs: [] } }),
  );
  await page.clock.install();
  await openMyWork(page);
  let lateUpdate: Route | undefined;
  await page.route("/api/jobs", (route) => {
    lateUpdate = route;
  });
  await page.clock.runFor(10_000);
  await expect.poll(() => lateUpdate).toBeDefined();
  await takeButton(page).click();
  const nothingWaits = page.getByText("Tidak ada motor yang menunggu untuk Anda.");
  await expect(nothingWaits).toBeVisible();

  const answered = page.waitForResponse("/api/jobs");
  await lateUpdate?.fulfill({ json: { jobs: old } });
  await (await answered).finished();
  await page.clock.runFor(100);

  await expect(nothingWaits).toBeVisible();
  await expect(takeButton(page)).toBeHidden();
});

test("a taken job shows at once, also when the next update fails", async ({ page }) => {
  const job = waiting(1, "B1234XYZ");
  await useServer(page, { jobs: [job] }, async (route) => {
    await page.route("/api/jobs", (update) => update.abort());
    await route.fulfill({ json: takenBy(agus, job) });
  });
  await openMyWork(page);

  await takeButton(page).click();

  await expect(myJob(page, "B 1234 XYZ")).toBeVisible();
  // The buttons for the status are not ready.
  await expect(myJob(page, "B 1234 XYZ").getByRole("button")).toHaveCount(0);
});

test("without a connection the app says that nothing is saved, and tries the same request again", async ({
  page,
}) => {
  const job = waiting(1, "B1234XYZ");
  const server: { jobs: readonly QueueJob[] } = { jobs: [job, waiting(2, "AE3365JM")] };
  const requests: TakeNextRequest[] = [];
  await useServer(page, server, async (route, request) => {
    requests.push(request);
    if (requests.length === 1) {
      await route.abort();
      return;
    }
    server.jobs = [takenBy(agus, job), waiting(2, "AE3365JM")];
    await route.fulfill({ json: takenBy(agus, job) });
  });
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
  );

  await takeButton(page).click();

  await expect(myJob(page, "B 1234 XYZ")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
});

test("after a lost answer, the job comes with an update, and the next tap is a new request", async ({
  page,
}) => {
  const job = waiting(1, "B1234XYZ");
  const server: { jobs: readonly QueueJob[] } = { jobs: [job, waiting(2, "AE3365JM")] };
  const requests: TakeNextRequest[] = [];
  await useServer(page, server, async (route, request) => {
    requests.push(request);
    await route.abort();
  });
  await page.clock.install();
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("alert")).toBeVisible();

  server.jobs = [takenBy(agus, job), waiting(2, "AE3365JM")];
  await page.clock.runFor(10_000);

  await expect(myJob(page, "B 1234 XYZ")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
  await takeButton(page).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.requestNumber).not.toBe(requests[0]?.requestNumber);
});

test("the answer to the question keeps the request number, and a new tap has a new number", async ({
  page,
}) => {
  const first = takenBy(agus, waiting(1, "B1234XYZ"));
  const second = waiting(2, "AE3365JM");
  const server: { jobs: readonly QueueJob[] } = { jobs: [first, second, waiting(3, "AG5540YV")] };
  const requests: TakeNextRequest[] = [];
  await useServer(page, server, async (route, request) => {
    requests.push(request);
    if (request.acceptsOneMore) {
      server.jobs = [first, takenBy(agus, second), waiting(3, "AG5540YV")];
      await route.fulfill({ json: takenBy(agus, second) });
    } else await route.fulfill({ status: 409, json: { error: "has_job_in_repair", job: first } });
  });
  await openMyWork(page);
  await takeButton(page).click();
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();
  await expect(myJob(page, "AE 3365 JM")).toBeVisible();
  await takeButton(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  expect(requests.map(({ acceptsOneMore }) => acceptsOneMore)).toEqual([false, true, false]);
  expect(requests[1]?.requestNumber).toBe(requests[0]?.requestNumber);
  expect(requests[2]?.requestNumber).not.toBe(requests[0]?.requestNumber);
});

test("a mechanic who goes to a different screen during a save sees the failure", async ({
  page,
}) => {
  let taken: Route | undefined;
  await useServer(page, { jobs: [waiting(1, "B1234XYZ")] }, (route) => {
    taken = route;
    return Promise.resolve();
  });
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("button", { name: "Menyimpan…" })).toBeDisabled();
  await expect(page.getByLabel("Coba sebagai")).toBeDisabled();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("button", { name: "Menyimpan…" })).toBeVisible();

  await taken?.abort();

  await expect(page.getByText("Belum tersimpan")).toBeVisible();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
});

test("the queue shows the mechanics, and the number in front uses the named mechanic", async ({
  page,
}) => {
  const jobs = [
    takenBy(rian, waiting(1, "B1234XYZ")),
    waiting(2, "AE3365JM", joko),
    waiting(3, "AG5540YV"),
    waiting(4, "L6124OPA", agus),
  ];
  await page.route("/api/jobs", (route) => route.fulfill({ json: { jobs } }));
  await page.goto("/");

  await expect(page.getByRole("article")).toContainText([
    "Ganti oli · Mekanik: Rian",
    "Tidak ada motor di depan · Untuk Joko",
    "Tidak ada motor di depan",
    "1 motor di depan · Untuk Agus",
  ]);
});

test("only a mechanic has the screen with the button", async ({ page }) => {
  await page.goto("/#/my-work");
  await expect(page.getByLabel("Coba sebagai")).toContainText("Wulan");
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pekerjaan saya" })).toBeHidden();

  await page.getByLabel("Coba sebagai").selectOption("Joko · Mekanik");
  await expect(page.getByRole("heading", { level: 1, name: "Pekerjaan saya" })).toBeVisible();
});

test("all states of the screen are easy to read and to tap on a small phone", async ({ page }) => {
  const own = takenBy(agus, waiting(1, "B1234XYZ"));
  const server: { jobs: readonly QueueJob[] } = { jobs: [own, waiting(2, "WW8888WWW")] };
  let isLost = false;
  await useServer(page, server, async (route) => {
    if (isLost) await route.abort();
    else await route.fulfill({ status: 409, json: { error: "has_job_in_repair", job: own } });
  });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.install();
  await openMyWork(page);
  await expect(takeButton(page)).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  await takeButton(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  isLost = true;
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();
  await expect(page.getByText("Belum tersimpan")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  // The message about the connection must not cover the links to the screens.
  await page.unroute("/api/jobs");
  await page.route("/api/jobs", (route) => route.abort());
  await page.clock.runFor(20_000);
  const message = await page.getByText("Koneksi terputus").boundingBox();
  const links = await page.getByRole("navigation").boundingBox();
  expect(message).not.toBeNull();
  expect((message?.y ?? 0) + (message?.height ?? 0)).toBeLessThanOrEqual((links?.y ?? 0) + 1);
  expect((links?.y ?? 0) + (links?.height ?? 0)).toBeLessThanOrEqual(641);
});
