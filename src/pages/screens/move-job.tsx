import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { formatPlate } from "../../shared/plate.ts";
import { neededMechanic } from "../../shared/queue-rules.ts";
import type { StaffName } from "../../shared/staff.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { Job } from "./job.ts";
import { Field, focusFirstError, readText } from "./parts.tsx";

/** `mechanicId` is `null` for "Siapa saja". The answer is `false` if the mechanic cannot get jobs. */
export type MoveJobTo = (mechanicId: number | null) => boolean | Promise<boolean>;

interface MoveJobProps {
  readonly job: Pick<Job, "plate" | "status" | "namedMechanic" | "repairMechanic">;
  /** The mechanics who can get a job. */
  readonly mechanics: readonly StaffName[];
  /** The page saves a change. */
  readonly isSaving?: boolean;
  readonly onMove: MoveJobTo;
}

const inputName = "mechanic";
const anyMechanic = "any";

/** Gives the job to a different mechanic. Only a waiting job can be without a mechanic. */
export function MoveJob({ job, mechanics, isSaving = false, onMove }: MoveJobProps): JSX.Element {
  const [error, setError] = useState<string>();
  const [isMoving, setIsMoving] = useState(false);
  const needed = neededMechanic(job.status);
  const oldMechanic = needed === undefined ? null : job[needed];
  const canRemoveName = needed === "namedMechanic" && oldMechanic !== null;

  async function submit(form: HTMLFormElement): Promise<void> {
    const choice = readText(new FormData(form), inputName);
    if (choice === "") {
      setError(text.jobForm.chooseMechanic);
      focusFirstError(form, [inputName]);
      return;
    }
    setError(undefined);
    setIsMoving(true);
    const isAvailable = await onMove(choice === anyMechanic ? null : Number(choice));
    // The next job, with the same button, can now be at the place of this one.
    ignoreTaps();
    setIsMoving(false);
    if (!isAvailable) setError(text.moveJob.unavailable);
  }

  return (
    <form
      class="move-job"
      aria-label={`${text.moveJob.submit} ${formatPlate(job.plate)}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      <Field label={text.moveJob.to} error={error}>
        {(attributes) => (
          <select {...attributes} name={inputName} disabled={isSaving || isMoving}>
            <option value="">{text.jobForm.chooseMechanic}</option>
            {canRemoveName && <option value={anyMechanic}>{text.jobForm.anyMechanic}</option>}
            {mechanics
              .filter(({ id }) => id !== oldMechanic?.id)
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        )}
      </Field>
      <button type="submit" class="second" disabled={isSaving || isMoving}>
        {isMoving ? text.saving : text.moveJob.submit}
      </button>
    </form>
  );
}
