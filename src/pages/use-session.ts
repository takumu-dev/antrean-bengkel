import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { StaffMember } from "../shared/staff.ts";
import { fetchSession, onRefusedSignIn } from "./api.ts";
import { ignoreTaps } from "./ignore-taps.ts";
import { startRegularUpdates } from "./regular-updates.ts";
import { failuresOfLostConnection, updateIntervalMs } from "./use-queue.ts";

type Person = StaffMember | "signed_out";

export interface Session {
  /** `undefined` before the first answer of the server. */
  readonly person: Person | undefined;
  readonly isConnectionLost: boolean;
  /** Call this after a sign-in or a sign-out. */
  readonly setPerson: (person: Person) => void;
}

/** Who is signed in on this phone. Scripts cannot read the cookie, so only the server knows it. */
export function useSession(): Session {
  const [person, setPersonState] = useState<Person>();
  const personRef = useRef<Person>(undefined);
  const [failures, setFailures] = useState(0);
  const changesRef = useRef(0);

  const setPerson = useCallback((newPerson: Person) => {
    changesRef.current += 1;
    // The second of two fast taps must not press what the next screen has at the same place.
    const old = personRef.current;
    if (old !== undefined && idOf(old) !== idOf(newPerson)) ignoreTaps();
    personRef.current = newPerson;
    setPersonState(newPerson);
  }, []);

  const check = useCallback(async () => {
    const changes = changesRef.current;
    const answer = await fetchSession();
    // The answer is older than a sign-in or a sign-out on this page.
    if (changes !== changesRef.current) return;
    if (answer === undefined) setFailures((count) => count + 1);
    else setPerson(answer);
  }, [setPerson]);

  const isKnown = person !== undefined;
  useEffect(() => {
    if (isKnown) return undefined;
    return startRegularUpdates(() => void check(), updateIntervalMs);
  }, [isKnown, check]);

  // The sign-in ended, or another tab of this browser has a new one.
  useEffect(() => onRefusedSignIn(() => void check()), [check]);

  return { person, isConnectionLost: failures >= failuresOfLostConnection, setPerson };
}

function idOf(person: Person): number | undefined {
  return person === "signed_out" ? undefined : person.id;
}
