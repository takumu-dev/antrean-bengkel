import { useEffect, useState } from "preact/hooks";

/**
 * The part of the address after "#" selects the screen. Thus the "back" button of the phone works, and
 * the server needs one file only.
 */
export function useHash(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    function follow(): void {
      setHash(window.location.hash);
      // A new screen starts at its top.
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  }, []);
  return hash;
}
