import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import type { QueueJob, TakeNextRequest } from "../../src/shared/job.ts";
import { formatPlate } from "../../src/shared/plate.ts";
import { jobsToTake, numberInFront } from "../../src/shared/queue-rules.ts";
import { readJobs } from "../../src/pages/api.ts";
import { findProblems } from "./find-problems.ts";
import { samplePin, signIn, test, type Name } from "./phone.ts";
import { stopTime, tap } from "./tap.ts";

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
    version: 1,
  };
  return job;
}

function takenBy(mechanic: typeof agus, job: QueueJob): QueueJob {
  return { ...job, status: "in_repair", repairMechanic: mechanic, version: job.version + 1 };
}

function takeButton(page: Page) {
  return page.getByRole("button", { name: "Kerjakan motor berikutnya" });
}

function myJob(page: Page, plate: string) {
  return page.getByRole("article", { name: plate });
}

async function openMyWork(page: Page, person: Name = "Agus"): Promise<void> {
  await signIn(page, person);
  await page.goto("/");
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pekerjaan saya" })).toBeVisible();
}

async function fetchJobs(request: APIRequestContext): Promise<readonly QueueJob[]> {
  const response = await request.get("/api/jobs");
  const jobs = readJobs(await response.json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

function readRequest(route: Route): TakeNextRequest {
  const body: unknown = route.request().postDataJSON();
  if (
    typeof body !== "object" ||
    body === null ||
    !("requestNumber" in body && typeof body.requestNumber === "string") ||
    !("acceptsOneMore" in body && typeof body.acceptsOneMore === "boolean")
  ) {
    throw new Error("The request is not correct");
  }
  return { requestNumber: body.requestNumber, acceptsOneMore: body.acceptsOneMore };
}

/** Answers for the real server. `take` gets the requests of the button. */
async function useServer(
  page: Page,
  server: { jobs: readonly QueueJob[] },
  take: (route: Route, request: TakeNextRequest) => Promise<void>,
): Promise<void> {
  await page.route("/api/jobs", (route) => route.fulfill({ json: { jobs: server.jobs } }));
  await page.route("/api/jobs/take-next", (route) => take(route, readRequest(route)));
}

// The tests with the real server share one database, so each one uses a different mechanic.

test("a job that a mechanic takes shows on a second phone in 12 seconds", async ({
  browser,
  phoneOfDewi,
}) => {
  const jobs = await fetchJobs(phoneOfDewi);
  const next = jobsToTake(agus.id, jobs)[0];
  if (next === undefined) throw new Error("No job waits");
  const later = jobs.filter(({ id, status }) => status === "waiting" && id !== next.id);
  const first = await (await browser.newContext()).newPage();
  const second = await (await browser.newContext()).newPage();
  await signIn(second, "Dewi");
  await second.goto("/");
  await expect(second.getByRole("region", { name: /^Menunggu \(/ })).toBeVisible();
  await openMyWork(first);

  await takeButton(first).click();

  await expect(myJob(first, formatPlate(next.plate))).toContainText("Dikerjakan");
  const inRepair = second.getByRole("region", { name: /^Dikerjakan \(/ }).getByRole("link");
  await expect(inRepair.filter({ hasText: formatPlate(next.plate) })).toContainText(
    "Mekanik: Agus",
    { timeout: 12_000 },
  );
  // The numbers in front of the other jobs are correct without this job.
  await expect(
    second.getByRole("region", { name: /^Menunggu \(/ }).getByRole("link"),
  ).toContainText(
    later.map((job) => {
      const count = numberInFront(job, later) ?? 0;
      return count === 0 ? "Tidak ada motor di depan" : `${count.toString()} motor di depan`;
    }),
  );
});

test("two fast taps take one job, and the second tap does not answer the question", async ({
  page,
  phoneOfDewi,
}) => {
  async function countJobs(): Promise<number> {
    const jobs = await fetchJobs(phoneOfDewi);
    return jobs.filter(({ repairMechanic }) => repairMechanic?.id === rian.id).length;
  }
  await openMyWork(page, "Rian");
  let requests = 0;
  page.on("request", (sent) => {
    if (sent.url().endsWith("/api/jobs/take-next")) requests += 1;
  });
  const question = page.getByRole("dialog");
  const yes = question.getByRole("button", { name: "Ya, kerjakan" });
  // Only this test moves the time of the page, so that a slow computer changes nothing.
  await page.clock.install();
  await stopTime(page);

  await tap(takeButton(page));
  await tap(page.getByRole("button", { name: /Menyimpan|Kerjakan motor berikutnya/ }));
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.clock.runFor(900);
  await tap(takeButton(page));
  await page.clock.runFor(99);
  expect(await countJobs()).toBe(1);
  expect(requests).toBe(1);
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.clock.runFor(1);
  await tap(takeButton(page));
  // The page opens the question in its next frame, so its time must go on.
  await expect(page.locator("dialog")).toBeAttached();
  await page.clock.runFor(100);
  await expect(yes).toBeVisible();
  await tap(yes);
  await page.clock.runFor(800);
  await tap(yes);
  await expect(question).toBeVisible();
  expect(await countJobs()).toBe(1);

  await page.clock.runFor(200);
  await tap(yes);
  await expect(page.getByRole("article")).toHaveCount(2);
  expect(await countJobs()).toBe(2);
});

test("the page ignores the second tap also after the question is closed", async ({ page }) => {
  const own = takenBy(agus, waiting(1, "B1234XYZ"));
  let requests = 0;
  await useServer(page, { jobs: [own, waiting(2, "AE3365JM")] }, async (route) => {
    requests += 1;
    await route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [own] } });
  });
  await page.clock.install();
  await openMyWork(page);
  await takeButton(page).click();
  const question = page.getByRole("dialog");
  await expect(question).toContainText("B 1234 XYZ masih Anda kerjakan. Yakin");
  const no = question.getByRole("button", { name: "Batal" });
  await no.click({ trial: true });
  // The page moves its time only when the test says so, so that a slow computer changes nothing.
  await stopTime(page);
  await no.click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.clock.runFor(900);
  await tap(takeButton(page));
  // The pause starts in the next frame after the question closes.
  await page.clock.runFor(200);
  expect(requests).toBe(1);

  await tap(takeButton(page));
  await expect.poll(() => requests).toBe(2);
});

test("with more jobs in repair, the question shows their number", async ({ page }) => {
  const own = [takenBy(agus, waiting(1, "B1234XYZ")), takenBy(agus, waiting(2, "AE3365JM"))];
  await useServer(page, { jobs: [...own, waiting(3, "AG5540YV")] }, (route) =>
    route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: own } }),
  );
  await openMyWork(page);
  await takeButton(page).click();

  await expect(page.getByRole("dialog")).toContainText(
    "2 motor masih Anda kerjakan. Yakin mau mengerjakan motor lain juga?",
  );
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
  await expect(myJob(page, "B 1234 XYZ").getByRole("button")).toHaveText([
    "Selesai, siap diambil",
    "Tunggu suku cadang",
  ]);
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

  // The failure does not come back when the job is no longer with this mechanic.
  await page.route("/api/jobs/1", (route) =>
    route.fulfill({ status: 404, json: { error: "unknown_job" } }),
  );
  server.jobs = [waiting(2, "AE3365JM")];
  await page.clock.runFor(10_000);
  await expect(myJob(page, "B 1234 XYZ").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("alert")).toBeHidden();
  await takeButton(page).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.requestNumber).not.toBe(requests[0]?.requestNumber);
});

test("after a lost answer, a mechanic who leaves the screen and comes back sends the same request", async ({
  page,
}) => {
  const requests: TakeNextRequest[] = [];
  await useServer(page, { jobs: [waiting(1, "B1234XYZ")] }, async (route, request) => {
    requests.push(request);
    await route.abort();
  });
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();
  await expect(page.getByRole("alert")).toContainText("Belum tersimpan");

  await takeButton(page).click();

  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]).toEqual(requests[0]);
});

test("the next person on the same phone gets no message about the failure", async ({ page }) => {
  const requests: TakeNextRequest[] = [];
  await useServer(page, { jobs: [waiting(1, "B1234XYZ")] }, async (route, request) => {
    requests.push(request);
    await route.abort();
  });
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("alert")).toBeVisible();

  await page.getByRole("button", { name: "Keluar" }).click();
  await page.getByLabel("Nama").fill("Joko");
  await page.getByLabel("PIN").fill(samplePin);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(takeButton(page)).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
  await takeButton(page).click();

  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]?.requestNumber).not.toBe(requests[0]?.requestNumber);
});

test("after a lost answer to the question, the next tap does not ask again", async ({ page }) => {
  const first = takenBy(agus, waiting(1, "B1234XYZ"));
  const second = waiting(2, "AE3365JM");
  const server: { jobs: readonly QueueJob[] } = { jobs: [first, second] };
  const requests: TakeNextRequest[] = [];
  await useServer(page, server, async (route, request) => {
    requests.push(request);
    if (!request.acceptsOneMore) {
      await route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [first] } });
    } else if (requests.length === 2) await route.abort();
    else {
      server.jobs = [first, takenBy(agus, second)];
      await route.fulfill({ json: takenBy(agus, second) });
    }
  });
  await openMyWork(page);
  await takeButton(page).click();
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();
  await expect(page.getByRole("alert")).toBeVisible();

  await takeButton(page).click();

  await expect(myJob(page, "AE 3365 JM")).toBeVisible();
  expect(requests).toHaveLength(3);
  expect(requests[2]).toEqual(requests[1]);
});

test("the message about a lost connection goes away when the server answers a tap", async ({
  page,
}) => {
  await page.clock.install();
  await useServer(page, { jobs: [waiting(1, "B1234XYZ")] }, (route) =>
    route.fulfill({ status: 409, json: { error: "no_job_waits", jobs: [] } }),
  );
  await openMyWork(page);
  await expect(takeButton(page)).toBeVisible();
  await page.route("/api/jobs", (route) => route.abort());
  const connectionLost = page.getByRole("alert").filter({ hasText: "Koneksi" });
  await page.clock.runFor(10_000);
  await page.clock.runFor(10_000);
  await expect(connectionLost).toBeVisible();

  await takeButton(page).click();

  await expect(page.getByText("Tidak ada motor yang menunggu untuk Anda.")).toBeVisible();
  await expect(connectionLost).toBeHidden();
});

test("the answer to the question says so to the server, and the next tap asks again", async ({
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
    } else
      await route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [first] } });
  });
  await openMyWork(page);
  await takeButton(page).click();
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();
  await expect(myJob(page, "AE 3365 JM")).toBeVisible();
  await takeButton(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  expect(requests.map(({ acceptsOneMore }) => acceptsOneMore)).toEqual([false, true, false]);
  expect(new Set(requests.map(({ requestNumber }) => requestNumber)).size).toBe(3);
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
  await expect(page.getByRole("button", { name: "Keluar" })).toBeDisabled();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("button", { name: "Menyimpan…" })).toBeVisible();

  await taken?.abort();

  await expect(page.getByText("Belum tersimpan")).toBeVisible();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
});

/** Agus has three jobs already. The server gives him the last one, after the question. */
async function openMyWorkWithThreeJobs(
  page: Page,
  plate = "B4444AA",
): Promise<{ readonly changes: string[] }> {
  const own = [
    takenBy(agus, waiting(1, "B1111AA")),
    { ...takenBy(agus, waiting(2, "B2222AA")), status: "waiting_for_parts" as const },
    { ...takenBy(agus, waiting(3, "B3333AA")), status: "ready" as const },
  ];
  const next = waiting(4, plate);
  const later = waiting(5, "B5555AA");
  const server: { jobs: readonly QueueJob[] } = { jobs: [...own, next, later] };
  const changes: string[] = [];
  await useServer(page, server, async (route, request) => {
    if (request.acceptsOneMore) {
      server.jobs = [...own, takenBy(agus, next), later];
      await route.fulfill({ json: takenBy(agus, next) });
    } else
      await route.fulfill({
        status: 409,
        json: { error: "has_job_in_repair", jobs: own.slice(0, 1) },
      });
  });
  await page.route(/\/api\/jobs\/\d+\/changes$/, async (route) => {
    changes.push(route.request().url());
    await route.abort();
  });
  await openMyWork(page);
  await expect(page.getByRole("article")).toHaveCount(3);
  return { changes };
}

const newJobMessage = "B 4444 AA sekarang Anda kerjakan.";

test("after a mechanic takes a job, a message shows its plate for 10 seconds", async ({ page }) => {
  await page.clock.install();
  await openMyWorkWithThreeJobs(page);

  await takeButton(page).click();
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();

  await expect(page.getByRole("status")).toHaveText(newJobMessage);
  await page.clock.runFor(10_000);
  await expect(page.getByRole("status")).toHaveCount(0);
});

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [412, 839],
] as const) {
  test(`the page moves to the card of the new job, ${width.toString()} px wide`, async ({
    page,
  }) => {
    const plate = "MMMMMMMMMMMM";
    await page.setViewportSize({ width, height });
    await openMyWorkWithThreeJobs(page, plate);
    await takeButton(page).click();
    await page.getByRole("button", { name: "Ya, kerjakan" }).click();
    await expect(page.getByRole("status")).toHaveText(`${plate} sekarang Anda kerjakan.`);
    expect(await page.evaluate(findProblems)).toEqual([]);

    // The full card is between the row at the top and the message.
    const topRow = page.getByRole("button", { name: "Keluar" });
    const end = async (part: Locator) => {
      const box = await part.boundingBox();
      return (box?.y ?? NaN) + (box?.height ?? NaN);
    };
    const newCard = myJob(page, plate);
    expect((await newCard.boundingBox())?.y).toBeGreaterThanOrEqual(await end(topRow));
    expect(await end(newCard)).toBeLessThanOrEqual(
      (await page.getByRole("status").boundingBox())?.y ?? NaN,
    );
  });
}

test("a fast second tap after the page moves to the new job changes nothing", async ({ page }) => {
  await page.clock.install();
  const { changes } = await openMyWorkWithThreeJobs(page);
  await takeButton(page).click();
  const yes = page.getByRole("button", { name: "Ya, kerjakan" });
  await yes.click({ trial: true });
  await stopTime(page);

  await yes.click();
  const done = myJob(page, "B 4444 AA").getByRole("button", { name: "Selesai, siap diambil" });
  await expect(done).toBeInViewport();
  await page.clock.runFor(900);
  await tap(done);
  await page.clock.runFor(99);
  expect(changes).toEqual([]);

  await page.clock.runFor(1);
  await tap(done);
  await expect.poll(() => changes).toHaveLength(1);
});

test("nothing moves when the message about the new job goes away", async ({ page }) => {
  await page.clock.install();
  await openMyWorkWithThreeJobs(page);
  await takeButton(page).click();
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();
  const message = page.getByRole("status");
  await expect(message).toBeVisible();
  const readPlaces = () =>
    page
      .getByRole("button")
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
  // At the end of the page, a message that takes space moves the buttons.
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  const places = await readPlaces();

  await page.clock.runFor(10_000);

  await expect(message).toHaveCount(0);
  expect(await readPlaces()).toEqual(places);
});

test("the message about the new job goes away when its status changes", async ({ page }) => {
  const job = takenBy(agus, waiting(1, "B4444AA"));
  const server: { jobs: readonly QueueJob[] } = { jobs: [waiting(1, "B4444AA")] };
  await useServer(page, server, async (route) => {
    server.jobs = [job];
    await route.fulfill({ json: job });
  });
  await page.route("/api/jobs/1/changes", async (route) => {
    const ready = { ...job, status: "ready" as const, version: 3 };
    server.jobs = [ready];
    await route.fulfill({ json: { ...ready, history: [] } });
  });
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("status")).toHaveText(newJobMessage);

  await page.getByRole("button", { name: "Selesai, siap diambil" }).click();

  await expect(myJob(page, "B 4444 AA")).toContainText("Siap diambil");
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("the message about the new job goes away when the mechanic tries to take one more", async ({
  page,
}) => {
  await openMyWorkWithThreeJobs(page);
  await takeButton(page).click();
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();
  await expect(page.getByRole("status")).toHaveText(newJobMessage);

  await page.route("/api/jobs/take-next", (route) => route.abort());
  await takeButton(page).click();

  await expect(page.getByRole("alert")).toContainText("Belum tersimpan");
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("a mechanic who leaves the screen and comes back sees no old message", async ({ page }) => {
  await openMyWorkWithThreeJobs(page);
  await takeButton(page).click();
  await page.getByRole("button", { name: "Ya, kerjakan" }).click();
  await expect(page.getByRole("status")).toHaveText(newJobMessage);

  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();

  await expect(takeButton(page)).toBeInViewport();
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("the message about the new job goes away when a different mechanic gets the job", async ({
  page,
}) => {
  const job = waiting(1, "B4444AA");
  const server: { jobs: readonly QueueJob[] } = { jobs: [job] };
  await useServer(page, server, async (route) => {
    server.jobs = [takenBy(agus, job)];
    await route.fulfill({ json: takenBy(agus, job) });
  });
  await page.clock.install();
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("status")).toHaveText(newJobMessage);

  server.jobs = [{ ...takenBy(joko, job), version: 3 }];
  // The page gets the new list when a person looks at it again.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  await expect(page.getByRole("status")).toHaveCount(0, { timeout: 2000 });
});

test("a job of a lost answer that comes on a different screen shows when the mechanic comes back", async ({
  page,
}) => {
  const own = [1, 2, 3].map((id) => takenBy(agus, waiting(id, `B${id.toString().repeat(4)}AA`)));
  const job = waiting(4, "B4444AA");
  const server: { jobs: readonly QueueJob[] } = { jobs: [...own, job] };
  await useServer(page, server, (route) => route.abort());
  await page.clock.install();
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("link", { name: "Antrean" }).click();
  server.jobs = [...own, takenBy(agus, job)];
  await page.clock.runFor(10_000);
  await expect(page.getByRole("region", { name: "Dikerjakan (4)" })).toBeVisible();
  // More time than a message stays.
  await page.clock.runFor(20_000);

  await page.getByRole("link", { name: "Pekerjaan saya" }).click();

  await expect(page.getByRole("status")).toHaveText(newJobMessage);
  await expect(
    myJob(page, "B 4444 AA").getByRole("button", { name: "Selesai, siap diambil" }),
  ).toBeInViewport();

  // This happens one time only.
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();
  await expect(myJob(page, "B 4444 AA")).toBeVisible();
  await page.clock.runFor(1000);
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("after a lost answer, the page moves to the new job when an update brings it", async ({
  page,
}) => {
  const own = [1, 2, 3].map((id) => ({
    ...takenBy(agus, waiting(id, `B${id.toString().repeat(4)}AA`)),
    status: "ready" as const,
  }));
  const job = waiting(4, "B4444AA");
  const server: { jobs: readonly QueueJob[] } = { jobs: [...own, job] };
  await useServer(page, server, (route) => route.abort());
  const changes: string[] = [];
  await page.route("/api/jobs/4/changes", async (route) => {
    changes.push(route.request().url());
    await route.abort();
  });
  await page.clock.install();
  await openMyWork(page);
  await takeButton(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  // The pause after the failed tap is over.
  await takeButton(page).click({ trial: true });
  await stopTime(page);
  server.jobs = [...own, takenBy(agus, job)];
  await page.clock.runFor(10_000);
  // The page shows the message in one of its next frames.
  await page.clock.runFor(100);

  await expect(page.getByRole("status")).toHaveText(newJobMessage);
  const done = myJob(page, "B 4444 AA").getByRole("button", { name: "Selesai, siap diambil" });
  await expect(done).toBeInViewport();
  await tap(done);
  await page.clock.runFor(100);
  expect(changes).toEqual([]);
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
  await signIn(page, "Dewi");
  await page.goto("/");

  await expect(page.getByRole("region").getByRole("link")).toContainText([
    "Ganti oli · Mekanik: Rian",
    "Tidak ada motor di depan · Untuk Joko",
    "Tidak ada motor di depan",
    "1 motor di depan · Untuk Agus",
  ]);
});

test("only a mechanic has the screen with the button", async ({ page }) => {
  await signIn(page, "Wulan");
  await page.goto("/#/my-work");
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pekerjaan saya" })).toBeHidden();

  await signIn(page, "Joko");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Pekerjaan saya" })).toBeVisible();
});

test("all states of the screen are easy to read and to tap on a small phone", async ({ page }) => {
  const own = takenBy(agus, waiting(1, "B1234XYZ"));
  const server: { jobs: readonly QueueJob[] } = { jobs: [own, waiting(2, "WW8888WWW")] };
  let isLost = false;
  await useServer(page, server, async (route) => {
    if (isLost) await route.abort();
    else await route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [own] } });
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
