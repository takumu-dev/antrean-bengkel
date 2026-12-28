import { isStaffRole, staffIdHeader, type StaffMember } from "../shared/staff.ts";

interface StaffRow {
  readonly id: number;
  readonly name: string;
  readonly roles: string;
}

export async function listStaff(db: D1Database): Promise<readonly StaffMember[]> {
  const { results } = await db
    .prepare("SELECT id, name, roles FROM staff ORDER BY id")
    .all<StaffRow>();
  return results.map(readRow);
}

/**
 * The staff member who sends this request, or `null`. There is no sign-in yet, so the server believes
 * the page. This is only for sample data.
 */
export async function findSender(db: D1Database, request: Request): Promise<StaffMember | null> {
  const row = await db
    .prepare("SELECT id, name, roles FROM staff WHERE id = ?")
    .bind(request.headers.get(staffIdHeader))
    .first<StaffRow>();
  return row === null ? null : readRow(row);
}

function readRow({ id, name, roles }: StaffRow): StaffMember {
  const values: unknown = JSON.parse(roles);
  return { id, name, roles: Array.isArray(values) ? values.filter(isStaffRole) : [] };
}
