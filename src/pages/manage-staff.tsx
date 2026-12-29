import type { JSX } from "preact";
import { useRef, useState } from "preact/hooks";
import { isLastOwner, type StaffRecord } from "../shared/staff-record.ts";
import type { StaffMember } from "../shared/staff.ts";
import { endAccess, saveNewStaffMember, setPin, type SaveStaffResult } from "./api.ts";
import { ignoreTaps } from "./ignore-taps.ts";
import { BackButton } from "./screens/parts.tsx";
import { AddStaff, StaffDetail, StaffList } from "./screens/staff.tsx";
import { text } from "./text.ts";
import type { LiveQueue } from "./use-queue.ts";
import type { ChangeOfJob } from "./use-change-job.ts";
import { useShortTime } from "./use-short-time.ts";
import { useStaff, type LiveStaff } from "./use-staff.ts";

export const staffAddress = "#/staff";
const addAddress = "#/staff/add";
const memberAddressStart = "#/staff/";

function memberAddress(staffId: number): string {
  return memberAddressStart + staffId.toString();
}

export function isStaffAddress(address: string): boolean {
  return address === staffAddress || address.startsWith(memberAddressStart);
}

interface ManageStaffProps {
  /** The owner who is signed in. */
  readonly owner: StaffMember;
  readonly address: string;
  readonly queue: LiveQueue;
  readonly change: ChangeOfJob;
  readonly jobAddress: (jobId: number) => string;
  readonly isSaving: boolean;
  readonly onSaving: (isSaving: boolean) => void;
}

/** The screens of the owner for the staff. The server checks each change again. */
export function ManageStaff(props: ManageStaffProps): JSX.Element {
  const { owner, address, queue, change, jobAddress, isSaving, onSaving } = props;
  const live = useStaff();
  const { staff } = live;
  const [savedName, setSavedName] = useShortTime<string>();

  if (staff === undefined) {
    return (
      <>
        <h1>{text.staff.title}</h1>
        {!queue.isConnectionLost && <p>{text.staff.loading}</p>}
      </>
    );
  }
  if (address === addAddress) {
    return (
      <>
        <BackButton firstAddress={staffAddress} isDisabled={isSaving} />
        <AddScreen
          owner={owner}
          live={live}
          staff={staff}
          onSaving={onSaving}
          onSaved={(name) => {
            setSavedName(name);
            // "Back" must not open the form again.
            window.location.replace(staffAddress);
            ignoreTaps();
          }}
        />
      </>
    );
  }

  const member = staff.find(({ id }) => memberAddress(id) === address);
  if (member !== undefined) {
    async function save(saving: Promise<SaveStaffResult>): Promise<boolean> {
      onSaving(true);
      const result = await saving;
      onSaving(false);
      if (result.outcome === "saved") live.showSavedPerson(result.person);
      else void live.update();
      // The notice on the queue screen changes too.
      void queue.update();
      return result.outcome === "saved";
    }
    return (
      <>
        <BackButton firstAddress={staffAddress} isDisabled={isSaving} />
        <StaffDetail
          key={member.id}
          member={member}
          isLastOwner={isLastOwner(member, staff)}
          isSelf={member.id === owner.id}
          jobAddress={jobAddress}
          mechanics={queue.data?.mechanics}
          isSaving={isSaving}
          onNewPin={(pin) => save(setPin(member.id, pin, owner.id))}
          onStopAccess={() => save(endAccess(member.id, "stop", owner.id))}
          onRemove={() => save(endAccess(member.id, "remove", owner.id))}
          onMoveJob={async (job, mechanicId) => {
            onSaving(true);
            const { outcome } = await change.changeMechanic(job, mechanicId);
            onSaving(false);
            // After the last job of a removed person, the removal is complete.
            const jobsToMove = member.jobsToMove.filter(({ id }) => id !== job.id);
            if (outcome === "changed") live.showSavedPerson({ ...member, jobsToMove });
            else void live.update();
            return outcome !== "mechanic_unavailable";
          }}
        />
      </>
    );
  }
  // Also after a complete removal, and for an address with an unknown number.
  return (
    <>
      {savedName !== undefined && (
        <p class="saved" role="status">
          {text.queue.saved(savedName)}
        </p>
      )}
      <StaffList staff={staff} addAddress={addAddress} memberAddress={memberAddress} />
    </>
  );
}

interface AddScreenProps {
  readonly owner: StaffMember;
  readonly live: LiveStaff;
  readonly staff: readonly StaffRecord[];
  readonly onSaving: (isSaving: boolean) => void;
  readonly onSaved: (name: string) => void;
}

function AddScreen({ owner, live, staff, onSaving, onSaved }: AddScreenProps): JSX.Element {
  // The names when the form opens. After a lost answer, an update can bring the new person, and then
  // the same request must still go to the server.
  const [usedNames] = useState(() =>
    staff.filter(({ isRemoved }) => !isRemoved).map(({ name }) => name),
  );
  // As in the form for a new motorcycle, the same text keeps its request number, and a different text
  // also sends the numbers before it.
  const requestNumbersRef = useRef(new Map<string, string>());

  return (
    <AddStaff
      usedNames={usedNames}
      memberAddress={memberAddress}
      onAdd={async (person) => {
        const content = JSON.stringify([person.name, person.roles, person.pin]);
        const requestNumber = requestNumbersRef.current.get(content) ?? crypto.randomUUID();
        requestNumbersRef.current.set(content, requestNumber);
        const earlierRequestNumbers = [...requestNumbersRef.current.values()].filter(
          (number) => number !== requestNumber,
        );
        onSaving(true);
        const result = await saveNewStaffMember(
          { ...person, requestNumber, earlierRequestNumbers },
          owner.id,
        );
        onSaving(false);
        if ("person" in result) live.showSavedPerson(result.person);
        if (result.outcome === "saved") onSaved(result.person.name);
        return result;
      }}
    />
  );
}
