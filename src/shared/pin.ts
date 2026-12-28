export function isPin(value: string): boolean {
  return /^\d{6}$/.test(value);
}

/** An attacker tries these first. */
export function isEasyPin(pin: string): boolean {
  const isOneDigit = new Set(pin).size === 1;
  return isOneDigit || "0123456789".includes(pin) || "9876543210".includes(pin);
}
