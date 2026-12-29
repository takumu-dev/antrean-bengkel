import type { ComponentChildren, JSX } from "preact";
import { useEffect, useId, useRef } from "preact/hooks";
import type { JobState } from "../../shared/job.ts";
import { isEasyPin, isPin } from "../../shared/pin.ts";
import type { StaffRole } from "../../shared/staff.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";

/** The word always stands beside the color, because a color alone is not information. */
export function StatusWord({ status }: { readonly status: JobState }): JSX.Element {
  return <span class={`status-word ${status}`}>{text.status[status]}</span>;
}

export function rolesOf({ roles }: { readonly roles: readonly StaffRole[] }): string {
  return roles.map((role) => text.roles[role]).join(", ");
}

interface FieldProps {
  readonly label: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  /** Gets the attributes that connect the input to its label and its error. */
  readonly children: (attributes: FieldAttributes) => ComponentChildren;
}

export interface FieldAttributes {
  readonly id: string;
  readonly "aria-describedby": string;
  readonly "aria-invalid": boolean;
}

export function Field({ label, error, hint, children }: FieldProps): JSX.Element {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {children({ id, "aria-describedby": noteId, "aria-invalid": error !== undefined })}
      <p id={noteId} class={error === undefined ? "hint" : "error"}>
        {error ?? hint}
      </p>
    </div>
  );
}

interface NewPinFieldProps {
  readonly error: string | undefined;
  readonly hint?: string;
  readonly isSaving?: boolean;
}

/** The owner sees the digits, because the owner tells them to the staff member. */
export function NewPinField({ error, hint, isSaving = false }: NewPinFieldProps): JSX.Element {
  return (
    <Field label={text.staff.pin} error={error} hint={hint}>
      {(attributes) => (
        <input
          {...attributes}
          name="pin"
          inputMode="numeric"
          maxLength={6}
          readOnly={isSaving}
          autocomplete="off"
        />
      )}
    </Field>
  );
}

export function findPinError(pin: string): string | undefined {
  if (!isPin(pin)) return text.staff.pinLength;
  return isEasyPin(pin) ? text.staff.pinTooEasy : undefined;
}

/** On a small screen, a message below a form is possibly below the end of the screen. */
export function showWholeMessage(message: HTMLElement | null): void {
  message?.scrollIntoView({ block: "center" });
}

interface QuestionProps {
  /** What the person must know before the answer. */
  readonly note?: string | undefined;
  readonly question: string;
  readonly yes: string;
  readonly no?: string;
  readonly onYes: () => void;
  readonly onNo: () => void;
}

/** Asks "Are you sure?" and blocks the page until the person answers. */
export function Question(props: QuestionProps): JSX.Element {
  const { note, question, yes, no = text.no, onYes, onNo } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const questionId = useId();
  const noteId = `${questionId}-note`;
  useEffect(() => {
    dialogRef.current?.showModal();
    ignoreTaps();
    // What is behind the question must not get the second tap on its buttons.
    return ignoreTaps;
  }, []);

  return (
    // The Escape key, and the "back" button of new phones, close the dialog without a click.
    <dialog
      ref={dialogRef}
      aria-labelledby={questionId}
      aria-describedby={note === undefined ? undefined : noteId}
      onClose={onNo}
    >
      {note !== undefined && (
        <p id={noteId} class="question-note">
          {note}
        </p>
      )}
      <p id={questionId}>{question}</p>
      <button type="button" onClick={onYes}>
        {yes}
      </button>
      <button type="button" class="second" onClick={onNo}>
        {no}
      </button>
    </dialog>
  );
}

interface BackButtonProps {
  /** For a person who opened this screen directly. */
  readonly firstAddress: string;
  readonly isDisabled?: boolean;
}

/** Goes to the screen before. */
export function BackButton({ firstAddress, isDisabled = false }: BackButtonProps): JSX.Element {
  return (
    <button
      type="button"
      class="second back"
      disabled={isDisabled}
      onClick={() => {
        if (window.history.length > 1) window.history.back();
        else window.location.hash = firstAddress;
      }}
    >
      {text.back}
    </button>
  );
}

/** The text of an input in a form, without spaces at its ends. */
export function readText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Moves to the first input with an error, so that a person on a small screen sees it. */
export function focusFirstError(form: HTMLFormElement, names: readonly string[]): void {
  for (const element of form.elements) {
    if (element instanceof HTMLElement && names.includes(element.getAttribute("name") ?? "")) {
      element.focus();
      return;
    }
  }
}
