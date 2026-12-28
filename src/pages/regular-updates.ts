/**
 * Calls `update` immediately and then at each interval. A page that is not visible does not ask for
 * updates. When it becomes visible again, it asks immediately. Returns a function that stops this.
 */
export function startRegularUpdates(update: () => void, intervalMs: number): () => void {
  let timer: number | undefined;

  function followVisibility(): void {
    window.clearInterval(timer);
    if (document.visibilityState === "hidden") return;
    update();
    timer = window.setInterval(update, intervalMs);
  }

  document.addEventListener("visibilitychange", followVisibility);
  followVisibility();

  return () => {
    document.removeEventListener("visibilitychange", followVisibility);
    window.clearInterval(timer);
  };
}
