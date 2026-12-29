import { useLayoutEffect, useRef } from "preact/hooks";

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

/**
 * An update can put a different button below the finger, for example "undo" after a lost answer.
 * `buttons` is a text that is different when the page shows different buttons.
 */
export function useIgnoreTapsOnNewButtons(buttons: string): void {
  const lastButtonsRef = useRef(buttons);
  useLayoutEffect(() => {
    if (lastButtonsRef.current !== buttons) ignoreTaps();
    lastButtonsRef.current = buttons;
  }, [buttons]);
}
