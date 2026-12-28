import { hash } from "./hash.ts";

const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codeLength = 20;
const lifetimeMs = 24 * 60 * 60_000;

/** 100 random bits. A person types the code, so it has no similar pairs such as `0` and `O`. */
export function makeSetupCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(codeLength));
  // The number of letters divides 256, so each letter has the same chance.
  const code = Array.from(bytes, (byte) => letters.charAt(byte % letters.length)).join("");
  return (code.match(/.{4}/g) ?? []).join("-");
}

export function hashSetupCode(typed: string): Promise<string> {
  return hash(typed.toUpperCase().replace(/[^A-Z0-9]/g, ""));
}

/** The statement for the command of the operator. The hash has only letters and digits. */
export function saveSetupCode(codeHash: string, now: Date): string {
  const endTime = new Date(now.getTime() + lifetimeMs).toISOString();
  return `INSERT INTO setup_code (code_hash, end_time) VALUES ('${codeHash}', '${endTime}')`;
}
