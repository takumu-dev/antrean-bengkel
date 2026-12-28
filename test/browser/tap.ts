import type { Locator, Page } from "@playwright/test";

/** Taps where the target is now. A finger does not wait until a button is ready. */
export async function tap(target: Locator): Promise<void> {
  const box = await target.boundingBox();
  if (box === null) throw new Error("There is nothing to tap");
  await target.page().touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** Stops the time of the page, so that a slow computer changes nothing. */
export async function stopTime(page: Page): Promise<void> {
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
}
