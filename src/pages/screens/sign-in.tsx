import type { JSX } from "preact";
import { text } from "../text.ts";
import { Field, readText } from "./parts.tsx";

interface SignInProps {
  /** The phone remembers the last name. */
  readonly lastName: string;
  readonly note: string;
  readonly onSignIn: (name: string, pin: string) => void;
}

export function SignIn({ lastName, note, onSignIn }: SignInProps): JSX.Element {
  return (
    <>
      <h1>{text.signIn.title}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          onSignIn(readText(form, "name"), readText(form, "pin"));
        }}
      >
        <Field label={text.signIn.name}>
          {(attributes) => (
            <input {...attributes} name="name" defaultValue={lastName} autocomplete="username" />
          )}
        </Field>
        <Field label={text.signIn.pin} hint={note}>
          {(attributes) => (
            <input
              {...attributes}
              name="pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              autocomplete="off"
            />
          )}
        </Field>
        <button type="submit">{text.signIn.submit}</button>
      </form>
    </>
  );
}
