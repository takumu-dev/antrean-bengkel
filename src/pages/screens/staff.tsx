import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { isStaffRole, staffRoles, type StaffRole } from "../../shared/staff.ts";
import { text } from "../text.ts";
import { Field, Question, focusFirstError, readText } from "./parts.tsx";
import type { StaffMember } from "./staff-member.ts";

interface StaffListProps {
  readonly staff: readonly StaffMember[];
  readonly addAddress: string;
  readonly memberAddress: (id: number) => string;
  /** The address without "https://", because a person types it with a remote control. */
  readonly tvAddress: string;
  readonly openTvAddress: string;
  readonly onNewTvAddress: () => void;
}

export function StaffList(props: StaffListProps): JSX.Element {
  const [asks, setAsks] = useState(false);
  return (
    <>
      <h1>{text.staff.title}</h1>
      <a class="button" href={props.addAddress}>
        {text.staff.add}
      </a>
      {props.staff.map((member) => (
        <a key={member.id} class="card" href={props.memberAddress(member.id)}>
          <strong>{member.name}</strong>
          <span>{rolesOf(member)}</span>
          {member.accessStopped && <span class="stopped">{text.staff.accessStopped}</span>}
        </a>
      ))}

      <h2>{text.staff.tvAddress}</h2>
      <p>{text.staff.tvExplanation}</p>
      <p class="address">{props.tvAddress}</p>
      <a class="button second" href={props.openTvAddress}>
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
            props.onNewTvAddress();
          }}
          onNo={() => {
            setAsks(false);
          }}
        />
      )}
    </>
  );
}

interface StaffDetailProps {
  readonly member: StaffMember;
  /** The shop always keeps one owner who can sign in. */
  readonly isLastOwner: boolean;
  readonly onNewPin: (pin: string) => void;
  readonly onStopAccess: () => void;
  readonly onRemove: () => void;
}

export function StaffDetail(props: StaffDetailProps): JSX.Element {
  const { member, isLastOwner } = props;
  const [step, setStep] = useState<"none" | "new_pin" | "pin_changed" | "stop" | "remove">("none");
  function close(): void {
    setStep("none");
  }

  return (
    <>
      <h1>{member.name}</h1>
      <p>{rolesOf(member)}</p>
      <p role="status">
        {step === "pin_changed" && text.staff.pinChanged}
        {member.accessStopped && <span class="stopped">{text.staff.accessStopped}</span>}
      </p>
      {step === "new_pin" ? (
        <NewPin
          onSubmit={(pin) => {
            props.onNewPin(pin);
            setStep("pin_changed");
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setStep("new_pin");
          }}
        >
          {text.staff.newPin}
        </button>
      )}
      {isLastOwner ? (
        <p>{text.staff.lastOwner}</p>
      ) : (
        <>
          {!member.accessStopped && (
            <button
              type="button"
              class="danger"
              onClick={() => {
                setStep("stop");
              }}
            >
              {text.staff.stopAccess}
            </button>
          )}
          <button
            type="button"
            class="danger"
            onClick={() => {
              setStep("remove");
            }}
          >
            {text.staff.remove}
          </button>
        </>
      )}

      {step === "stop" && (
        <Question
          question={text.staff.stopQuestion(member.name)}
          yes={text.staff.yesStop}
          onYes={() => {
            close();
            props.onStopAccess();
          }}
          onNo={close}
        />
      )}
      {step === "remove" && (
        <Question
          question={text.staff.removeQuestion(member.name)}
          yes={text.staff.yesRemove}
          onYes={props.onRemove}
          onNo={close}
        />
      )}
    </>
  );
}

function NewPin({ onSubmit }: { readonly onSubmit: (pin: string) => void }): JSX.Element {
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
      <PinField error={error} hint={text.staff.newPinHint} />
      <button type="submit">{text.save}</button>
    </form>
  );
}

export interface NewStaffMember {
  readonly name: string;
  readonly roles: readonly StaffRole[];
  readonly pin: string;
}

interface AddStaffProps {
  readonly usedNames: readonly string[];
  readonly onAdd: (member: NewStaffMember) => void;
}

export function AddStaff({ usedNames, onAdd }: AddStaffProps): JSX.Element {
  const [errors, setErrors] = useState<Partial<Record<"name" | "roles" | "pin", string>>>({});

  function submit(element: HTMLFormElement): void {
    const form = new FormData(element);
    const name = readText(form, "name");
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
    const names = Object.keys(newErrors);
    if (names.length === 0) onAdd({ name, roles, pin });
    else focusFirstError(element, names);
  }

  return (
    <>
      <h1>{text.staff.add}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit(event.currentTarget);
        }}
      >
        <Field label={text.staff.name} error={errors.name}>
          {(attributes) => <input {...attributes} name="name" autocomplete="off" />}
        </Field>
        <fieldset>
          <legend>{text.staff.roles}</legend>
          {staffRoles.map((role) => (
            <label key={role} class="choice">
              <input type="checkbox" name="roles" value={role} />
              {text.roles[role]}
            </label>
          ))}
          {errors.roles !== undefined && <p class="error">{errors.roles}</p>}
        </fieldset>
        <PinField error={errors.pin} />
        <button type="submit">{text.staff.add}</button>
      </form>
    </>
  );
}

interface PinFieldProps {
  readonly error: string | undefined;
  readonly hint?: string;
}

/** The owner sees the digits, because the owner tells them to the staff member. */
function PinField({ error, hint }: PinFieldProps): JSX.Element {
  return (
    <Field label={text.staff.pin} error={error} hint={hint}>
      {(attributes) => (
        <input {...attributes} name="pin" inputMode="numeric" maxLength={6} autocomplete="off" />
      )}
    </Field>
  );
}

function findPinError(pin: string): string | undefined {
  if (!/^\d{6}$/.test(pin)) return text.staff.pinLength;
  const isOneDigit = new Set(pin).size === 1;
  const isSequence = "0123456789".includes(pin) || "9876543210".includes(pin);
  return isOneDigit || isSequence ? text.staff.pinTooEasy : undefined;
}

function rolesOf(member: StaffMember): string {
  return member.roles.map((role) => text.roles[role]).join(", ");
}
