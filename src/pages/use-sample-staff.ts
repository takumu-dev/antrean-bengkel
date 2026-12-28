import { useEffect, useState } from "preact/hooks";
import type { StaffMember } from "../shared/staff.ts";
import { fetchSampleStaff } from "./api.ts";
import { startRegularUpdates } from "./regular-updates.ts";
import { updateIntervalMs } from "./use-queue.ts";

const storageKey = "staffId";

interface SampleStaff {
  readonly staff: readonly StaffMember[];
  /** `undefined` before the server sends the list. */
  readonly person: StaffMember | undefined;
  readonly select: (staffId: number) => void;
}

/** A tester selects who they are, and the phone remembers it. The sign-in will replace this. */
export function useSampleStaff(): SampleStaff {
  const [staff, setStaff] = useState<readonly StaffMember[]>();
  const [staffId, setStaffId] = useState(() => Number(localStorage.getItem(storageKey)));

  useEffect(() => {
    if (staff !== undefined) return undefined;
    return startRegularUpdates(() => void fetchSampleStaff().then(setStaff), updateIntervalMs);
  }, [staff]);

  return {
    staff: staff ?? [],
    person: staff?.find(({ id }) => id === staffId) ?? staff?.[0],
    select: (newStaffId) => {
      localStorage.setItem(storageKey, newStaffId.toString());
      setStaffId(newStaffId);
    },
  };
}
