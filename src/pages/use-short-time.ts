import { useEffect, useState } from "preact/hooks";

const shortTimeMs = 10_000;

/** Keeps a value for 10 seconds, so that the message about it goes away without a tap. */
export function useShortTime<Value>(): readonly [
  value: Value | undefined,
  setValue: (value: Value | undefined) => void,
] {
  const [value, setValue] = useState<Value>();

  useEffect(() => {
    if (value === undefined) return undefined;
    const timer = window.setTimeout(() => {
      setValue(undefined);
    }, shortTimeMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [value]);

  return [value, setValue];
}
