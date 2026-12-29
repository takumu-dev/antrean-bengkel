import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import {
  isStatusChange,
  type JobEvent,
  type JobState,
  type JobWithHistory,
  type QueueJob,
  type StaffJob,
  type StatusChange,
} from "../../src/shared/job.ts";
import { formatPlate } from "../../src/shared/plate.ts";
import { readJob, readJobs } from "../../src/pages/api.ts";
import { findProblems } from "./find-problems.ts";
import { newPhone, signIn, test, type Name } from "./phone.ts";
import { stopTime, tap } from "./tap.ts";

const agus = { id: 3, name: "Agus" };
const joko = { id: 4, name: "Joko" };
const buttonNames = {
  ready: "Selesai, siap diambil",
  waiting_for_parts: "Tunggu suku cadang",
  in_repair: "Lanjut kerjakan",
  ready_undone: "Urungkan",
  collected: "Sudah diambil pelanggan",
} as const satisfies Record<StatusChange, string>;

function statusButton(place: Locator | Page, change: StatusChange) {
  return place.getByRole("button", { name: buttonNames[change], exact: true });
}

function card(page: Page, job: Pick<StaffJob, "plate">) {
  return page.getByRole("article", { name: formatPlate(job.plate) });
}

async function openPage(page: Page, address: string, person: Name = "Joko"): Promise<void> {
  await signIn(page, person);
  await page.goto("/");
  await page.goto(`/${address}`);
}

async function openMyWork(page: Page, person?: Name): Promise<void> {
  await openPage(page, "#/my-work", person);
  await expect(page.getByRole("heading", { level: 1, name: "Pekerjaan saya" })).toBeVisible();
}

// The tests with the real server share one database. Here they use only the jobs of Joko.

async function send(request: APIRequestContext, address: string, data: object): Promise<StaffJob> {
  const response = await request.post(address, {
    data: { requestNumber: crypto.randomUUID(), acceptsOneMore: true, ...data },
  });
  expect(response.ok()).toBe(true);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("id" in body && typeof body.id === "number")) {
    throw new Error("The server sent no job");
  }
  return fetchJob(request, { id: body.id });
}

function change(
  request: APIRequestContext,
  { id, version }: StaffJob,
  newChange: StatusChange,
): Promise<StaffJob> {
  const address = `/api/jobs/${id.toString()}/changes`;
  return send(request, address, { change: newChange, version });
}

async function fetchOpenJobs(request: APIRequestContext): Promise<readonly QueueJob[]> {
  const jobs = readJobs(await (await request.get("/api/jobs")).json());
  if (jobs === undefined) throw new Error("The server sent no list of jobs");
  return jobs;
}

async function fetchJob(
  request: APIRequestContext,
  { id }: Pick<StaffJob, "id">,
): Promise<JobWithHistory> {
  const response = await request.get(`/api/jobs/${id.toString()}`);
  const job = readJob(await response.json());
  if (job === undefined) throw new Error("The server sent no job");
  return job;
}

let lastPlateNumber = 1000;

/** All jobs of Joko are collected. Then he takes this number of jobs. */
async function giveJobsToJoko(
  request: APIRequestContext,
  count: number,
): Promise<readonly StaffJob[]> {
  for (const job of await fetchOpenJobs(request)) {
    if (job.repairMechanic?.id !== joko.id) continue;
    let current: StaffJob = job;
    if (current.status === "waiting_for_parts") {
      current = await change(request, current, "in_repair");
    }
    if (current.status === "in_repair") current = await change(request, current, "ready");
    await change(request, current, "collected");
  }
  const phoneOfJoko = await newPhone("Joko");
  const jobs: StaffJob[] = [];
  for (let index = 0; index < count; index += 1) {
    // The other tests must have the same number of waiting jobs as before.
    lastPlateNumber += 1;
    await send(request, "/api/jobs", {
      plate: `H${lastPlateNumber.toString()}ST`,
      customerName: "Bu Tuti",
      problem: "Ganti oli",
      earlierRequestNumbers: [],
      acceptsSecondJob: true,
    });
    jobs.push(await send(phoneOfJoko, "/api/jobs/take-next", {}));
  }
  await phoneOfJoko.dispose();
  return jobs;
}

/** Two taps at the same position of the screen, 0.1 seconds apart. */
async function tapTwoTimes(button: Locator): Promise<void> {
  // This waits until the button accepts taps.
  await button.click({ trial: true });
  const box = await button.boundingBox();
  if (box === null) throw new Error("There is nothing to tap");
  const page = button.page();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(100);
  await page.touchscreen.tap(x, y);
}

const doubleTaps = [
  { change: "ready", before: [], status: "ready" },
  { change: "waiting_for_parts", before: [], status: "waiting_for_parts" },
  { change: "in_repair", before: ["waiting_for_parts"], status: "in_repair" },
  { change: "ready_undone", before: ["ready"], status: "in_repair" },
] as const satisfies readonly {
  change: StatusChange;
  before: readonly StatusChange[];
  status: JobState;
}[];

for (const { change: newChange, before, status } of doubleTaps) {
  for (const screen of ["Pekerjaan saya", "the job page"] as const) {
    test(`two fast taps on "${buttonNames[newChange]}" on ${screen} make one change of one job`, async ({
      page,
      phoneOfDewi,
    }) => {
      const [first, second] = await giveJobsToJoko(phoneOfDewi, 2);
      if (first === undefined || second === undefined) throw new Error("Joko needs two jobs");
      let job = first;
      for (const step of before) job = await change(phoneOfDewi, job, step);
      // With a different job in repair, "Lanjut kerjakan" first asks a question.
      const other =
        newChange === "in_repair" ? await change(phoneOfDewi, second, "waiting_for_parts") : second;
      const isMyWork = screen === "Pekerjaan saya";
      await openPage(page, isMyWork ? "#/my-work" : `#/job/${job.id.toString()}`);
      const place = isMyWork ? card(page, job) : page.getByRole("main");

      await tapTwoTimes(statusButton(place, newChange));

      await expect
        .poll(async () => (await fetchJob(phoneOfDewi, job)).version)
        .toBeGreaterThan(job.version);
      // A wrong second change needs some time to come to the server.
      await page.waitForTimeout(300);
      const changed = await fetchJob(phoneOfDewi, job);
      expect(changed).toMatchObject({ status, version: job.version + 1 });
      expect(changed.history.at(-1)).toMatchObject({ change: newChange, staffName: "Joko" });
      expect(await fetchJob(phoneOfDewi, second)).toMatchObject({
        status: other.status,
        version: other.version,
      });
    });
  }
}

test("two fast taps by the front desk do not make a job ready and also collected", async ({
  page,
  phoneOfDewi,
}) => {
  const [job] = await giveJobsToJoko(phoneOfDewi, 1);
  if (job === undefined) throw new Error("Joko needs a job");
  await openPage(page, `#/job/${job.id.toString()}`, "Dewi");

  await tapTwoTimes(statusButton(page, "ready"));
  await expect(page.getByRole("status")).toHaveText("Siap diambil");
  await page.waitForTimeout(300);
  expect(await fetchJob(phoneOfDewi, job)).toMatchObject({ status: "ready" });

  await tapTwoTimes(statusButton(page, "collected"));
  await expect(page.getByRole("status")).toHaveText("Sudah diambil");
  expect((await fetchJob(phoneOfDewi, job)).history).toHaveLength(4);
});

test("two fast taps on a card of the queue open the job, and change nothing", async ({
  page,
  phoneOfDewi,
}) => {
  const [job] = await giveJobsToJoko(phoneOfDewi, 1);
  if (job === undefined) throw new Error("Joko needs a job");
  await openPage(page, "#/", "Dewi");
  const link = page.getByRole("link", { name: formatPlate(job.plate) });
  await link.click({ trial: true });
  // The status button must be at the place of the second tap.
  await page.addStyleTag({ content: ".groups a { min-height: 80vh }" });

  await tapTwoTimes(link);

  await expect(statusButton(page, "ready")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await fetchJob(phoneOfDewi, job)).toMatchObject({ status: "in_repair" });
});

test("two fast taps on a card open the job, also if the answer of the server is slow", async ({
  page,
}) => {
  await useServer(page, { jobs: [own(1, "B1111AA", "in_repair")] });
  await page.route("/api/jobs/1", async (route) => {
    await page.waitForTimeout(500);
    await route.fallback();
  });
  await openPage(page, "#/", "Dewi");
  // "Kembali" must be at the place of the second tap.
  await page.addStyleTag({ content: "a.card, .back { position: fixed; inset: 0; z-index: 9 }" });

  await tapTwoTimes(page.getByRole("link", { name: "B 1111 AA" }));

  await expect(statusButton(page, "ready")).toBeVisible();
  await page.waitForTimeout(300);
  await expect(statusButton(page, "ready")).toBeVisible();
});

test("a change shows on a second phone in 12 seconds, and a collected job leaves the queue", async ({
  browser,
  phoneOfDewi,
}) => {
  const [job] = await giveJobsToJoko(phoneOfDewi, 1);
  if (job === undefined) throw new Error("Joko needs a job");
  const mechanic = await (await browser.newContext()).newPage();
  const frontDesk = await (await browser.newContext()).newPage();
  await openPage(frontDesk, "#/", "Dewi");
  await openMyWork(mechanic);

  await statusButton(card(mechanic, job), "ready").click();

  const ready = frontDesk.getByRole("region", { name: /^Siap diambil \(/ });
  const link = ready.getByRole("link", { name: formatPlate(job.plate) });
  await expect(link).toBeVisible({ timeout: 12_000 });
  await link.click();
  await expect(frontDesk.getByRole("listitem")).toContainText([
    "Motor ditambahkan",
    "Dikerjakan",
    "Siap diambil",
  ]);
  await statusButton(frontDesk, "collected").click();
  await expect(frontDesk.getByRole("status")).toHaveText("Sudah diambil");
  await expect(frontDesk.getByRole("listitem").last()).toContainText("Dewi");
  await frontDesk.getByRole("button", { name: "Kembali", exact: true }).click();
  await expect(frontDesk.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
  // The front desk can still correct a mistake.
  const listed = frontDesk.getByRole("link", { name: formatPlate(job.plate) });
  await expect(listed).toHaveCount(1);
  await expect(
    frontDesk.getByRole("region", { name: "Bisa dikembalikan" }).locator(listed),
  ).toBeVisible();

  // The card stays, but it has no button any more.
  await expect(card(mechanic, job)).toContainText("Sudah diambil", { timeout: 12_000 });
  await expect(card(mechanic, job).getByRole("button")).toHaveCount(0);
});

test("a mechanic undoes a ready job also after the page was closed, and the history shows it", async ({
  page,
  phoneOfDewi,
}) => {
  const [job] = await giveJobsToJoko(phoneOfDewi, 1);
  if (job === undefined) throw new Error("Joko needs a job");
  await openMyWork(page);
  await statusButton(card(page, job), "ready").click();
  await expect(card(page, job)).toContainText("Siap diambil");
  await expect(card(page, job).getByRole("button")).toHaveText(["Urungkan"]);

  await page.goto("about:blank");
  await openMyWork(page);
  await statusButton(card(page, job), "ready_undone").click();
  await expect(card(page, job)).toContainText("Dikerjakan");

  await page.goto(`/#/job/${job.id.toString()}`);
  const newest = page.getByRole("listitem").last();
  await expect(newest).toContainText("Siap diambil diurungkan");
  await expect(newest).toContainText("Joko");
  await expect(newest).toContainText(/\d{4}, \d{2}\.\d{2}/);
});

// These tests answer for the real server.

function own(id: number, plate: string, status: QueueJob["status"], version = 2): QueueJob {
  return {
    id,
    plate,
    customerName: "Bu Tuti",
    problem: "Ganti oli",
    status,
    namedMechanic: null,
    repairMechanic: joko,
    version,
  };
}

function waiting(id: number, plate: string): QueueJob {
  return { ...own(id, plate, "waiting", 1), repairMechanic: null };
}

const noDetails = { mechanicName: null, oldPlate: null, newPlate: null };
const history: readonly JobEvent[] = [
  { change: "added", staffName: "Dewi", time: "2026-12-16T05:10:00.000Z", ...noDetails },
  { change: "in_repair", staffName: "Joko", time: "2026-12-16T06:10:00.000Z", ...noDetails },
];

function changed(job: StaffJob, status: JobState): JobWithHistory {
  return { ...job, status, version: job.version + 1, history };
}

interface ChangeBody {
  readonly requestNumber: string;
  readonly change: StatusChange;
  readonly version: number;
  readonly acceptsOneMore: boolean;
}

function readRequest(route: Route): ChangeBody {
  const body: unknown = route.request().postDataJSON();
  if (
    typeof body !== "object" ||
    body === null ||
    !("requestNumber" in body && typeof body.requestNumber === "string") ||
    !("change" in body && isStatusChange(body.change)) ||
    !("version" in body && typeof body.version === "number") ||
    !("acceptsOneMore" in body && typeof body.acceptsOneMore === "boolean")
  ) {
    throw new Error("The request is not correct");
  }
  const { requestNumber, change: newChange, version, acceptsOneMore } = body;
  return { requestNumber, change: newChange, version, acceptsOneMore };
}

interface Server {
  jobs: readonly QueueJob[];
  closed?: readonly StaffJob[];
}

/** `answer` gets the requests of the status buttons. */
async function useServer(
  page: Page,
  server: Server,
  answer: (route: Route, request: ChangeBody) => Promise<void> = (route) => route.abort(),
): Promise<void> {
  await page.route("/api/jobs", (route) => route.fulfill({ json: { jobs: server.jobs } }));
  await page.route(/\/api\/jobs\/\d+$/, async (route) => {
    const id = Number(route.request().url().split("/").at(-1));
    const job = [...server.jobs, ...(server.closed ?? [])].find((other) => other.id === id);
    if (job === undefined) await route.fulfill({ status: 404, json: { error: "unknown_job" } });
    else await route.fulfill({ json: { ...job, history } });
  });
  await page.route(/\/api\/jobs\/\d+\/changes$/, (route) => answer(route, readRequest(route)));
}

/** The number of lines that a part of a text uses. */
function countLines(place: Locator, part: RegExp): Promise<number> {
  return place.evaluate((element, pattern) => {
    const content = element.firstChild;
    const found = new RegExp(pattern).exec(content?.textContent ?? "");
    if (content === null || found === null) return 0;
    const range = document.createRange();
    range.setStart(content, found.index);
    range.setEnd(content, found.index + found[0].length);
    return new Set(Array.from(range.getClientRects(), ({ top }) => top)).size;
  }, part.source);
}

/** The plate and the place of each card, from the start of the page. */
function readPlaces(page: Page): Promise<readonly object[]> {
  return page.getByRole("article").evaluateAll((cards) =>
    cards.map((element) => {
      const { top, height } = element.getBoundingClientRect();
      return { name: element.ariaLabel, top: Math.round(top + window.scrollY), height };
    }),
  );
}

test("when the page opens, jobs in repair are first, then waiting for parts, then ready", async ({
  page,
}) => {
  const jobs = [
    own(1, "B1111AA", "ready"),
    own(2, "B2222AA", "waiting_for_parts"),
    own(3, "B3333AA", "in_repair"),
    { ...own(4, "B4444AA", "in_repair"), repairMechanic: agus },
  ];
  await useServer(page, { jobs });
  await openMyWork(page);

  await expect(page.getByRole("article")).toContainText(["B 3333 AA", "B 2222 AA", "B 1111 AA"]);
});

for (const width of [320, 412]) {
  test(`no card moves, changes its height or goes away while the page is open, ${width.toString()} px wide`, async ({
    page,
  }) => {
    const [first, second, third] = [
      own(1, "B1111AA", "in_repair"),
      own(2, "B2222AA", "in_repair"),
      own(3, "B3333AA", "waiting_for_parts"),
    ];
    const server: Server = { jobs: [first, second, third, waiting(4, "B4444AA")] };
    let isLost = false;
    await useServer(page, server, async (route) => {
      if (isLost) await route.abort();
      else {
        server.jobs = [{ ...first, status: "ready", version: 3 }, second, third];
        await route.fulfill({ json: changed(first, "ready") });
      }
    });
    await page.setViewportSize({ width, height: 640 });
    await page.clock.install();
    await openMyWork(page);
    await expect(page.getByRole("article")).toHaveCount(3);
    const places = await readPlaces(page);

    await statusButton(card(page, first), "ready").click();
    await expect(card(page, first)).toContainText("Siap diambil");
    expect(await readPlaces(page)).toEqual(places);

    // No job waits any more, so "Kerjakan motor berikutnya" goes away.
    await page.clock.runFor(10_000);
    await expect(page.getByText("Tidak ada motor yang menunggu untuk Anda.")).toBeVisible();
    expect(await readPlaces(page)).toEqual(places);

    // Other people change all jobs.
    server.closed = [
      { ...first, status: "collected", version: 4 },
      { ...second, status: "cancelled", version: 3 },
    ];
    server.jobs = [{ ...third, status: "in_repair", version: 3 }];
    await page.clock.runFor(10_000);
    await expect(card(page, first)).toContainText("Sudah diambil");
    await expect(card(page, first).getByRole("button")).toHaveCount(0);
    await expect(card(page, second)).toContainText("Dibatalkan");
    await expect(card(page, second).getByRole("button")).toHaveCount(0);
    await expect(card(page, third)).toContainText("Dikerjakan");
    expect(await readPlaces(page)).toEqual(places);

    // A new job comes at the end.
    server.jobs = [...server.jobs, own(5, "B5555AA", "in_repair")];
    await page.clock.runFor(10_000);
    await expect(page.getByRole("article")).toHaveCount(4);
    const newPlaces = await readPlaces(page);
    expect(newPlaces).toMatchObject([...places, {}]);

    isLost = true;
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    const scrollY = await page.evaluate(() => window.scrollY);
    await statusButton(card(page, third), "ready").click();
    await expect(page.getByRole("alert")).toContainText("belum tersimpan");
    await page.unroute("/api/jobs");
    await page.route("/api/jobs", (route) => route.abort());
    await page.clock.runFor(20_000);
    await expect(page.getByText("Koneksi terputus")).toBeVisible();
    expect(await readPlaces(page)).toEqual(newPlaces);

    // The end of the last card is not below a message.
    const lastButton = card(page, own(5, "B5555AA", "in_repair"))
      .getByRole("button")
      .last();
    const messages = await page.getByRole("alert").first().boundingBox();
    const button = await lastButton.boundingBox();
    expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(messages?.y ?? 0);
    await page.unroute("/api/jobs");
    await page.route("/api/jobs", (route) => route.fulfill({ json: { jobs: server.jobs } }));
    await page.clock.runFor(10_000);
    await expect(page.getByText("Koneksi terputus")).toBeHidden();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });
}

test("a closed job is not on the page any more when the page opens again", async ({ page }) => {
  const job = own(1, "B1111AA", "ready");
  const server: Server = { jobs: [job] };
  await useServer(page, server);
  await page.clock.install();
  await openMyWork(page);
  await expect(card(page, job)).toBeVisible();
  server.jobs = [];
  server.closed = [{ ...job, status: "collected", version: 3 }];
  await page.clock.runFor(10_000);
  await expect(card(page, job)).toContainText("Sudah diambil");

  await page.getByRole("link", { name: "Antrean" }).click();
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();

  await expect(page.getByText("Anda belum mengerjakan motor.")).toBeVisible();
  await expect(card(page, job)).toBeHidden();
});

test("a mechanic with a different job in repair gets a question before they continue", async ({
  page,
}) => {
  const [paused, current] = [
    own(1, "B1111AA", "waiting_for_parts"),
    own(2, "B2222AA", "in_repair"),
  ];
  const server: Server = { jobs: [paused, current] };
  const requests: ChangeBody[] = [];
  await useServer(page, server, async (route, request) => {
    requests.push(request);
    if (request.acceptsOneMore) {
      server.jobs = [{ ...paused, status: "in_repair", version: 3 }, current];
      await route.fulfill({ json: changed(paused, "in_repair") });
    } else {
      await route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [current] } });
    }
  });
  await openMyWork(page);
  const question = page.getByRole("dialog");
  // On this phone, the second plate comes at the end of a line.
  await page.setViewportSize({ width: 360, height: 640 });
  await tapTwoTimes(statusButton(card(page, paused), "in_repair"));
  await expect(question).toContainText(
    "B 2222 AA masih Anda kerjakan. Yakin mau melanjutkan B 1111 AA juga?",
  );
  expect(await countLines(question.getByRole("paragraph"), /B.1111.AA/)).toBe(1);
  await question.getByRole("button", { name: "Batal" }).click();
  await expect(question).toBeHidden();
  await expect(card(page, paused)).toContainText("Menunggu suku cadang");
  expect(requests).toHaveLength(1);

  await statusButton(card(page, paused), "in_repair").click();
  await tapTwoTimes(question.getByRole("button", { name: "Ya, lanjutkan" }));

  await expect(card(page, paused)).toContainText("Dikerjakan");
  await page.waitForTimeout(300);
  expect(requests.map(({ acceptsOneMore }) => acceptsOneMore)).toEqual([false, false, true]);
});

for (const address of ["#/my-work", "#/job/1"]) {
  test(`with more jobs in repair, the question on ${address} shows their number`, async ({
    page,
  }) => {
    const jobsInRepair = [
      own(2, "B2222AA", "in_repair"),
      own(3, "B3333AA", "in_repair"),
      own(4, "B4444AA", "in_repair"),
    ];
    const paused = own(1, "B1111AA", "waiting_for_parts");
    // The list on the phone is old: it shows only one of the jobs in repair.
    await useServer(page, { jobs: [paused, ...jobsInRepair.slice(0, 1)] }, (route) =>
      route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: jobsInRepair } }),
    );
    await openPage(page, address);
    await statusButton(page, "in_repair").click();

    await expect(page.getByRole("dialog")).toContainText(
      "3 motor masih Anda kerjakan. Yakin mau melanjutkan B 1111 AA juga?",
    );
  });

  test(`the question on ${address} goes away if another person continues the job first`, async ({
    page,
  }) => {
    const paused = own(1, "B1111AA", "waiting_for_parts");
    const current = own(2, "B2222AA", "in_repair");
    const server: Server = { jobs: [paused, current] };
    await useServer(page, server, (route) =>
      route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [current] } }),
    );
    await page.clock.install();
    await openPage(page, address);
    await statusButton(page, "in_repair").click();
    await expect(page.getByRole("dialog")).toBeVisible();

    server.jobs = [{ ...paused, status: "in_repair", version: 3 }, current];
    await page.clock.runFor(10_000);

    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(statusButton(page, "ready").first()).toBeVisible();
    // An old question must not come back later.
    server.jobs = [{ ...paused, version: 4 }, current];
    await page.clock.runFor(10_000);
    await expect(statusButton(page, "in_repair")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
  });
}

test("the second of two fast taps does not answer the question", async ({ page }) => {
  const paused = own(1, "B1111AA", "waiting_for_parts");
  const requests: ChangeBody[] = [];
  await useServer(page, { jobs: [paused] }, async (route, request) => {
    requests.push(request);
    const job = own(2, "B2222AA", "in_repair");
    await route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [job] } });
  });
  // The question covers the page, so its first button is at the place of the taps.
  await openPage(page, "#/job/1");
  const button = statusButton(page, "in_repair");
  await button.click({ trial: true });
  await page.addStyleTag({
    content: "dialog { margin: 0; width: 100%; height: 100% } dialog button { height: 80vh }",
  });

  await tapTwoTimes(button);

  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(requests).toHaveLength(1);
});

test("an undo of a job that is collected says so, and the card has no button any more", async ({
  page,
}) => {
  const job = own(1, "B1111AA", "ready");
  await useServer(page, { jobs: [job] }, async (route) => {
    await page.route("/api/jobs", (update) => update.abort());
    await route.fulfill({
      status: 409,
      json: { error: "job_changed", job: changed(job, "collected") },
    });
  });
  await page.clock.install();
  await openMyWork(page);

  await statusButton(card(page, job), "ready_undone").click();

  const message = page.getByText("Motor ini sudah diambil pelanggan.");
  await expect(message).toBeVisible();
  await expect(card(page, job)).toContainText("Sudah diambil");
  await expect(card(page, job).getByRole("button")).toHaveCount(0);

  await page.clock.runFor(10_000);
  await expect(message).toBeHidden();
});

for (const address of ["#/my-work", "#/job/1"]) {
  test(`if another person changed the job first, ${address} shows the new data`, async ({
    page,
  }) => {
    const job = own(1, "B1111AA", "in_repair");
    const requests: ChangeBody[] = [];
    await useServer(page, { jobs: [job] }, async (route, request) => {
      requests.push(request);
      await page.route("/api/jobs", (update) => update.abort());
      const json = { error: "job_changed", job: changed(job, "waiting_for_parts") };
      await route.fulfill({ status: 409, json });
    });
    await openPage(page, address);

    await statusButton(page, "ready").click();

    await expect(page.getByRole("main")).toContainText("Menunggu suku cadang");
    await expect(statusButton(page, "in_repair")).toBeVisible();
    await expect(page.getByRole("alert")).toBeHidden();
    expect(requests).toMatchObject([{ change: "ready", version: 2 }]);
  });
}

test("a change without an answer is not saved, and the next tap sends the same request", async ({
  page,
}) => {
  const job = own(1, "B1111AA", "in_repair");
  const server: Server = { jobs: [job] };
  const requests: ChangeBody[] = [];
  await useServer(page, server, async (route, request) => {
    requests.push(request);
    if (requests.length < 3) await route.abort();
    else {
      server.jobs = [{ ...job, status: "ready", version: 3 }];
      await route.fulfill({ json: changed(job, "ready") });
    }
  });
  await openMyWork(page);
  await statusButton(card(page, job), "ready").click();
  await expect(page.getByRole("alert")).toHaveText(
    "Status B 1111 AA belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
  );
  await expect(card(page, job)).toContainText("Dikerjakan");

  // Also from a different screen, it is the same request.
  await page.getByRole("link", { name: "Antrean" }).click();
  await page.getByRole("link", { name: "B 1111 AA" }).click();
  await expect(page.getByRole("alert")).toContainText("belum tersimpan");
  await statusButton(page, "ready").click();
  await expect.poll(() => requests.length).toBe(2);
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();
  await statusButton(card(page, job), "ready").click();

  await expect(card(page, job)).toContainText("Siap diambil");
  await expect(page.getByRole("alert")).toBeHidden();
  expect(requests).toHaveLength(3);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[2]).toEqual(requests[0]);
});

test("a change without an answer is not saved, also if the list of the queue never came", async ({
  page,
}) => {
  const job = own(1, "B1111AA", "in_repair");
  await useServer(page, { jobs: [job] });
  await page.route("/api/jobs", (route) => route.abort());
  let requests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/jobs/1")) requests += 1;
  });
  await openPage(page, "#/job/1");
  await expect(statusButton(page, "ready")).toBeVisible();
  await page.waitForTimeout(500);
  // The page must wait for the next update, and not ask again and again.
  expect(requests).toBe(1);

  await statusButton(page, "ready").click();
  await expect(page.getByRole("alert").filter({ hasText: "B 1111 AA" })).toHaveText(
    "Status B 1111 AA belum tersimpan. Periksa koneksi internet, lalu coba lagi.",
  );
});

test("a change without an answer is not saved, also if the job is newer than the list", async ({
  page,
}) => {
  const job = own(1, "B1111AA", "waiting_for_parts");
  await useServer(page, { jobs: [job] });
  await page.route("/api/jobs/1", (route) => route.fulfill({ json: changed(job, "in_repair") }));
  await openPage(page, "#/job/1");
  await statusButton(page, "ready").click();
  await expect(page.getByRole("alert")).toContainText("Status B 1111 AA belum tersimpan.");
});

test("a saved change of a different job does not hide a change that is not saved", async ({
  page,
}) => {
  const [first, second] = [own(1, "B1111AA", "in_repair"), own(2, "B2222AA", "in_repair")];
  const server: Server = { jobs: [first, second] };
  const requests: ChangeBody[] = [];
  await useServer(page, server, async (route, request) => {
    if (route.request().url().includes("/jobs/1/")) {
      requests.push(request);
      await route.abort();
    } else {
      server.jobs = [first, { ...second, status: "ready", version: 3 }];
      await route.fulfill({ json: changed(second, "ready") });
    }
  });
  await openMyWork(page);
  await statusButton(card(page, first), "ready").click();
  await expect(page.getByRole("alert")).toContainText("Status B 1111 AA");

  await statusButton(card(page, second), "ready").click();
  await expect(card(page, second)).toContainText("Siap diambil");

  await expect(page.getByRole("alert")).toContainText("Status B 1111 AA belum tersimpan.");
  await statusButton(card(page, first), "ready").click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]).toEqual(requests[0]);
});

test("a late answer does not replace a newer state of the job", async ({ page }) => {
  const job = own(1, "B1111AA", "in_repair");
  const server: Server = { jobs: [job] };
  let sent: Route | undefined;
  await useServer(page, server, (route) => {
    sent = route;
    return Promise.resolve();
  });
  await page.clock.install();
  await openMyWork(page);
  await statusButton(card(page, job), "ready").click();
  await expect(card(page, job).getByRole("button", { name: "Menyimpan…" })).toBeVisible();

  server.jobs = [{ ...job, status: "in_repair", version: 4 }];
  const update = page.waitForResponse("/api/jobs");
  await page.clock.runFor(10_000);
  await update;
  await page.route("/api/jobs", (route) => route.abort());
  await sent?.fulfill({ json: changed(job, "ready") });

  await expect(statusButton(card(page, job), "ready")).toBeEnabled();
  await expect(card(page, job)).toContainText("Dikerjakan");
});

test("after a lost answer, a tap when the update comes does not undo the change", async ({
  page,
}) => {
  const job = own(1, "B1111AA", "in_repair");
  const server: Server = { jobs: [job] };
  const changes: StatusChange[] = [];
  await useServer(page, server, async (route, request) => {
    changes.push(request.change);
    server.jobs = [{ ...job, status: "ready", version: 3 }];
    await route.abort();
  });
  await page.clock.install();
  await openMyWork(page);
  const button = statusButton(card(page, job), "ready");
  await button.click();
  await expect(page.getByRole("alert")).toBeVisible();
  // The pause after the failed change is over, and the person wants to try again.
  await button.click({ trial: true });

  await page.clock.runFor(10_000);
  const undo = statusButton(card(page, job), "ready_undone");
  await expect(undo).toBeVisible();
  await tap(undo);

  await page.waitForTimeout(300);
  expect(changes).toEqual(["ready"]);
});

test("if only the answer was lost, the message goes away with the next update", async ({
  page,
}) => {
  const job = own(1, "B1111AA", "in_repair");
  const server: Server = { jobs: [job] };
  await useServer(page, server, async (route) => {
    server.jobs = [{ ...job, status: "ready", version: 3 }];
    await route.abort();
  });
  await page.clock.install();
  await openMyWork(page);
  await statusButton(card(page, job), "ready").click();
  await expect(page.getByRole("alert")).toBeVisible();

  await page.clock.runFor(10_000);

  await expect(card(page, job)).toContainText("Siap diambil");
  await expect(page.getByRole("alert")).toBeHidden();
});

test("after a lost answer, a job that is collected does not make the next tap a new request", async ({
  page,
}) => {
  const job = own(1, "B1111AA", "ready");
  const server: Server = { jobs: [job, waiting(2, "B2222AA")] };
  await useServer(page, server);
  const requestNumbers: unknown[] = [];
  await page.route("/api/jobs/take-next", async (route) => {
    const body: unknown = route.request().postDataJSON();
    requestNumbers.push(body);
    await route.abort();
  });
  await page.clock.install();
  await openMyWork(page);
  const takeNext = page.getByRole("button", { name: "Kerjakan motor berikutnya" });
  await takeNext.click();
  await expect(page.getByRole("alert")).toBeVisible();

  server.jobs = [waiting(2, "B2222AA")];
  server.closed = [{ ...job, status: "collected", version: 3 }];
  await page.clock.runFor(10_000);
  await expect(card(page, job)).toContainText("Sudah diambil");
  await expect(page.getByRole("alert")).toBeVisible();
  // The page of a job must not change this too.
  await page.goto("/#/job/1");
  await expect(page.getByRole("status")).toHaveText("Sudah diambil");
  await page.getByRole("link", { name: "Pekerjaan saya" }).click();
  await takeNext.click();

  await expect.poll(() => requestNumbers.length).toBe(2);
  expect(requestNumbers[1]).toEqual(requestNumbers[0]);
});

test("all buttons wait for the answer, and the screen stays", async ({ page }) => {
  const job = own(1, "B1111AA", "in_repair");
  let sent: Route | undefined;
  await useServer(
    page,
    { jobs: [job, own(2, "B2222AA", "ready"), waiting(3, "B3333AA")] },
    (route) => {
      sent = route;
      return Promise.resolve();
    },
  );
  await openMyWork(page);
  await statusButton(card(page, job), "ready").click();

  await expect(card(page, job).getByRole("button", { name: "Menyimpan…" })).toBeDisabled();
  for (const button of await page.getByRole("main").getByRole("button").all()) {
    await expect(button).toBeDisabled();
  }
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(page.getByRole("button", { name: "Menyimpan…" })).toBeVisible();

  await sent?.abort();
  await expect(page.getByRole("alert")).toContainText("belum tersimpan");
});

test("a mechanic sees the job of another mechanic without buttons", async ({ page }) => {
  const jobs = [{ ...own(1, "B1111AA", "in_repair"), repairMechanic: agus }];
  await useServer(page, { jobs });
  await openPage(page, "#/job/1");

  await expect(page.getByRole("status")).toHaveText("Dikerjakan");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  for (const newChange of ["ready", "waiting_for_parts"] as const) {
    await expect(statusButton(page, newChange)).toBeHidden();
  }
});

test("the page of a job follows the changes of other people", async ({ page }) => {
  const job = own(1, "B1111AA", "ready");
  const server: Server = { jobs: [job] };
  await useServer(page, server);
  await page.clock.install();
  await openPage(page, "#/job/1", "Dewi");
  await expect(statusButton(page, "collected")).toBeVisible();

  server.jobs = [];
  server.closed = [{ ...job, status: "collected", version: 3 }];
  await page.clock.runFor(10_000);

  await expect(page.getByRole("status")).toHaveText("Sudah diambil");
  await expect(statusButton(page, "collected")).toBeHidden();
});

test("the page of a job shows the number in front only when it knows the queue", async ({
  page,
}) => {
  await useServer(page, { jobs: [waiting(1, "B1111AA"), waiting(2, "B2222AA")] });
  await page.clock.install();
  let isLost = true;
  await page.route("/api/jobs", async (route) => {
    if (isLost) await route.abort();
    else await route.fallback();
  });
  await openPage(page, "#/job/2");
  await expect(page.getByRole("status")).toHaveText("Menunggu");
  await expect(page.getByText(/motor di depan/)).toBeHidden();

  isLost = false;
  await page.clock.runFor(10_000);
  await expect(page.getByText("1 motor di depan")).toBeVisible();
});

test("an address with an unknown number shows the queue", async ({ page }) => {
  await useServer(page, { jobs: [] });
  await openPage(page, "#/job/99");
  await expect(page.getByRole("heading", { level: 1, name: "Antrean" })).toBeVisible();
});

test("the page of a job opens when the connection comes back", async ({ page }) => {
  await useServer(page, { jobs: [own(1, "B1111AA", "in_repair")] });
  await page.clock.install();
  let isLost = true;
  await page.route(/\/api\/jobs(\/1)?$/, async (route) => {
    if (isLost) await route.abort();
    else await route.fallback();
  });
  await openPage(page, "#/job/1");
  await expect(page.getByText("Memuat data motor…")).toBeVisible();

  isLost = false;
  await page.clock.runFor(10_000);

  await expect(page.getByRole("heading", { level: 1, name: "B 1111 AA" })).toBeVisible();
});

test("the cards and the page of a job are easy to read and to tap on a small phone", async ({
  page,
}) => {
  const jobs = [
    own(1, "MMMMMMMMMMMM", "in_repair"),
    own(2, "B2222AA", "waiting_for_parts"),
    own(3, "B3333AA", "ready"),
  ];
  let isLost = false;
  await useServer(page, { jobs }, async (route) => {
    if (isLost) await route.abort();
    else
      await route.fulfill({ status: 409, json: { error: "has_job_in_repair", jobs: [jobs[0]] } });
  });
  await page.setViewportSize({ width: 360, height: 640 });
  await openMyWork(page);
  await expect(page.getByRole("article")).toHaveCount(3);
  expect(await page.evaluate(findProblems)).toEqual([]);

  await statusButton(page, "in_repair").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);
  isLost = true;
  await page.getByRole("button", { name: "Ya, lanjutkan" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await page.evaluate(findProblems)).toEqual([]);

  for (const id of ["3", "1"]) {
    await page.goto(`/#/job/${id}`);
    await expect(statusButton(page, id === "3" ? "ready_undone" : "ready")).toBeVisible();
    expect(await page.evaluate(findProblems)).toEqual([]);
  }
});

test("the pause of 1 second ends, and then the next tap works", async ({ page, phoneOfDewi }) => {
  const [job] = await giveJobsToJoko(phoneOfDewi, 1);
  if (job === undefined) throw new Error("Joko needs a job");
  await openMyWork(page);
  const button = statusButton(card(page, job), "ready");
  await button.click({ trial: true });
  await page.clock.install();
  await stopTime(page);

  await tap(button);
  const undo = statusButton(card(page, job), "ready_undone");
  await expect(undo).toBeVisible();
  await page.clock.runFor(900);
  await tap(undo);
  await page.clock.runFor(99);
  await expect(undo).toBeVisible();
  expect(await fetchJob(phoneOfDewi, job)).toMatchObject({ status: "ready" });

  await page.clock.runFor(1);
  await tap(undo);
  await expect(card(page, job)).toContainText("Dikerjakan");
});
