import { useEffect, useReducer } from "preact/hooks";

/**
 * The part of the address after "#" selects the screen. Thus the "back" button of the phone works, and
 * the server needs one file only.
 */
export function useHash(): string {
  const [, showAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    function follow(): void {
      showAgain(undefined);
      // A new screen starts at its top.
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  }, []);
  // The address changes before its event comes. A copy in the state would be old until then.
  return window.location.hash;
}
