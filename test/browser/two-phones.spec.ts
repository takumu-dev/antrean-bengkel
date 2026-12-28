import { expect, test } from "@playwright/test";

test.beforeEach(async ({ request }) => {
  const response = await request.put("/api/jobs/1/status", { data: { status: "waiting" } });
  expect(response.ok()).toBe(true);
});

test("a change on one phone shows on a second phone in 12 seconds, without a reload", async ({
  browser,
}) => {
  const first = await (await browser.newContext()).newPage();
  const second = await (await browser.newContext()).newPage();
  await first.goto("/");
  await second.goto("/");
  await expect(second.getByRole("article", { name: "B 1234 XYZ" })).toContainText("Menunggu");

  await first.getByRole("button", { name: "Mulai kerjakan" }).click();

  await expect(first.getByRole("article", { name: "B 1234 XYZ" })).toContainText("Dikerjakan");
  await expect(second.getByRole("article", { name: "B 1234 XYZ" })).toContainText("Dikerjakan", {
    timeout: 12_000,
  });

  await second.getByRole("button", { name: "Kembalikan ke antrean" }).click();

  await expect(second.getByRole("article", { name: "B 1234 XYZ" })).toContainText("Menunggu");
});
