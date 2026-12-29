import { useEffect, useReducer, useState } from "preact/hooks";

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

/** The address before this one, or `undefined` for the first address of the page. */
export function useLastAddress(address: string): string | undefined {
  const [addresses, setAddresses] = useState<{
    readonly last: string | undefined;
    readonly current: string;
  }>({ last: undefined, current: address });
  if (addresses.current === address) return addresses.last;
  setAddresses({ last: addresses.current, current: address });
  return addresses.current;
}

/**
 * Leaves a form that is complete, so that "back" does not open it again. If the person came from
 * `address`, a second entry for the same screen would make the next tap on "back" do nothing.
 */
export function leaveForm(address: string, lastAddress: string | undefined): void {
  if (lastAddress === address) window.history.back();
  else window.location.replace(address);
}
