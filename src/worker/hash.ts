const shortestSecretBytes = 16;
const encoder = new TextEncoder();

/**
 * HMAC-SHA-256 with a secret that is not in the database. A PIN has only one million values, so a
 * person who has the database, but not the secret, must not be able to try them.
 */
export async function keyedHash(secret: string, text: string): Promise<string> {
  const keyBytes = encoder.encode(secret);
  if (keyBytes.length < shortestSecretBytes) throw new Error("PIN_SECRET is missing or too short");
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", keyBytes, algorithm, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}

/** Only for long random values, because nobody can try all of them. */
export async function hash(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

export function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
