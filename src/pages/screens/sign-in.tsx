import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { isPin } from "../../shared/pin.ts";
import { longestStaffName } from "../../shared/staff.ts";
import { text } from "../text.ts";
import { Field, focusFirstError, readText, showWholeMessage } from "./parts.tsx";

interface SignInProps {
  /** The phone remembers the last name. */
  readonly lastName: string;
  readonly note?: string;
  /** The sample screens accept each PIN. */
  readonly needsPin?: boolean;
  /** Returns the message for a refused sign-in. After a sign-in, it goes to the next screen. */
  readonly onSignIn: (name: string, pin: string) => Promise<string | undefined> | undefined;
}

type Errors = Partial<Record<"name" | "pin", string>>;

export function SignIn(props: SignInProps): JSX.Element {
  const { lastName, note, needsPin = true, onSignIn } = props;
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState<string>();
  const [isChecking, setIsChecking] = useState(false);

  async function submit(form: HTMLFormElement): Promise<void> {
    const data = new FormData(form);
    const [name, pin] = [readText(data, "name"), readText(data, "pin")];
    const newErrors: Errors = {};
    if (needsPin && name === "") newErrors.name = text.required;
    if (needsPin && !isPin(pin)) newErrors.pin = text.staff.pinLength;
    setErrors(newErrors);
    setMessage(undefined);
    const names = Object.keys(newErrors);
    if (names.length > 0) {
      focusFirstError(form, names);
      return;
    }
    setIsChecking(true);
    const newMessage = await onSignIn(name, pin);
    setIsChecking(false);
    setMessage(newMessage);
    if (newMessage === undefined) return;
    // The person types the PIN again, because its digits are not visible.
    const pinInput = form.elements.namedItem("pin");
    if (pinInput instanceof HTMLInputElement) pinInput.value = "";
  }

  return (
    <>
      <h1>{text.signIn.title}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <Field label={text.signIn.name} error={errors.name}>
          {(attributes) => (
            <input
              {...attributes}
              name="name"
              defaultValue={lastName}
              readOnly={isChecking}
              maxLength={longestStaffName}
              autocomplete="username"
            />
          )}
        </Field>
        <Field label={text.signIn.pin} error={errors.pin} hint={note}>
          {(attributes) => (
            <input
              {...attributes}
              name="pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              readOnly={isChecking}
              autocomplete="off"
            />
          )}
        </Field>
        <button type="submit" disabled={isChecking}>
          {isChecking ? text.signIn.checking : text.signIn.submit}
        </button>
      </form>
      {message !== undefined && (
        <p ref={showWholeMessage} class="error" role="alert">
          {message}
        </p>
      )}
    </>
  );
}
