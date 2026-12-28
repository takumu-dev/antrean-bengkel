import type { Locator } from "@playwright/test";

/** Taps where the target is now. A finger does not wait until a button is ready. */
export async function tap(target: Locator): Promise<void> {
  const box = await target.boundingBox();
  if (box === null) throw new Error("There is nothing to tap");
  await target.page().touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
