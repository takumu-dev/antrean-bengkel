import { useEffect, useState } from "preact/hooks";
import { staffRoles, type StaffRole } from "../screens/staff-member.ts";

const staffScreens = {
  "sign-in": staffRoles,
  queue: staffRoles,
  job: staffRoles,
  "my-work": ["mechanic"],
  add: ["front_desk", "owner"],
  correct: ["front_desk", "owner"],
  qr: ["front_desk", "owner"],
  search: ["front_desk", "owner"],
  report: ["owner"],
  staff: ["owner"],
  "staff-member": ["owner"],
  "add-staff": ["owner"],
} as const satisfies Record<string, readonly StaffRole[]>;

export type StaffScreen = keyof typeof staffScreens;

/**
 * The part of the address after "#", for example `#/front-desk/job/888`. The server does not see it,
 * so one file serves all sample screens, and the "back" button of the phone works.
 */
export type Address =
  | { readonly role: "start" | "tv" }
  | { readonly role: "customer"; readonly value: string }
  | { readonly role: StaffRole; readonly screen: StaffScreen; readonly value: string };

const roleParts = {
  "front-desk": "front_desk",
  mechanic: "mechanic",
  owner: "owner",
} as const satisfies Record<string, StaffRole>;

export function staffAddress(
  role: StaffRole,
  screen: StaffScreen,
  value?: number | string,
): string {
  const rolePart = role.replace("_", "-");
  return `#/${rolePart}/${screen}${value === undefined ? "" : `/${value.toString()}`}`;
}

export function customerAddress(jobId: number): string {
  return `#/customer/${jobId.toString()}`;
}

export const tvAddress = "#/tv";
export const startAddress = "#/";

/** An unknown address gives the start page. */
function readAddress(hash: string): Address {
  const [, rolePart = "", second = "", value = ""] = hash.split("/");
  if (rolePart === "tv") return { role: "tv" };
  if (rolePart === "customer") return { role: "customer", value: second };
  if (!isKey(roleParts, rolePart) || !isKey(staffScreens, second)) return { role: "start" };
  const role = roleParts[rolePart];
  const permittedRoles: readonly StaffRole[] = staffScreens[second];
  return permittedRoles.includes(role) ? { role, screen: second, value } : { role: "start" };
}

function isKey<T extends object>(object: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(object, key);
}

export function useAddress(): Address {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    function follow(): void {
      setHash(window.location.hash);
      // A new screen starts at its top.
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  }, []);
  return readAddress(hash);
}
