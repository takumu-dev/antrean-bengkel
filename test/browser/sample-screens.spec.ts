import { gzipSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { findProblems } from "./find-problems.ts";
import { signIn } from "./phone.ts";
import { stopTime } from "./tap.ts";

const note = "Data contoh. Tidak ada yang disimpan.";

async function signInAs(page: Page, role: string): Promise<void> {
  await page.goto("/contoh/");
  await page.getByRole("link", { name: new RegExp(`^${role}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Masuk" })).toBeVisible();
  await page.getByRole("button", { name: "Masuk" }).click();
}

function heading(page: Page, name: string) {
  return page.getByRole("heading", { level: 1, name });
}

function job(page: Page, plate: string) {
  return page.getByRole("link", { name: plate });
}

test("the queue of the app has a link to the sample screens", async ({ page }) => {
  await signIn(page, "Dewi");
  await page.goto("/");
  await page.getByRole("link", { name: "Lihat contoh semua layar" }).click();
  await expect(page.getByText(note)).toBeVisible();
});

test("the queue shows the open jobs by status, and the number in front of each waiting job", async ({
  page,
}) => {
  await signInAs(page, "Meja depan");
  await expect(heading(page, "Antrean")).toBeVisible();

  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Siap diambil (2)",
    "Dikerjakan (2)",
    "Menunggu suku cadang (1)",
    "Menunggu (6)",
    "Bisa dikembalikan",
  ]);
  // The same queue as the example of section 5.2 of the specification.
  const waiting = page.getByRole("region", { name: "Menunggu (6)" }).getByRole("link");
  await expect(waiting).toContainText([
    "Tidak ada motor di depan",
    "1 motor di depan",
    "2 motor di depan",
    "2 motor di depan",
    "3 motor di depan",
    "5 motor di depan",
  ]);
});

test("the queue cards are small and show the customer name", async ({ page }) => {
  await signInAs(page, "Meja depan");
  await expect(job(page, "B 3817 KTR")).toContainText("Pak Darma");
  for (const card of await page.getByRole("region").getByRole("link").all()) {
    const box = await card.boundingBox();
    expect(box?.height).toBeLessThanOrEqual(92);
  }
});

test("on a phone, a button for each status goes to its jobs", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await signInAs(page, "Meja depan");
  const firstWaitingJob = job(page, "AG 5540 YV");
  // Without this line, the next check also passes before the queue shows.
  await expect(firstWaitingJob).toBeVisible();
  await expect(firstWaitingJob).not.toBeInViewport();
  await page.getByRole("button", { name: "Menunggu (6)" }).click();
  await expect(firstWaitingJob).toBeInViewport({ ratio: 1 });
  const title = page.getByRole("heading", { name: "Menunggu (6)" });
  await expect(title).toBeInViewport({ ratio: 1 });

  // The buttons stay on the screen in one row, and they do not cover the title of the group.
  const buttons = await page.locator(".status-buttons button").all();
  expect(buttons).toHaveLength(4);
  const boxes = await Promise.all(buttons.map((button) => button.boundingBox()));
  const row = await page.locator(".status-buttons").boundingBox();
  expect(new Set(boxes.map((box) => box?.y)).size).toBe(1);
  expect(row?.height).toBeLessThanOrEqual(60);
  // The browser can round the position of the page by less than 1 px.
  const endOfRow = (row?.y ?? 0) + (row?.height ?? 0);
  expect((await title.boundingBox())?.y).toBeGreaterThan(endOfRow - 1);
  for (const button of buttons) {
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await button.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
  }
  await page.getByRole("button", { name: "Siap diambil (2)" }).click();
  await expect(page.getByRole("heading", { name: "Siap diambil (2)" })).toBeInViewport({
    ratio: 1,
  });

  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByRole("button", { name: "Menunggu (6)" })).toBeHidden();
});

test("the front desk adds a motorcycle, and gets a QR code of the customer page", async ({
  page,
}) => {
  await signInAs(page, "Meja depan");
  await page.getByRole("link", { name: "Tambah motor" }).click();
  await expect(heading(page, "Tambah motor")).toBeVisible();

  await page.getByRole("button", { name: "Tambah motor" }).click();
  await expect(page.getByLabel("Nomor plat")).toBeFocused();
  await expect(page.getByText("Wajib diisi")).toHaveCount(3);

  await page.getByLabel("Nomor plat").fill("ag 7315-xe");
  await page.getByLabel("Nama pelanggan").fill("Bu Tuti");
  await page.getByLabel("Keluhan").fill("Ganti oli");
  await page.getByRole("button", { name: "Tambah motor" }).click();

  await expect(heading(page, "AG 7315 XE")).toBeVisible();
  await expect(page.getByRole("img", { name: "Kode QR" })).toBeVisible();
  await page.getByRole("link", { name: "Buka halaman pelanggan" }).click();
  await expect(heading(page, "Status motor Anda")).toBeVisible();
  await expect(page.getByText("AG 7315 XE")).toBeVisible();
  await expect(page.getByText("6 motor di depan motor Anda")).toBeVisible();
});

test("the app asks before it adds a plate that is already in the queue", async ({ page }) => {
  await signInAs(page, "Meja depan");
  await page.getByRole("link", { name: "Tambah motor" }).click();
  await page.getByLabel("Nomor plat").fill("B3817KTR");
  await page.getByLabel("Nama pelanggan").fill("Pak Darma");
  await page.getByLabel("Keluhan").fill("Ganti oli");
  await page.getByRole("button", { name: "Tambah motor" }).click();

  const question = page.getByRole("dialog");
  await expect(question).toContainText("B 3817 KTR");
  await question.getByRole("button", { name: "Batal" }).click();
  await expect(page.getByLabel("Keluhan")).toHaveValue("Ganti oli");
});

test("a strange plate gets a note, but the app accepts it", async ({ page }) => {
  await signInAs(page, "Meja depan");
  await page.getByRole("link", { name: "Tambah motor" }).click();
  await page.getByLabel("Nomor plat").fill("1234567");
  await page.getByLabel("Nama pelanggan").fill("Bu Tuti");
  await expect(page.getByText("tidak seperti plat biasa")).toBeVisible();
  await page.getByLabel("Keluhan").fill("Ganti oli");
  await page.getByRole("button", { name: "Tambah motor" }).click();
  await expect(heading(page, "1234567")).toBeVisible();
});

test("the front desk corrects a job", async ({ page }) => {
  await signInAs(page, "Meja depan");
  await job(page, "B 3817 KTR").click();
  await page.getByRole("link", { name: "Perbaiki data" }).click();
  await expect(page.getByLabel("Nama pelanggan")).toHaveValue("Pak Darma");
  await page.getByLabel("Keluhan").fill("Ganti ban depan");
  await page.getByLabel("Status").selectOption("Menunggu");
  await page.getByRole("button", { name: "Simpan" }).click();

  await expect(heading(page, "B 3817 KTR")).toBeVisible();
  await expect(page.getByText("Ganti ban depan")).toBeVisible();
  await expect(page.getByText("Tidak ada motor di depan")).toBeVisible();
  await expect(page.getByText("Data diperbaiki")).toBeVisible();

  await page.getByRole("link", { name: "Perbaiki data" }).click();
  await page.getByLabel("Nomor plat").fill("B 3817 KTX");
  await page.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByText("Nomor plat diubah dari B 3817 KTR ke B 3817 KTX")).toBeVisible();
});

test("a correction to a status in repair needs a repair mechanic", async ({ page }) => {
  await signInAs(page, "Meja depan");
  await job(page, "AG 5540 YV").click();
  await page.getByRole("link", { name: "Perbaiki data" }).click();
  await page.getByLabel("Status").selectOption("Dikerjakan");
  await page.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByText("Pilih mekanik")).toHaveCount(2);

  await page.getByLabel("Dikerjakan oleh").selectOption("Joko");
  await page.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "Joko" })).toBeVisible();
});

test("the front desk cancels a job only after a question", async ({ page }) => {
  await signInAs(page, "Meja depan");
  await job(page, "AG 5540 YV").click();
  await page.getByRole("button", { name: "Batalkan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tidak" }).click();
  await expect(page.getByRole("status")).toHaveText("Menunggu");

  await page.getByRole("button", { name: "Batalkan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, batalkan" }).click();
  await expect(page.getByRole("status")).toHaveText("Dibatalkan");
  await expect(page.getByRole("link", { name: "Perbaiki data" })).toBeHidden();
});

test("the front desk returns a cancelled job and a collected job from the list", async ({
  page,
}) => {
  await signInAs(page, "Meja depan");
  const list = page.getByRole("region", { name: "Bisa dikembalikan" });
  await expect(list.getByRole("link")).toHaveText([/^B 5018 GPE/, /^F 2943 HIS/]);
  await list.getByRole("link", { name: "B 5018 GPE" }).click();
  await page.getByRole("button", { name: "Kembalikan ke Siap diambil" }).click();
  await expect(page.getByRole("status")).toHaveText("Siap diambil");

  await page.getByRole("link", { name: "Antrean" }).click();
  await job(page, "N 2718 EKA").click();
  await page.getByRole("button", { name: "Batalkan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, batalkan" }).click();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(list.getByRole("link")).toHaveText([/^N 2718 EKA/, /^F 2943 HIS/]);
  await list.getByRole("link", { name: "N 2718 EKA" }).click();
  await page.getByRole("button", { name: "Kembalikan ke antrean" }).click();
  await expect(page.getByRole("status")).toHaveText("Menunggu suku cadang");
  await expect(page.getByText("Dikembalikan ke antrean")).toBeVisible();
});

test("a mechanic takes the oldest permitted job, and confirms a second one", async ({ page }) => {
  await signInAs(page, "Mekanik");
  await expect(heading(page, "Pekerjaan saya")).toBeVisible();
  const myJobs = page.getByRole("article");
  await expect(myJobs).toContainText(["Menunggu suku cadang", "Siap diambil"]);

  await page.getByRole("button", { name: "Kerjakan motor berikutnya" }).click();
  // A new job comes at the end.
  await expect(myJobs).toHaveCount(3);
  await expect(myJobs.last()).toContainText("AG 5540 YV");
  await expect(myJobs.last()).toContainText("Dikerjakan");

  await page.getByRole("button", { name: "Kerjakan motor berikutnya" }).click();
  await expect(page.getByRole("dialog")).toContainText("AG 5540 YV");
  await page.getByRole("dialog").getByRole("button", { name: "Ya, kerjakan" }).click();
  // The second waiting job has a different named mechanic.
  const second = page.getByRole("article", { name: "AE 3365 JM" });
  await expect(second).toContainText("Dikerjakan");
  await expect(page.getByRole("status")).toHaveText("AE 3365 JM sekarang Anda kerjakan.");
  await expect(second).toBeInViewport({ ratio: 1 });

  await page
    .getByRole("article", { name: "AG 5540 YV" })
    .getByRole("button", { name: "Selesai, siap diambil" })
    .click();
  await expect(page.getByRole("article", { name: "AG 5540 YV" })).toContainText("Siap diambil");
});

test("a mechanic undoes a ready job, and the report does not count it any more", async ({
  page,
}) => {
  await signInAs(page, "Mekanik");
  const ready = page.getByRole("article", { name: "B 3817 KTR" });
  await ready.getByRole("button", { name: "Urungkan" }).click();
  await expect(ready).toContainText("Dikerjakan");

  await page.getByRole("link", { name: "Antrean" }).click();
  await job(page, "B 3817 KTR").click();
  await expect(page.getByText("Siap diambil diurungkan")).toBeVisible();
  await page.getByRole("link", { name: "Ganti peran" }).click();
  await page.getByRole("link", { name: "Pemilik" }).click();
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.getByRole("link", { name: "Laporan" }).click();
  await expect(page.getByRole("definition").first()).toHaveText("3 motor");
});

test("a mechanic confirms that they continue a job while another job is in repair", async ({
  page,
}) => {
  await signInAs(page, "Mekanik");
  const paused = page.getByRole("article", { name: "N 2718 EKA" });
  await paused.getByRole("button", { name: "Lanjut kerjakan" }).click();
  await expect(paused).toContainText("Dikerjakan");
  await paused.getByRole("button", { name: "Tunggu suku cadang" }).click();
  await expect(paused).toContainText("Menunggu suku cadang");
  await page.getByRole("button", { name: "Kerjakan motor berikutnya" }).click();
  await paused.getByRole("button", { name: "Lanjut kerjakan" }).click();

  const question = page.getByRole("dialog");
  await expect(question).toContainText(
    "AG 5540 YV masih Anda kerjakan. Yakin mau melanjutkan N 2718 EKA juga?",
  );
  await question.getByRole("button", { name: "Ya, lanjutkan" }).click();
  await expect(paused).toContainText("Dikerjakan");

  await page.getByRole("button", { name: "Kerjakan motor berikutnya" }).click();
  await expect(question).toContainText(
    "2 motor masih Anda kerjakan. Yakin mau mengerjakan motor lain juga?",
  );
});

test("the second of two fast taps does not undo the change", async ({ page }) => {
  await page.clock.install();
  await signInAs(page, "Mekanik");
  await page.getByRole("button", { name: "Kerjakan motor berikutnya" }).click();
  const taken = page.getByRole("article", { name: "AG 5540 YV" });
  await expect(taken).toBeVisible();
  const button = taken.getByRole("button", { name: "Selesai, siap diambil" });
  // This waits until the pause of the first tap is over.
  await button.click({ trial: true });
  const box = await button.boundingBox();
  if (box === null) throw new Error("The button is not on the screen");
  await stopTime(page);
  async function tapSamePlace(): Promise<void> {
    if (box !== null) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  }

  await tapSamePlace();
  await expect(taken).toContainText("Siap diambil");
  await page.clock.runFor(900);
  await tapSamePlace();
  await page.clock.runFor(100);
  await expect(taken).toContainText("Siap diambil");

  // Without the pause, this place undoes the change.
  await tapSamePlace();
  await expect(taken).toContainText("Dikerjakan");
});

test("a mechanic sees when no permitted job waits, and how many wait for others", async ({
  page,
}) => {
  await signInAs(page, "Mekanik");
  const takeNext = page.getByRole("button", { name: "Kerjakan motor berikutnya" });
  await takeNext.click();
  for (let taken = 0; taken < 2; taken += 1) {
    await takeNext.click();
    await page.getByRole("dialog").getByRole("button", { name: "Ya, kerjakan" }).click();
  }
  await expect(takeNext).toBeHidden();
  await expect(page.getByText("Tidak ada motor yang menunggu untuk Anda")).toBeVisible();
  await expect(page.getByText("3 motor menunggu mekanik lain")).toBeVisible();
});

test("a mechanic sees no buttons on the job of another mechanic", async ({ page }) => {
  await signInAs(page, "Mekanik");
  await page.getByRole("link", { name: "Antrean" }).click();
  await job(page, "AB 4471 ZU").click();
  await expect(page.getByRole("status")).toHaveText("Dikerjakan");
  await expect(page.getByRole("button", { name: "Selesai, siap diambil" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Perbaiki data" })).toBeHidden();
});

test("the daily report adds up, and goes to other days", async ({ page }) => {
  await signInAs(page, "Pemilik");
  await page.getByRole("link", { name: "Laporan" }).click();
  await expect(heading(page, "Laporan harian")).toBeVisible();
  await expect(page.getByText("Rabu, 16 Desember 2026")).toBeVisible();
  await expect(page.getByRole("button", { name: "Hari berikutnya" })).toBeDisabled();

  await page.getByRole("button", { name: "Hari sebelumnya" }).click();
  await expect(page.getByText("Selasa, 15 Desember 2026")).toBeVisible();
  const numbers = await page.getByRole("definition").allInnerTexts();
  const [done, , ...forEachMechanic] = numbers.map((number) => Number.parseInt(number, 10));
  expect(done).toBeGreaterThan(0);
  expect(forEachMechanic.reduce((sum, count) => sum + count, 0)).toBe(done);
});

test("a repair that is ready now counts in the report of today", async ({ page }) => {
  await signInAs(page, "Pemilik");
  await page.getByRole("link", { name: "Laporan" }).click();
  await expect(page.getByRole("definition").first()).toHaveText("4 motor");
  await page.getByRole("link", { name: "Antrean" }).click();
  await job(page, "AB 4471 ZU").click();
  await page.getByRole("button", { name: "Selesai, siap diambil" }).click();
  await page.getByRole("link", { name: "Laporan" }).click();
  await expect(page.getByRole("definition").first()).toHaveText("5 motor");
});

test("the search finds old jobs by a part of the plate, the newest first", async ({ page }) => {
  await signInAs(page, "Pemilik");
  await page.getByRole("link", { name: "Cari" }).click();
  await expect(heading(page, "Cari motor")).toBeVisible();
  await page.getByLabel("Nomor plat").fill("38");
  await page.getByRole("button", { name: "Cari" }).click();
  await expect(page.getByText("Ketik 3 huruf atau angka, atau lebih")).toBeVisible();

  await page.getByLabel("Nomor plat").fill("817 k");
  await page.getByRole("button", { name: "Cari" }).click();
  const results = page.getByRole("main").getByRole("listitem");
  await expect(results).toHaveCount(3);
  await expect(results.first()).toContainText("Siap diambil");
  await expect(results.last()).toContainText("Nama sudah dihapus");

  await results.last().getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Riwayat" })).toBeVisible();
  await page.getByRole("button", { name: "Kembali" }).click();
  await expect(results).toHaveCount(3);
});

test("the owner stops a sign-in after a question, but not of the last owner", async ({ page }) => {
  await signInAs(page, "Pemilik");
  await page.getByRole("link", { name: "Karyawan" }).click();
  await expect(heading(page, "Karyawan")).toBeVisible();

  await page.getByRole("link", { name: "Joko" }).click();
  await page.getByRole("button", { name: "Hentikan akses" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, hentikan" }).click();
  await expect(page.getByText("Akses dihentikan")).toBeVisible();

  await page.getByRole("link", { name: "Karyawan" }).click();
  await page.getByRole("link", { name: "Wulan" }).click();
  await expect(page.getByRole("button", { name: "Buat PIN baru" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hentikan akses" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Hapus karyawan" })).toBeHidden();
});

test("the owner adds and removes a staff member", async ({ page }) => {
  await signInAs(page, "Pemilik");
  await page.getByRole("link", { name: "Karyawan" }).click();
  await page.getByRole("link", { name: "Tambah karyawan" }).click();
  await page.getByLabel("Nama").fill("joko");
  await page.getByLabel("PIN").fill("123");
  await page.getByRole("button", { name: "Tambah karyawan" }).click();
  await expect(page.getByText("Nama ini sudah dipakai")).toBeVisible();
  await expect(page.getByText("Pilih satu peran atau lebih")).toBeVisible();
  await expect(page.getByText("PIN harus 6 angka")).toBeVisible();

  await page.getByLabel("Nama").fill("Seno");
  await page.getByLabel("PIN").fill("482915");
  await page.getByLabel("Mekanik").check();
  await page.getByRole("button", { name: "Tambah karyawan" }).click();
  await page.getByRole("link", { name: "Seno" }).click();
  await page.getByRole("button", { name: "Hapus karyawan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, hapus" }).click();
  await expect(heading(page, "Karyawan")).toBeVisible();
  await expect(page.getByRole("link", { name: "Seno" })).toBeHidden();
});

test("the removal of a mechanic is complete when the front desk moved all jobs", async ({
  page,
}) => {
  await signInAs(page, "Pemilik");
  await page.getByRole("link", { name: "Karyawan" }).click();
  await page.getByRole("link", { name: /^Joko/ }).click();
  await page.getByRole("button", { name: "Hapus karyawan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, hapus" }).click();
  await expect(page.getByText("Penghapusan selesai setelah semua motor")).toBeVisible();

  await page.getByRole("link", { name: "Antrean" }).click();
  const notice = page.getByRole("group");
  await expect(notice).toContainText("Motor yang masih perlu mekanik lain");
  for (let left = await notice.getByRole("link").count(); left > 0; left -= 1) {
    await expect(notice.getByRole("link")).toHaveCount(left);
    const isWaiting = (await notice.getByRole("link").first().textContent())?.includes("Untuk");
    await notice.getByRole("link").first().click();
    await page.getByRole("link", { name: "Perbaiki data" }).click();
    if (isWaiting === true) {
      await page.getByLabel("Mekanik yang diminta").selectOption("Siapa saja");
    } else {
      await page.getByLabel("Dikerjakan oleh").selectOption("Agus");
    }
    await page.getByRole("button", { name: "Simpan" }).click();
    await page.getByRole("link", { name: "Antrean" }).click();
  }
  await expect(notice).toBeHidden();
  await page.getByRole("link", { name: "Karyawan" }).click();
  await expect(page.getByRole("link", { name: /^Joko/ })).toBeHidden();
});

test("the owner moves the motorcycles of a removed mechanic on the page of this person", async ({
  page,
}) => {
  await signInAs(page, "Pemilik");
  await page.getByRole("link", { name: "Karyawan" }).click();
  await page.getByRole("link", { name: /^Joko/ }).click();
  await page.getByRole("button", { name: "Hapus karyawan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, hapus" }).click();

  // One motorcycle is in repair, and two wait.
  await expect(page.getByLabel("Pindahkan ke")).toHaveCount(3);
  for (const [left, mechanic] of [
    [2, "Agus"],
    [1, "Siapa saja"],
    [0, "Rian"],
  ] as const) {
    await page.getByLabel("Pindahkan ke").first().selectOption(mechanic);
    await page.getByRole("button", { name: "Pindahkan" }).first().click();
    await expect(page.getByLabel("Pindahkan ke")).toHaveCount(left);
  }

  await expect(heading(page, "Karyawan")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Joko/ })).toBeHidden();
  await page.getByRole("link", { name: "Antrean" }).click();
  await expect(job(page, "AB 4471 ZU")).toContainText("Mekanik: Agus");
  await expect(job(page, "B 4982 TUX")).not.toContainText("Untuk");
  await expect(job(page, "B 5739 UZH")).toContainText("Untuk Rian");
  await job(page, "B 5739 UZH").click();
  await expect(page.getByRole("listitem").last()).toContainText("Mekanik yang diminta: Rian");
  await expect(page.getByRole("listitem").last()).toContainText("Wulan");
});

test("a motorcycle of a removed mechanic needs a different one when it comes back", async ({
  page,
}) => {
  await signInAs(page, "Pemilik");
  await job(page, "B 5739 UZH").click();
  await page.getByRole("button", { name: "Batalkan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, batalkan" }).click();
  await page.getByRole("link", { name: "Karyawan" }).click();
  await page.getByRole("link", { name: /^Joko/ }).click();
  await page.getByRole("button", { name: "Hapus karyawan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya, hapus" }).click();
  await page.getByRole("link", { name: "Antrean" }).click();
  await job(page, "B 5739 UZH").click();
  await page.getByRole("button", { name: "Kembalikan ke antrean" }).click();
  await expect(page.locator(".error")).toHaveText(
    "Mekanik ini tidak bisa dipilih lagi. Pilih mekanik lain.",
  );
  await page.getByLabel("Mekanik yang diminta").selectOption("Siapa saja");
  await page.getByRole("button", { name: "Kembalikan ke antrean" }).click();

  await expect(page.getByText("Menunggu", { exact: true })).toBeVisible();
  await expect(page.getByRole("listitem").last()).toContainText("Mekanik yang diminta: Siapa saja");
});

test("on the TV, the widest plates do not touch their status", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await signInAs(page, "Meja depan");
  for (const plate of ["WW 8888 WWW", "WWWWWWWWWWWW"]) {
    await page.getByRole("link", { name: "Antrean" }).click();
    await page.getByRole("link", { name: "Tambah motor" }).click();
    await page.getByLabel("Nomor plat").fill(plate);
    await page.getByLabel("Nama pelanggan").fill("Bu Tuti");
    await page.getByLabel("Keluhan").fill("Ganti oli");
    await page.getByRole("button", { name: "Tambah motor" }).click();
    await page.getByRole("link", { name: "Selesai" }).click();
    await job(page, plate).click();
    await page.getByRole("link", { name: "Perbaiki data" }).click();
    await page.getByLabel("Status").selectOption("Menunggu suku cadang");
    await page.getByLabel("Dikerjakan oleh").selectOption("Joko");
    await page.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("status")).toHaveText("Menunggu suku cadang");
  }
  await page.getByRole("link", { name: "Ganti peran" }).click();
  await page.getByRole("link", { name: "TV ruang tunggu" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(13);

  const spaces = await page.getByRole("listitem").evaluateAll((items) =>
    items.map((item) => {
      const [plate, status] = [...item.children].map((child) => {
        const range = document.createRange();
        range.selectNodeContents(child);
        return range.getBoundingClientRect();
      });
      return (status?.left ?? 0) - (plate?.right ?? 0);
    }),
  );
  for (const space of spaces) expect(space).toBeGreaterThanOrEqual(24);
});

test("the TV and the customer page show no name and no problem", async ({ page }) => {
  await page.goto("/contoh/");
  await page.getByRole("link", { name: "TV ruang tunggu" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(11);
  await expect(page.getByRole("listitem").first()).toContainText("Siap diambil");
  await expect(page.getByText("Pak Darma")).toBeHidden();
  await expect(page.getByText("Ganti oli")).toBeHidden();

  await page.getByRole("link", { name: "Ganti peran" }).click();
  await page.getByRole("link", { name: "Pelanggan" }).click();
  await expect(heading(page, "Status motor Anda")).toBeVisible();
  await expect(page.getByText("2 motor di depan motor Anda")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Rian");
});

test("the screens send no change to the server, and a reload brings the sample data back", async ({
  page,
}) => {
  const methods = new Set<string>();
  page.on("request", (request) => methods.add(request.method()));
  await signInAs(page, "Mekanik");
  await page.getByRole("button", { name: "Kerjakan motor berikutnya" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);

  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(2);
  expect([...methods]).toEqual(["GET"]);
});

const screens = [
  "",
  "#/front-desk/sign-in",
  "#/front-desk/queue",
  "#/front-desk/add",
  "#/front-desk/job/888",
  "#/front-desk/job/882",
  "#/front-desk/correct/885",
  "#/front-desk/qr/888",
  "#/mechanic/my-work",
  "#/owner/report",
  "#/owner/search/B3817KTR",
  "#/owner/staff",
  "#/owner/staff-member/3",
  "#/owner/add-staff",
  "#/customer/888",
  "#/tv",
];

for (const address of screens) {
  test(`the screen "${address}" is easy to read and to tap on a small phone`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/contoh/${address}`);
    await expect(page.getByText(note)).toBeInViewport();
    await expect(page.getByRole("main")).not.toBeEmpty();

    expect(await page.evaluate(findProblems)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("the sample screens need 60 KB of compressed JavaScript or less", async ({ page }) => {
  const scripts: Promise<Buffer>[] = [];
  page.on("response", (response) => {
    if (response.request().resourceType() === "script") scripts.push(response.body());
  });
  await page.goto("/contoh/", { waitUntil: "networkidle" });
  const sizes = (await Promise.all(scripts)).map((script) => gzipSync(script).length);
  expect(sizes.length).toBeGreaterThan(0);
  expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(60 * 1024);
});
