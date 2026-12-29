import type { QueueJob } from "../shared/job.ts";
import { needsMechanic } from "../shared/queue-rules.ts";
import {
  isRemovalComplete,
  type NewStaffMember,
  type StaffRecord,
} from "../shared/staff-record.ts";
import { normalizeName, type StaffName } from "../shared/staff.ts";
import {
  availableMechanics,
  findSender,
  hashPin,
  keyOfName,
  readRow,
  type Phone,
  type StaffRow,
} from "./access.ts";
import { hash, randomHex } from "./hash.ts";
import { listOpenJobs } from "./jobs.ts";

interface RecordRow extends StaffRow {
  readonly accessStopped: number;
  readonly isRemoved: number;
}

/**
 * The sign-in of the owner can end between its check and the change, for example because a different
 * owner stops it. Each change has this condition in its statement, so that it then changes nothing.
 */
const senderIsSignedIn = "EXISTS (SELECT 1 FROM session WHERE token_hash = ?1)";
const ownersWithAccess = `SELECT id FROM staff WHERE pin_hash IS NOT NULL
  AND EXISTS (SELECT 1 FROM json_each(roles) WHERE value = 'owner')`;

/**
 * The owner did not see that an earlier try is saved, and changed the form. ?2 is the list of the
 * request numbers of the earlier tries.
 */
const isOfEarlierTry = `removed_time IS NULL
  AND request_number IN (SELECT value FROM json_each(?2))`;

/** The other statements of a batch have it, so that they do nothing if the new PIN is not saved. */
const pinIsSaved = "EXISTS (SELECT 1 FROM staff WHERE pin_salt = ?1)";

/** The active staff, and each removed person whom a job still needs. */
export async function listStaff(db: D1Database): Promise<readonly StaffRecord[]> {
  const records = await readRecords(db);
  return records.filter((person) => !isRemovalComplete(person));
}

/** The jobs that need another mechanic, because their mechanic has no access any more. */
export async function findJobsToMove(
  db: D1Database,
  jobs: readonly QueueJob[],
): Promise<readonly QueueJob[]> {
  const { results } = await db
    .prepare("SELECT id FROM staff WHERE pin_hash IS NULL")
    .all<{ readonly id: number }>();
  return jobs.filter((job) => results.some(({ id }) => needsMechanic(job, id)));
}

/** The mechanics who can get a job. */
export async function listMechanics(db: D1Database): Promise<readonly StaffName[]> {
  const { results } = await db.prepare(`${availableMechanics} ORDER BY id`).all<StaffName>();
  return results;
}

export type AddStaffResult =
  /** "earlier_try_saved": the person has the first text of the form, and not the text of this request. */
  | { readonly outcome: "saved" | "earlier_try_saved"; readonly person: StaffRecord }
  | { readonly outcome: "name_taken" | "not_signed_in" };

export async function addStaff(
  { DB: db, PIN_SECRET: secret }: Env,
  input: NewStaffMember,
  sender: Phone,
  now: Date,
): Promise<AddStaffResult> {
  const name = normalizeName(input.name);
  const pinSalt = randomHex(16);
  const pinHash = await hashPin(secret, input.pin, pinSalt);
  const earlierRequestNumbers = JSON.stringify(input.earlierRequestNumbers);
  await db.batch([
    // It conflicts with an active person of the same name, or with the same request before.
    db
      .prepare(
        `INSERT INTO staff (name, roles, pin_hash, pin_salt, request_number)
         SELECT ?3, ?4, ?5, ?6, ?7 WHERE ${senderIsSignedIn}
           AND NOT EXISTS (SELECT 1 FROM staff WHERE ${isOfEarlierTry})
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        await tokenHashOf(sender),
        earlierRequestNumbers,
        name,
        JSON.stringify(input.roles),
        pinHash,
        pinSalt,
        input.requestNumber,
      ),
    await openLock(db, secret, name, pinSalt),
  ]);
  const row = await db
    .prepare(
      `SELECT id, request_number = ?1 AS isOfThisTry FROM staff
       WHERE request_number = ?1 OR (${isOfEarlierTry})
       ORDER BY isOfThisTry DESC LIMIT 1`,
    )
    .bind(input.requestNumber, earlierRequestNumbers)
    .first<{ readonly id: number; readonly isOfThisTry: number }>();
  const person = row === null ? undefined : await findRecord(db, row.id);
  if (person !== undefined) {
    return { outcome: row?.isOfThisTry === 1 ? "saved" : "earlier_try_saved", person };
  }
  const isSignedIn = (await findSender(db, sender, now)) !== null;
  return { outcome: isSignedIn ? "name_taken" : "not_signed_in" };
}

export type ChangeStaffResult =
  | { readonly outcome: "changed"; readonly person: StaffRecord }
  | { readonly outcome: "unknown_person" | "last_owner" | "not_signed_in" };

/** Ends the sign-ins with the old PIN. A person whose access is stopped gets it again. */
export async function setPin(
  { DB: db, PIN_SECRET: secret }: Env,
  staffId: number,
  pin: string,
  sender: Phone,
  now: Date,
): Promise<ChangeStaffResult> {
  const person = await findRecord(db, staffId);
  if (person === undefined) return { outcome: "unknown_person" };
  const pinSalt = randomHex(16);
  const pinHash = await hashPin(secret, pin, pinSalt);
  const senderHash = await tokenHashOf(sender);
  const [changedRows] = await db.batch([
    db
      .prepare(
        `UPDATE staff SET pin_hash = ?3, pin_salt = ?4
         WHERE id = ?2 AND removed_time IS NULL AND ${senderIsSignedIn} RETURNING id`,
      )
      .bind(senderHash, staffId, pinHash, pinSalt),
    // An owner who changes their own PIN stays signed in on this phone.
    db
      .prepare(`DELETE FROM session WHERE staff_id = ?2 AND token_hash <> ?3 AND ${pinIsSaved}`)
      .bind(pinSalt, staffId, senderHash),
    await openLock(db, secret, person.name, pinSalt),
  ]);
  return readResult(db, staffId, changedRows, sender, now);
}

/** Ends all sign-ins of the person. The old PIN does not work any more. */
export function stopAccess(
  db: D1Database,
  staffId: number,
  sender: Phone,
  now: Date,
): Promise<ChangeStaffResult> {
  return endAccess(db, staffId, null, sender, now);
}

/** Stops the access, and takes the name out of the lists of active staff. */
export function removeStaff(
  db: D1Database,
  staffId: number,
  sender: Phone,
  now: Date,
): Promise<ChangeStaffResult> {
  return endAccess(db, staffId, now.toISOString(), sender, now);
}

async function endAccess(
  db: D1Database,
  staffId: number,
  removedTime: string | null,
  sender: Phone,
  now: Date,
): Promise<ChangeStaffResult> {
  const [changedRows] = await db.batch([
    // The check for the last owner is in the statement, because two owners can stop each other at the
    // same moment.
    db
      .prepare(
        `UPDATE staff
         SET pin_hash = NULL, pin_salt = NULL, removed_time = coalesce(removed_time, ?3)
         WHERE id = ?2 AND ${senderIsSignedIn}
           AND (pin_hash IS NULL OR id NOT IN (${ownersWithAccess})
             OR (SELECT count(*) FROM (${ownersWithAccess})) > 1)
         RETURNING id`,
      )
      .bind(await tokenHashOf(sender), staffId, removedTime),
    db.prepare("DELETE FROM session WHERE changes() = 1 AND staff_id = ?").bind(staffId),
  ]);
  return readResult(db, staffId, changedRows, sender, now);
}

async function readResult(
  db: D1Database,
  staffId: number,
  changedRows: D1Result | undefined,
  sender: Phone,
  now: Date,
): Promise<ChangeStaffResult> {
  const person = await findRecord(db, staffId);
  if (changedRows?.results.length === 1 && person !== undefined) {
    return { outcome: "changed", person };
  }
  if ((await findSender(db, sender, now)) === null) return { outcome: "not_signed_in" };
  // Nobody can change a removed person.
  return { outcome: person?.isRemoved === false ? "last_owner" : "unknown_person" };
}

async function findRecord(db: D1Database, staffId: number): Promise<StaffRecord | undefined> {
  return (await readRecords(db)).find(({ id }) => id === staffId);
}

/** All people, also the removed ones. */
async function readRecords(db: D1Database): Promise<readonly StaffRecord[]> {
  const [{ results }, jobs] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, roles, pin_hash IS NULL AS accessStopped,
           removed_time IS NOT NULL AS isRemoved
         FROM staff ORDER BY id`,
      )
      .all<RecordRow>(),
    listOpenJobs(db),
  ]);
  return results.map((row) => {
    const accessStopped = row.accessStopped === 1;
    return {
      ...readRow(row),
      accessStopped,
      isRemoved: row.isRemoved === 1,
      jobsToMove: accessStopped ? jobs.filter((job) => needsMechanic(job, row.id)) : [],
    };
  });
}

/** The person can sign in with the new PIN immediately, also after five wrong PINs. */
async function openLock(
  db: D1Database,
  secret: string,
  name: string,
  pinSalt: string,
): Promise<D1PreparedStatement> {
  return db
    .prepare(`DELETE FROM sign_in_failure WHERE key = ?2 AND ${pinIsSaved}`)
    .bind(pinSalt, await keyOfName(secret, name));
}

/** The server checked the sign-in of this phone, so it has a token. */
function tokenHashOf({ token = "" }: Phone): Promise<string> {
  return hash(token);
}
