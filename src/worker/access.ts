import {
  isStaffRole,
  normalizeName,
  type SetupRequest,
  type SignInRequest,
  type StaffMember,
} from "../shared/staff.ts";
import { hash, keyedHash, randomHex } from "./hash.ts";
import { hashSetupCode } from "./setup-code.ts";

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
export const sessionMs = 30 * dayMs;
const lockMs = 15 * minuteMs;

interface Limit {
  readonly tries: number;
  /** A try after this time starts a new count. */
  readonly periodMs: number;
}

/** The wrong tries for one name must be in sequence. After one day, the old ones have no value. */
const limitOfName: Limit = { tries: 5, periodMs: dayMs };
/** All devices of the shop have the same internet address, so this limit is higher. */
const limitOfAddress: Limit = { tries: 30, periodMs: 15 * minuteMs };

export interface StaffRow {
  readonly id: number;
  readonly name: string;
  readonly roles: string;
}

/** A person without access cannot take a job, so only these mechanics can get one. */
export const availableMechanics = `SELECT id, name FROM staff WHERE pin_hash IS NOT NULL
  AND EXISTS (SELECT 1 FROM json_each(roles) WHERE value = 'mechanic')`;

/** What the server knows about the phone that sends a request. */
export interface Phone {
  /** `undefined` if the phone has no cookie. */
  readonly token: string | undefined;
  readonly internetAddress: string;
}

/** The staff member who is signed in on this phone, or `null`. */
export async function findSender(
  db: D1Database,
  { token }: Phone,
  now: Date,
): Promise<StaffMember | null> {
  if (token === undefined) return null;
  const row = await db
    .prepare(
      `SELECT id, name, roles FROM session JOIN staff ON staff.id = staff_id
       WHERE token_hash = ? AND end_time > ?`,
    )
    .bind(await hash(token), now.toISOString())
    .first<StaffRow>();
  return row === null ? null : readRow(row);
}

interface SignedIn {
  readonly outcome: "signed_in";
  readonly person: StaffMember;
  /** The database has only its hash. */
  readonly token: string;
}

export type SignInResult =
  | SignedIn
  /** The answer must not say which one is wrong. */
  | { readonly outcome: "wrong_name_or_pin" }
  | {
      /** A lock of the internet address only does not stop a sign-in through a different network. */
      readonly outcome: "locked" | "address_locked";
      readonly lockEnd: string;
    };

/** The columns of the person are `null` if nobody has this name. */
interface TryRow {
  readonly nameLockEnd: string | null;
  readonly addressLockEnd: string | null;
  readonly id: number | null;
  readonly name: string;
  readonly roles: string;
  readonly pinHash: string | null;
  readonly pinSalt: string | null;
}

export async function signIn(
  { DB: db, PIN_SECRET: secret }: Env,
  input: SignInRequest,
  phone: Phone,
  now: Date,
): Promise<SignInResult> {
  const name = normalizeName(input.name);
  const nameKey = await keyOfName(secret, name);
  const addressKey = await keyedHash(secret, `address:${networkOf(phone.internetAddress)}`);
  // One batch is one transaction. The try counts before the check of the PIN. With the count after the
  // check, many tries at the same moment could all pass before the lock.
  const [, countedTries, tries] = await db.batch<TryRow>([
    countTry(db, addressKey, limitOfAddress, now, {
      condition:
        "NOT EXISTS (SELECT 1 FROM sign_in_failure WHERE key IN (?1, ?6) AND lock_end > ?2)",
      values: [nameKey],
    }),
    // A refused try must not count for the name either.
    countTry(db, nameKey, limitOfName, now, { condition: "changes() = 1", values: [] }),
    db
      .prepare(
        `SELECT id, name, roles, pin_hash AS pinHash, pin_salt AS pinSalt,
           (SELECT lock_end FROM sign_in_failure WHERE key = ?1 AND lock_end > ?3) AS nameLockEnd,
           (SELECT lock_end FROM sign_in_failure WHERE key = ?2 AND lock_end > ?3)
             AS addressLockEnd
         FROM (SELECT 1) LEFT JOIN staff ON name = ?4 COLLATE NOCASE AND removed_time IS NULL`,
      )
      .bind(nameKey, addressKey, now.toISOString(), name),
  ]);
  const row = tries?.results[0];
  if (row === undefined) throw new Error("The database gave no answer about the try");
  const isRefused = countedTries?.results.length === 0;
  // The server also calculates a hash for an unknown name, so that the time of the answer is the same.
  const pinHash = await hashPin(secret, input.pin, row.pinSalt ?? "");
  if (!isRefused && row.id !== null && row.pinHash !== null && isEqual(pinHash, row.pinHash)) {
    const person = readRow({ ...row, id: row.id });
    const token = await startSession(db, person, row.pinHash, phone, now, [
      // It was not a wrong try.
      db.prepare("DELETE FROM sign_in_failure WHERE key = ?").bind(nameKey),
      db
        .prepare(
          "UPDATE sign_in_failure SET count = count - 1, lock_end = NULL WHERE key = ? AND count > 0",
        )
        .bind(addressKey),
    ]);
    if (token !== undefined) return { outcome: "signed_in", person, token };
  }
  const { nameLockEnd, addressLockEnd } = row;
  if (nameLockEnd !== null) {
    // The later one, because both must be open.
    const isLater = addressLockEnd !== null && addressLockEnd > nameLockEnd;
    return { outcome: "locked", lockEnd: isLater ? addressLockEnd : nameLockEnd };
  }
  return addressLockEnd === null
    ? { outcome: "wrong_name_or_pin" }
    : { outcome: "address_locked", lockEnd: addressLockEnd };
}

export type SetupResult = SignedIn | { readonly outcome: "wrong_code" | "name_taken" };

/** Adds an owner, or gives a new PIN to an owner who lost it. */
export async function setUpOwner(
  { DB: db, PIN_SECRET: secret }: Env,
  input: SetupRequest,
  phone: Phone,
  now: Date,
): Promise<SetupResult> {
  const name = normalizeName(input.name);
  const codeHash = await hashSetupCode(input.code);
  const pinSalt = randomHex(16);
  const pinHash = await hashPin(secret, input.pin, pinSalt);
  const codeWorks = "code_hash = ?1 AND used_time IS NULL AND end_time > ?2";
  // One batch is one transaction, so one code never works for two people.
  const [, savedOwners, , workingCodes] = await db.batch<StaffRow>([
    db
      .prepare(
        `UPDATE setup_code SET used_time = ?2 WHERE ${codeWorks} AND NOT EXISTS (
           SELECT 1 FROM staff WHERE name = ?3 COLLATE NOCASE AND removed_time IS NULL
             AND NOT EXISTS (SELECT 1 FROM json_each(roles) WHERE value = 'owner'))`,
      )
      .bind(codeHash, now.toISOString(), name),
    db
      .prepare(
        `INSERT INTO staff (name, roles, pin_hash, pin_salt) SELECT ?, '["owner"]', ?, ?
         WHERE changes() = 1
         ON CONFLICT (name COLLATE NOCASE) WHERE removed_time IS NULL
           DO UPDATE SET pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt
         RETURNING id, name, roles`,
      )
      .bind(name, pinHash, pinSalt),
    // A new PIN ends all sign-ins with the old one.
    db
      .prepare(
        `DELETE FROM session WHERE changes() = 1
           AND staff_id = (
             SELECT id FROM staff WHERE name = ? COLLATE NOCASE AND removed_time IS NULL)`,
      )
      .bind(name),
    db.prepare(`SELECT 1 FROM setup_code WHERE ${codeWorks}`).bind(codeHash, now.toISOString()),
  ]);
  const owner = savedOwners?.results[0];
  if (owner === undefined) {
    return { outcome: workingCodes?.results.length === 1 ? "name_taken" : "wrong_code" };
  }
  const person = readRow(owner);
  const token = await startSession(db, person, pinHash, phone, now, [
    db.prepare("DELETE FROM sign_in_failure WHERE key = ?").bind(await keyOfName(secret, name)),
  ]);
  if (token === undefined) throw new Error("Another person changed the new PIN at the same moment");
  return { outcome: "signed_in", person, token };
}

export async function signOut(db: D1Database, { token }: Phone): Promise<void> {
  if (token !== undefined) await (await endSession(db, token)).run();
}

/** Returns the token for the cookie, or `undefined` if the PIN changed after the check. */
async function startSession(
  db: D1Database,
  { id }: StaffMember,
  checkedPinHash: string,
  phone: Phone,
  now: Date,
  otherStatements: readonly D1PreparedStatement[],
): Promise<string | undefined> {
  const token = randomHex(32);
  const time = now.toISOString();
  const endTime = new Date(now.getTime() + sessionMs).toISOString();
  const dayBefore = new Date(now.getTime() - dayMs).toISOString();
  const [newSessions] = await db.batch([
    // A new PIN ends all sign-ins. It must also end one that starts at the same moment.
    db
      .prepare(
        `INSERT INTO session (token_hash, staff_id, start_time, end_time)
         SELECT ?, id, ?, ? FROM staff WHERE id = ? AND pin_hash = ? RETURNING staff_id`,
      )
      .bind(await hash(token), time, endTime, id, checkedPinHash),
    ...otherStatements,
    // The phone forgets its old token.
    ...(phone.token === undefined ? [] : [await endSession(db, phone.token)]),
    db.prepare("DELETE FROM session WHERE end_time <= ?").bind(time),
    db
      .prepare(
        `DELETE FROM sign_in_failure
         WHERE count = 0 OR (first_time <= ? AND (lock_end IS NULL OR lock_end <= ?))`,
      )
      .bind(dayBefore, time),
  ]);
  return newSessions?.results.length === 1 ? token : undefined;
}

async function endSession(db: D1Database, token: string): Promise<D1PreparedStatement> {
  return db.prepare("DELETE FROM session WHERE token_hash = ?").bind(await hash(token));
}

/** Adds one try, and starts the lock at the limit. It gives one row if the condition is true. */
function countTry(
  db: D1Database,
  key: string,
  { tries, periodMs }: Limit,
  now: Date,
  { condition, values }: { readonly condition: string; readonly values: readonly string[] },
): D1PreparedStatement {
  const isSameCount = "lock_end IS NULL AND first_time > ?3";
  return db
    .prepare(
      `INSERT INTO sign_in_failure (key, count, first_time) SELECT ?1, 1, ?2 WHERE ${condition}
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN ${isSameCount} THEN count + 1 ELSE 1 END,
         first_time = CASE WHEN ${isSameCount} THEN first_time ELSE ?2 END,
         lock_end = CASE WHEN ${isSameCount} AND count + 1 >= ?4 THEN ?5 END
       RETURNING key`,
    )
    .bind(
      key,
      now.toISOString(),
      new Date(now.getTime() - periodMs).toISOString(),
      tries,
      new Date(now.getTime() + lockMs).toISOString(),
      ...values,
    );
}

export function keyOfName(secret: string, name: string): Promise<string> {
  return keyedHash(secret, `name:${name.toLowerCase()}`);
}

export function hashPin(secret: string, pin: string, salt: string): Promise<string> {
  return keyedHash(secret, `pin:${salt}:${pin}`);
}

/** The time of this comparison does not show how many characters are right. */
function isEqual(first: string, second: string): boolean {
  const encoder = new TextEncoder();
  const [a, b] = [encoder.encode(first), encoder.encode(second)];
  return a.length === b.length && crypto.subtle.timingSafeEqual(a, b);
}

/**
 * One connection with IPv6 has at least 2^64 addresses, and an attacker can use a different one for
 * each try. The first four groups are the same for all of them.
 */
function networkOf(internetAddress: string): string {
  if (!internetAddress.includes(":")) return internetAddress;
  const [start = "", end] = internetAddress.toLowerCase().split("::");
  const groups = start.split(":");
  const lastGroups = end === undefined || end === "" ? [] : end.split(":");
  const zeros = Array.from({ length: 8 - groups.length - lastGroups.length }, () => "0");
  return [...groups, ...zeros, ...lastGroups]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, "") || "0")
    .join(":");
}

export function readRow({ id, name, roles }: StaffRow): StaffMember {
  const values: unknown = JSON.parse(roles);
  return { id, name, roles: Array.isArray(values) ? values.filter(isStaffRole) : [] };
}
