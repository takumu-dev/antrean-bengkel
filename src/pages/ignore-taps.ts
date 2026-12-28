const pauseMs = 1000;
let timer: number | undefined;

/**
 * The page ignores all taps for one second. Call this when the page shows a change or a question:
 * the second tap of a person who taps two times must not press what is now at the same place.
 */
export function ignoreTaps(): void {
  const page = document.documentElement;
  page.classList.add("ignores-taps");
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    page.classList.remove("ignores-taps");
  }, pauseMs);
}
