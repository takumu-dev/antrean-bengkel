import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { longestStaffName, type SetupRequest } from "../../shared/staff.ts";
import { text } from "../text.ts";
import {
  Field,
  NewPinField,
  findPinError,
  focusFirstError,
  readText,
  showWholeMessage,
} from "./parts.tsx";

interface SetupProps {
  readonly signInAddress: string;
  /** Returns the message for a refused code. After a success, it goes to the next screen. */
  readonly onSetUp: (input: SetupRequest) => Promise<string | undefined>;
}

type Errors = Partial<Record<keyof SetupRequest, string>>;

/** The first owner, or an owner who lost the PIN, uses a setup code here. */
export function Setup({ signInAddress, onSetUp }: SetupProps): JSX.Element {
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  async function submit(form: HTMLFormElement): Promise<void> {
    const data = new FormData(form);
    const input = {
      code: readText(data, "code"),
      name: readText(data, "name"),
      pin: readText(data, "pin"),
    };
    const newErrors: Errors = {};
    if (input.code === "") newErrors.code = text.required;
    if (input.name === "") newErrors.name = text.required;
    const pinError = findPinError(input.pin);
    if (pinError !== undefined) newErrors.pin = pinError;
    setErrors(newErrors);
    setMessage(undefined);
    const names = Object.keys(newErrors);
    if (names.length > 0) {
      focusFirstError(form, names);
      return;
    }
    setIsSaving(true);
    const newMessage = await onSetUp(input);
    setIsSaving(false);
    setMessage(newMessage);
  }

  return (
    <>
      <h1>{text.setup.title}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <Field label={text.setup.code} error={errors.code} hint={text.setup.codeHint}>
          {(attributes) => (
            <input
              {...attributes}
              name="code"
              readOnly={isSaving}
              autocomplete="off"
              autocapitalize="characters"
            />
          )}
        </Field>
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
        <NewPinField error={errors.pin} isSaving={isSaving} />
        <button type="submit" disabled={isSaving}>
          {isSaving ? text.saving : text.save}
        </button>
      </form>
      {message !== undefined && (
        <>
          <p ref={showWholeMessage} class="error" role="alert">
            {message}
          </p>
          {/* After a lost answer, the code is possibly used and the PIN is new. */}
          <a class="button second" href={signInAddress}>
            {text.signIn.title}
          </a>
        </>
      )}
    </>
  );
}
