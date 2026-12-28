import { execFileSync } from "node:child_process";
import { expect, type Page, type Route } from "@playwright/test";
import { findProblems } from "./find-problems.ts";
import { newPhone, samplePin, signIn, test } from "./phone.ts";
import { tap } from "./tap.ts";

const wrongPin = "135792";

function signInButton(page: Page) {
  return page.getByRole("button", { name: "Masuk" });
}

function title(page: Page, name: string) {
  return page.getByRole("heading", { level: 1, name });
}

/** The command of the operator, for the database of these tests. */
function makeCode(): string {
  const place = ["--local", "--persist-to", ".wrangler/browser-test"];
  const output = execFileSync("node", ["scripts/setup-code.ts", ...place], { encoding: "utf8" });
  return /^Setup code: (\S+)$/m.exec(output)?.[1] ?? "";
}

async function fillSignIn(page: Page, name: string, pin = samplePin): Promise<void> {
  await page.getByLabel("Nama").fill(name);
  await page.getByLabel("PIN").fill(pin);
}

test("a mechanic signs in, stays signed in after a reload, and signs out", async ({ page }) => {
  await page.goto("/");
  await expect(title(page, "Masuk")).toBeVisible();
  await fillSignIn(page, "agus");
  await signInButton(page).click();

  await expect(title(page, "Pekerjaan saya")).toBeVisible();
  await expect(page.getByText("Agus · Mekanik")).toBeVisible();
  await page.reload();
  await expect(title(page, "Pekerjaan saya")).toBeVisible();

  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(title(page, "Masuk")).toBeVisible();
  await page.reload();
  await expect(title(page, "Masuk")).toBeVisible();
  // The phone remembers the last name, but not the PIN.
  await expect(page.getByLabel("Nama")).toHaveValue("Agus");
  await expect(page.getByLabel("PIN")).toHaveValue("");
});

test("the front desk sees the queue after the sign-in", async ({ page }) => {
  // The address of the person before has no effect.
  await page.goto("/#/my-work");
  await fillSignIn(page, "Dewi");
  await page.getByLabel("PIN").press("Enter");

  await expect(title(page, "Antrean")).toBeVisible();
  await expect(page.getByRole("link", { name: "Tambah motor" })).toBeVisible();
});

test("the sign-in page shows no name, and asks the server for no list", async ({ page }) => {
  const addresses: string[] = [];
  page.on("request", (sent) => addresses.push(new URL(sent.url()).pathname));
  await page.goto("/");
  await expect(title(page, "Masuk")).toBeVisible();

  expect(addresses.filter((address) => address.startsWith("/api/"))).toEqual(["/api/session"]);
  const content = await page.content();
  for (const name of ["Wulan", "Dewi", "Agus", "Joko", "Rian"]) expect(content).not.toContain(name);
});

test("a wrong PIN and an unknown name give the same message, and the PIN field is empty", async ({
  page,
}) => {
  await page.goto("/");
  for (const [name, pin] of [
    ["Dewi", wrongPin],
    ["Tidak ada", samplePin],
  ] as const) {
    await fillSignIn(page, name, pin);
    await signInButton(page).click();
    await expect(page.getByRole("alert")).toHaveText("Nama atau PIN salah.");
    await expect(page.getByLabel("PIN")).toHaveValue("");
    await expect(page.getByLabel("Nama")).toHaveValue(name);
  }
});

test("after five wrong PINs, the page says when the next try is possible", async ({ page }) => {
  await page.goto("/");
  for (let count = 0; count < 5; count += 1) {
    await fillSignIn(page, "Bambang", wrongPin);
    await signInButton(page).click();
    await expect(page.getByLabel("PIN")).toHaveValue("");
  }

  await expect(page.getByRole("alert")).toHaveText(
    /^Terlalu banyak percobaan yang salah\. Coba lagi setelah pukul \d\d\.\d\d\.$/,
  );
});

test("the time of the next try is in the time zone of the shop, and never too early", async ({
  page,
}) => {
  await page.route("/api/sign-in", (route) =>
    route.fulfill({
      status: 429,
      json: { error: "locked", lockEnd: "2026-12-28T07:35:01.000Z" },
    }),
  );
  await page.goto("/");
  await fillSignIn(page, "Dewi");
  await signInButton(page).click();

  await expect(page.getByRole("alert")).toContainText("setelah pukul 14.36.");
});

test("empty fields and a short PIN get a message, and the server gets nothing", async ({
  page,
}) => {
  let requests = 0;
  await page.route("/api/sign-in", async (route) => {
    requests += 1;
    await route.abort();
  });
  await page.goto("/");
  await signInButton(page).click();
  await expect(page.getByText("Wajib diisi")).toBeVisible();
  await expect(page.getByText("PIN harus 6 angka")).toBeVisible();
  await expect(page.getByLabel("Nama")).toBeFocused();

  await fillSignIn(page, "Dewi", "12345");
  await signInButton(page).click();
  await expect(page.getByLabel("PIN")).toBeFocused();
  expect(requests).toBe(0);
});

test("without a connection, the page says that the person is not signed in", async ({ page }) => {
  await page.goto("/");
  await expect(title(page, "Masuk")).toBeVisible();
  await page.route("/api/sign-in", (route) => route.abort());
  await fillSignIn(page, "Dewi");
  await signInButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Anda belum masuk. Periksa koneksi internet, lalu coba lagi.",
  );

  await page.unroute("/api/sign-in");
  await page.getByLabel("PIN").fill(samplePin);
  await signInButton(page).click();
  await expect(title(page, "Antrean")).toBeVisible();
});

test("a fast second tap on the sign-in button presses nothing on the next screen", async ({
  page,
}) => {
  const changes: string[] = [];
  await page.route("/api/jobs/take-next", async (route) => {
    changes.push(route.request().url());
    await route.abort();
  });
  await page.goto("/");
  // The button of the next screen is at each place where the second tap can come.
  await page.addStyleTag({
    content: ".take-next button { position: fixed; inset: 0; z-index: 9 }",
  });
  await fillSignIn(page, "Agus");
  const button = signInButton(page);
  const next = page.getByRole("button", { name: "Kerjakan motor berikutnya" });

  await tap(button);
  await expect(next).toBeVisible();
  await tap(next);
  await page.waitForTimeout(300);
  expect(changes).toHaveLength(0);

  // After the pause, the button works.
  await next.click();
  await expect.poll(() => changes.length).toBe(1);
});

test("a fast second tap on the sign-out button presses nothing on the next screen", async ({
  page,
}) => {
  await signIn(page, "Dewi");
  await page.goto("/");
  await page.addStyleTag({ content: "form button { position: fixed; inset: 0; z-index: 9 }" });

  await tap(page.getByRole("button", { name: "Keluar" }));
  await expect(signInButton(page)).toBeVisible();
  await tap(signInButton(page));
  await page.waitForTimeout(300);
  await expect(page.getByText("PIN harus 6 angka")).toBeHidden();

  await signInButton(page).click();
  await expect(page.getByText("PIN harus 6 angka")).toBeVisible();
});

test("a list on the screen goes away at the next update after the end of the sign-in", async ({
  page,
}) => {
  await signIn(page, "Dewi");
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByRole("region", { name: /^Menunggu \(/ })).toBeVisible();
  // The cookie stays, but the server does not know it any more.
  const { origin } = new URL(page.url());
  const cookies = await page.context().cookies();
  await page.request.post("/api/sign-out", { headers: { Origin: origin } });
  await page.context().addCookies(cookies);

  await page.clock.runFor(10_000);

  await expect(title(page, "Masuk")).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(0);
});

test("a tab with the person before cannot make a change for the new person", async ({ page }) => {
  await signIn(page, "Dewi");
  const firstList = page.waitForResponse("/api/jobs");
  await page.goto("/#/add");
  await firstList;
  await page.getByLabel("Nomor plat").fill("G 1111 AA");
  await page.getByLabel("Nama pelanggan").fill("Bu Tuti");
  await page.getByLabel("Keluhan").fill("Ganti oli");
  // Another tab of the same browser.
  await signIn(page, "Rian");

  await page.getByRole("button", { name: "Tambah motor" }).click();

  await expect(page.getByText("Rian · Mekanik, Meja depan")).toBeVisible();
  const phone = await newPhone("Dewi");
  expect(await (await phone.get("/api/jobs")).text()).not.toContain("G1111AA");
  await phone.dispose();
});

test("the sign-out button of a tab with the person before does not sign out the new person", async ({
  page,
}) => {
  await signIn(page, "Dewi");
  await page.goto("/");
  await expect(page.getByText("Dewi · Meja depan")).toBeVisible();
  // The server refuses a request that is on its way during the new sign-in, and the page then knows it.
  await expect(page.getByRole("region", { name: /^Menunggu \(/ })).toBeVisible();
  // Another tab of the same browser.
  await signIn(page, "Rian");

  await page.getByRole("button", { name: "Keluar" }).click();

  await expect(page.getByText("Rian · Mekanik, Meja depan")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keluar" })).toBeEnabled();
  expect((await page.request.get("/api/session")).status()).toBe(200);
});

test("a late answer from before the sign-in does not end it", async ({ page }) => {
  const checks: Route[] = [];
  await page.route("/api/session", (route) => {
    checks.push(route);
  });
  await page.clock.install();
  await page.goto("/");
  await expect.poll(() => checks.length).toBe(1);
  await page.clock.runFor(10_000);
  await expect.poll(() => checks.length).toBe(2);
  const signedOut = { status: 401, json: { error: "not_signed_in" } };
  await checks[1]?.fulfill(signedOut);
  await fillSignIn(page, "Agus");
  await signInButton(page).click();
  await expect(title(page, "Pekerjaan saya")).toBeVisible();

  const answer = page.waitForResponse("/api/session");
  await checks[0]?.fulfill(signedOut);
  await answer;
  await page.evaluate(() => new Promise(requestAnimationFrame));

  await expect(title(page, "Pekerjaan saya")).toBeVisible();
});

test("a page that opens without a connection continues when the connection comes back", async ({
  page,
}) => {
  await signIn(page, "Dewi");
  await page.route("/api/session", (route) => route.abort());
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByText("Memuat antrean…")).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(page.getByRole("alert")).toHaveText("Koneksi terputus. Antrean belum bisa dimuat.");

  await page.unroute("/api/session");
  await page.clock.runFor(10_000);

  await expect(page.getByRole("link", { name: "Tambah motor" })).toBeVisible();
});

test("a sign-out without a connection says that the person is still signed in", async ({
  page,
}) => {
  await signIn(page, "Dewi");
  await page.goto("/");
  await page.route("/api/sign-out", (route) => route.abort());
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Anda belum keluar. Periksa koneksi internet, lalu coba lagi.",
  );

  await page.unroute("/api/sign-out");
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(title(page, "Masuk")).toBeVisible();
});

test("the operator makes a setup code with a command, and a new owner uses it", async ({
  page,
}) => {
  const code = makeCode();
  await page.goto("/#/setup");
  await expect(title(page, "Atur PIN pemilik")).toBeVisible();
  const save = page.getByRole("button", { name: "Simpan" });

  await page.getByLabel("Kode").fill(code);
  await page.getByLabel("Nama").fill("Sari");
  await page.getByLabel("PIN").fill("123456");
  await save.click();
  await expect(page.getByText("PIN ini terlalu mudah ditebak")).toBeVisible();
  await page.getByLabel("PIN").fill("975310");
  await page.getByLabel("Nama").fill("Agus");
  await save.click();
  await expect(page.getByRole("alert")).toHaveText("Nama ini sudah dipakai");
  await page.getByLabel("Nama").fill("Sari");
  await save.click();
  await expect(page.getByText("Sari · Pemilik")).toBeVisible();
  await expect(title(page, "Antrean")).toBeVisible();

  await page.goto("/#/setup");
  await page.getByLabel("Kode").fill(code);
  await page.getByLabel("Nama").fill("Sari");
  await page.getByLabel("PIN").fill("975310");
  await save.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Kode ini salah, sudah dipakai, atau sudah kedaluwarsa (lebih dari 24 jam).",
  );
});

test("a lost answer to a setup code says that the new PIN is possibly saved", async ({ page }) => {
  const code = makeCode();
  await page.route("/api/setup", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.goto("/#/setup");
  await page.getByLabel("Kode").fill(code);
  await page.getByLabel("Nama").fill("Tono");
  await page.getByLabel("PIN").fill("975310");
  await page.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Tidak ada jawaban dari server. PIN baru mungkin sudah tersimpan. Coba masuk dengan PIN itu.",
  );

  await page.getByRole("link", { name: "Masuk" }).click();
  await expect(title(page, "Masuk")).toBeVisible();
  await fillSignIn(page, "Tono", "975310");
  await signInButton(page).click();

  await expect(page.getByText("Tono · Pemilik")).toBeVisible();
});

test("an owner who is signed in and uses a setup code gets the pause for taps too", async ({
  page,
}) => {
  const code = makeCode();
  await signIn(page, "Wulan");
  await page.goto("/#/setup");
  await page.getByLabel("Kode").fill(code);
  await page.getByLabel("Nama").fill("Wulan");
  await page.getByLabel("PIN").fill(samplePin);
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: "Simpan" }).click();

  await expect(title(page, "Antrean")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/ignores-taps/);
});

test("all states of the pages are easy to read and to tap on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const [address, button] of [
    ["/", "Masuk"],
    ["/#/setup", "Simpan"],
  ] as const) {
    await page.goto(address);
    await page.reload();
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByText("PIN harus 6 angka")).toBeVisible();
    expect(await page.evaluate(findProblems)).toEqual([]);
  }
  await page.goto("/");
  await page.route("/api/sign-in", (route) =>
    route.fulfill({ status: 429, json: { error: "locked", lockEnd: "2026-12-28T07:35:00.000Z" } }),
  );
  await fillSignIn(page, "Dewi");
  await signInButton(page).click();
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(findProblems)).toEqual([]);

  // A long name must not push the button off the screen.
  const person = { id: 2, name: "M".repeat(100), roles: ["mechanic", "front_desk", "owner"] };
  await page.route("/api/session", (route) => route.fulfill({ json: person }));
  await page.reload();
  await expect(page.getByRole("button", { name: "Keluar" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(findProblems)).toEqual([]);
});
