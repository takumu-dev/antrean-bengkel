import type { JSX } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";
import type { StaffJob } from "../../shared/job.ts";
import type { NewStaffMember, StaffRecord } from "../../shared/staff-record.ts";
import {
  isStaffRole,
  longestStaffName,
  normalizeName,
  staffRoles,
  type StaffName,
} from "../../shared/staff.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import { JobsToMove } from "./jobs-to-move.tsx";
import { MoveJob, type MoveJobTo } from "./move-job.tsx";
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
  /** The mechanics who can get a job. Until the page has this list, nobody can move a job. */
  readonly mechanics: readonly StaffName[] | undefined;
  /** The page saves a change. */
  readonly isSaving?: boolean;
  readonly onNewPin: (pin: string) => Saved;
  readonly onStopAccess: () => Saved;
  readonly onRemove: () => Saved;
  readonly onMoveJob: (job: StaffJob, ...to: Parameters<MoveJobTo>) => ReturnType<MoveJobTo>;
}

type StaffChange = "new_pin" | "stop" | "remove";

interface LastSave {
  readonly change: StaffChange;
  readonly state: "saving" | "failed";
}

export function StaffDetail(props: StaffDetailProps): JSX.Element {
  const { member, isLastOwner, isSelf, jobAddress, mechanics, isSaving = false } = props;
  const { accessStopped, isRemoved, jobsToMove } = member;
  const [step, setStep] = useState<"none" | "pin_changed" | StaffChange>("none");
  const [lastSave, setLastSave] = useState<LastSave>();
  const permitted = {
    new_pin: !isRemoved,
    stop: !accessStopped && !isLastOwner,
    remove: !isRemoved && !isLastOwner,
  };

  // The page opens, or a change by this or a different person puts other buttons below the finger.
  const jobIds = jobsToMove.map(({ id }) => id).join();
  useLayoutEffect(ignoreTaps, [accessStopped, isRemoved, isLastOwner, jobIds]);

  function close(): void {
    setStep("none");
  }

  function isSavingNow(change: StaffChange): boolean {
    return lastSave?.state === "saving" && lastSave.change === change;
  }

  async function save(change: StaffChange, isSaved: Saved): Promise<void> {
    setLastSave({ change, state: "saving" });
    // The form of the PIN stays, so that its text is not lost.
    if (change !== "new_pin") close();
    const succeeds = await isSaved;
    ignoreTaps();
    setLastSave(succeeds ? undefined : { change, state: "failed" });
    if (succeeds && change === "new_pin") setStep("pin_changed");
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
          {isSavingNow("stop") ? text.saving : text.staff.stopAccess}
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
          {isSavingNow("remove") ? text.saving : text.staff.remove}
        </button>
      )}
      {/* If only the answer was lost, the next update shows a stop or a removal, but not a new PIN. */}
      {lastSave?.state === "failed" && permitted[lastSave.change] && (
        <p ref={showWholeMessage} class="error" role="alert">
          {lastSave.change === "new_pin" ? text.staff.pinPossiblySaved : text.notSaved}
        </p>
      )}
      {jobsToMove.length > 0 && (
        <>
          <h2>{text.staff.jobsToMove}</h2>
          <JobsToMove jobs={jobsToMove} jobAddress={jobAddress}>
            {(job) =>
              mechanics !== undefined && (
                <MoveJob
                  job={job}
                  mechanics={mechanics}
                  isSaving={isSaving}
                  onMove={(mechanicId) => props.onMoveJob(job, mechanicId)}
                />
              )
            }
          </JobsToMove>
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

type NewPerson = Pick<NewStaffMember, "name" | "roles" | "pin">;

type AddResult =
  | { readonly outcome: "saved" | "name_taken" | "not_saved" }
  | { readonly outcome: "earlier_try_saved"; readonly person: StaffName };

type AddState =
  | { readonly step: "typing" | "saving" | "not_saved" }
  /** An earlier try of this form is saved, but the phone did not get the answer. */
  | { readonly step: "earlier_try_saved"; readonly person: StaffName };

interface AddStaffProps {
  readonly usedNames: readonly string[];
  /** After "saved", it goes to the next screen. */
  readonly onAdd: (person: NewPerson) => AddResult | Promise<AddResult>;
  readonly memberAddress: (staffId: number) => string;
}

export function AddStaff({ usedNames, onAdd, memberAddress }: AddStaffProps): JSX.Element {
  const [errors, setErrors] = useState<Partial<Record<keyof NewPerson, string>>>({});
  const [state, setState] = useState<AddState>({ step: "typing" });
  const isSaving = state.step === "saving";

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
    setState({ step: "typing" });
    const names = Object.keys(newErrors);
    if (names.length > 0) {
      focusFirstError(element, names);
      return;
    }
    setState({ step: "saving" });
    const result = await onAdd({ name, roles, pin });
    if (result.outcome === "earlier_try_saved") {
      setState({ step: result.outcome, person: result.person });
      return;
    }
    setState({ step: result.outcome === "not_saved" ? "not_saved" : "typing" });
    if (result.outcome === "name_taken") {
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
      {state.step === "not_saved" && (
        <p ref={showWholeMessage} class="error" role="alert">
          {text.notSaved}
        </p>
      )}
      {state.step === "earlier_try_saved" && (
        <div ref={showWholeMessage}>
          <p class="error" role="alert">
            {text.staff.firstTextIsSaved}
          </p>
          <a class="button second" href={memberAddress(state.person.id)}>
            {state.person.name}
          </a>
        </div>
      )}
    </>
  );
}
