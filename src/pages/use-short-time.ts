import { useEffect, useState } from "preact/hooks";

const shortTimeMs = 10_000;

/**
 * Keeps a value for 10 seconds, so that the message about it goes away without a tap. When its screen
 * closes, the value goes away too.
 */
export function useShortTime<Value>(
  isScreenOpen = true,
): readonly [value: Value | undefined, setValue: (value: Value | undefined) => void] {
  const [value, setValue] = useState<Value>();

  useEffect(() => {
    if (value === undefined) return undefined;
    if (!isScreenOpen) {
      setValue(undefined);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setValue(undefined);
    }, shortTimeMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [value, isScreenOpen]);

  return [value, setValue];
}
