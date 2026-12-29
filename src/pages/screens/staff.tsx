import type { JSX } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";
import type { NewStaffMember, StaffRecord } from "../../shared/staff-record.ts";
import { isStaffRole, longestStaffName, normalizeName, staffRoles } from "../../shared/staff.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import { JobsToMove } from "./jobs-to-move.tsx";
import {
  Field,
  NewPinField,
  Question,
  findPinError,
  focusFirstError,
  readText,
  rolesOf,
  showWholeMessage,
} from "./parts.tsx";

interface StaffListProps {
  readonly staff: readonly StaffRecord[];
  readonly addAddress: string;
  readonly memberAddress: (id: number) => string;
  /** `undefined` as long as the app has no page for the TV. */
  readonly tv?: TvAddressProps;
}

export function StaffList({ staff, addAddress, memberAddress, tv }: StaffListProps): JSX.Element {
  const activeStaff = staff.filter(({ isRemoved }) => !isRemoved);
  const removedStaff = staff.filter(({ isRemoved }) => isRemoved);

  return (
    <>
      <h1>{text.staff.title}</h1>
      <a class="button" href={addAddress}>
        {text.staff.add}
      </a>
      {removedStaff.length > 0 && (
        <section aria-label={text.staff.removalNotComplete}>
          <h2>{text.staff.removalNotComplete}</h2>
          {removedStaff.map((member) => (
            <a key={member.id} class="card cancelled" href={memberAddress(member.id)}>
              <strong>{member.name}</strong>
              <span class="stopped">{text.staff.endOfRemoval}</span>
            </a>
          ))}
          <h2>{text.staff.title}</h2>
        </section>
      )}
      {activeStaff.map((member) => (
        <a key={member.id} class="card" href={memberAddress(member.id)}>
          <strong>{member.name}</strong>
          <span>{rolesOf(member)}</span>
          {member.accessStopped && <span class="stopped">{text.staff.accessStopped}</span>}
        </a>
      ))}
      {tv !== undefined && <TvAddress {...tv} />}
    </>
  );
}

interface TvAddressProps {
  /** The address without "https://", because a person types it with a remote control. */
  readonly address: string;
  readonly openAddress: string;
  readonly onNewAddress: () => void;
}

function TvAddress({ address, openAddress, onNewAddress }: TvAddressProps): JSX.Element {
  const [asks, setAsks] = useState(false);
  return (
    <>
      <h2>{text.staff.tvAddress}</h2>
      <p>{text.staff.tvExplanation}</p>
      <p class="address">{address}</p>
      <a class="button second" href={openAddress}>
        {text.staff.openTv}
      </a>
      <button
        type="button"
        class="second"
        onClick={() => {
          setAsks(true);
        }}
      >
        {text.staff.newTvAddress}
      </button>
      {asks && (
        <Question
          question={text.staff.newTvQuestion}
          yes={text.staff.yesNewTv}
          onYes={() => {
            setAsks(false);
            onNewAddress();
          }}
          onNo={() => {
            setAsks(false);
          }}
        />
      )}
    </>
  );
}

/** `true` if the change is saved. */
type Saved = boolean | Promise<boolean>;

interface StaffDetailProps {
  readonly member: StaffRecord;
  readonly isLastOwner: boolean;
  /** The owner looks at their own page. */
  readonly isSelf: boolean;
  readonly jobAddress: (jobId: number) => string;
  /** The page saves a change. */
  readonly isSaving?: boolean;
  readonly onNewPin: (pin: string) => Saved;
  readonly onStopAccess: () => Saved;
  readonly onRemove: () => Saved;
}

type StaffChange = "new_pin" | "stop" | "remove";

export function StaffDetail(props: StaffDetailProps): JSX.Element {
  const { member, isLastOwner, isSelf, jobAddress, isSaving = false } = props;
  const { accessStopped, isRemoved } = member;
  const [step, setStep] = useState<"none" | "pin_changed" | StaffChange>("none");
  const [savingChange, setSavingChange] = useState<StaffChange>();
  const [failedChange, setFailedChange] = useState<StaffChange>();
  const permitted = {
    new_pin: !isRemoved,
    stop: !accessStopped && !isLastOwner,
    remove: !isRemoved && !isLastOwner,
  };

  // The page opens, or a change by this or a different owner puts other buttons below the finger.
  useLayoutEffect(ignoreTaps, [accessStopped, isRemoved, isLastOwner]);

  function close(): void {
    setStep("none");
  }

  async function save(change: StaffChange, isSaved: Saved): Promise<void> {
    setFailedChange(undefined);
    setSavingChange(change);
    // The form of the PIN stays, so that its text is not lost.
    if (change !== "new_pin") close();
    const succeeds = await isSaved;
    ignoreTaps();
    setSavingChange(undefined);
    if (!succeeds) setFailedChange(change);
    else if (change === "new_pin") setStep("pin_changed");
  }

  return (
    <>
      <h1>{member.name}</h1>
      <p>{rolesOf(member)}</p>
      <p role="status">
        {step === "pin_changed" && !accessStopped && text.staff.pinChanged}
        {accessStopped && (
          <span class="stopped">
            {isRemoved ? text.staff.endOfRemoval : text.staff.accessStopped}
          </span>
        )}
      </p>
      {permitted.new_pin &&
        (step === "new_pin" ? (
          <NewPin
            hint={isSelf ? text.staff.newOwnPinHint : text.staff.newPinHint}
            isSaving={isSaving}
            onSubmit={(pin) => void save("new_pin", props.onNewPin(pin))}
          />
        ) : (
          <button
            type="button"
            disabled={isSaving}
            onClick={() => {
              setStep("new_pin");
            }}
          >
            {text.staff.newPin}
          </button>
        ))}
      {isLastOwner && <p>{text.staff.lastOwner}</p>}
      {permitted.stop && (
        <button
          type="button"
          class="danger"
          disabled={isSaving}
          onClick={() => {
            setStep("stop");
          }}
        >
          {savingChange === "stop" ? text.saving : text.staff.stopAccess}
        </button>
      )}
      {permitted.remove && (
        <button
          type="button"
          class="danger"
          disabled={isSaving}
          onClick={() => {
            setStep("remove");
          }}
        >
          {savingChange === "remove" ? text.saving : text.staff.remove}
        </button>
      )}
      {/* If only the answer was lost, the next update shows that the change is saved. */}
      {failedChange !== undefined && permitted[failedChange] && (
        <p ref={showWholeMessage} class="error" role="alert">
          {text.notSaved}
        </p>
      )}
      {member.jobsToMove.length > 0 && (
        <>
          <h2>{text.staff.jobsToMove}</h2>
          <JobsToMove jobs={member.jobsToMove} jobAddress={jobAddress} />
        </>
      )}

      {step === "stop" && permitted.stop && (
        <Question
          question={text.staff.stopQuestion(member.name)}
          yes={text.staff.yesStop}
          onYes={() => void save("stop", props.onStopAccess())}
          onNo={close}
        />
      )}
      {step === "remove" && permitted.remove && (
        <Question
          question={text.staff.removeQuestion(member.name)}
          yes={text.staff.yesRemove}
          onYes={() => void save("remove", props.onRemove())}
          onNo={close}
        />
      )}
    </>
  );
}

interface NewPinProps {
  readonly hint: string;
  readonly isSaving: boolean;
  readonly onSubmit: (pin: string) => void;
}

function NewPin({ hint, isSaving, onSubmit }: NewPinProps): JSX.Element {
  const [error, setError] = useState<string>();
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const pin = readText(new FormData(event.currentTarget), "pin");
        const newError = findPinError(pin);
        setError(newError);
        if (newError === undefined) onSubmit(pin);
      }}
    >
      <NewPinField error={error} hint={hint} isSaving={isSaving} />
      <button type="submit" disabled={isSaving}>
        {isSaving ? text.saving : text.save}
      </button>
    </form>
  );
}

type NewPerson = Omit<NewStaffMember, "requestNumber">;
type AddOutcome = "saved" | "name_taken" | "not_saved";

interface AddStaffProps {
  readonly usedNames: readonly string[];
  /** After "saved", it goes to the next screen. */
  readonly onAdd: (person: NewPerson) => AddOutcome | Promise<AddOutcome>;
}

export function AddStaff({ usedNames, onAdd }: AddStaffProps): JSX.Element {
  const [errors, setErrors] = useState<Partial<Record<keyof NewPerson, string>>>({});
  const [hasFailed, setHasFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  async function submit(element: HTMLFormElement): Promise<void> {
    const form = new FormData(element);
    const name = normalizeName(readText(form, "name"));
    const roles = form.getAll("roles").filter(isStaffRole);
    const pin = readText(form, "pin");

    const newErrors: typeof errors = {};
    const isUsed = usedNames.some((used) => used.toLowerCase() === name.toLowerCase());
    if (name === "") newErrors.name = text.required;
    else if (isUsed) newErrors.name = text.staff.nameTaken;
    if (roles.length === 0) newErrors.roles = text.staff.chooseRole;
    const pinError = findPinError(pin);
    if (pinError !== undefined) newErrors.pin = pinError;

    setErrors(newErrors);
    setHasFailed(false);
    const names = Object.keys(newErrors);
    if (names.length > 0) {
      focusFirstError(element, names);
      return;
    }
    setIsSaving(true);
    const outcome = await onAdd({ name, roles, pin });
    setIsSaving(false);
    setHasFailed(outcome === "not_saved");
    if (outcome === "name_taken") {
      setErrors({ name: text.staff.nameTaken });
      focusFirstError(element, ["name"]);
    }
  }

  return (
    <>
      <h1>{text.staff.add}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <Field label={text.staff.name} error={errors.name}>
          {(attributes) => (
            <input
              {...attributes}
              name="name"
              readOnly={isSaving}
              maxLength={longestStaffName}
              autocomplete="off"
            />
          )}
        </Field>
        <fieldset>
          <legend>{text.staff.roles}</legend>
          {staffRoles.map((role) => (
            <label key={role} class="choice">
              <input type="checkbox" name="roles" value={role} disabled={isSaving} />
              {text.roles[role]}
            </label>
          ))}
          {errors.roles !== undefined && <p class="error">{errors.roles}</p>}
        </fieldset>
        <NewPinField error={errors.pin} isSaving={isSaving} />
        <button type="submit" disabled={isSaving}>
          {isSaving ? text.saving : text.staff.add}
        </button>
      </form>
      {hasFailed && (
        <p ref={showWholeMessage} class="error" role="alert">
          {text.notSaved}
        </p>
      )}
    </>
  );
}
