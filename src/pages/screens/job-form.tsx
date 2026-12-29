import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { isOpenState, maxLength, openStates, type OpenState } from "../../shared/job.ts";
import { formatPlate, hasPlateLength, isUsualPlate, normalizePlate } from "../../shared/plate.ts";
import type { StaffName } from "../../shared/staff.ts";
import { text } from "../text.ts";
import type { Job, JobInput } from "./job.ts";
import { Field, Question, focusFirstError, readText, showWholeMessage } from "./parts.tsx";

/** What the front desk can correct in an open job. */
export interface Correction extends JobInput {
  readonly status: OpenState;
  /** Each status except "waiting" needs a repair mechanic. */
  readonly repairMechanic: StaffName | null;
}

type InputName = "plate" | "customerName" | "problem" | "namedMechanic" | "repairMechanic";
type Errors = Partial<Record<InputName, string>>;

type OpenJob = Pick<Job, "plate" | "status">;

export type AddResult =
  | { readonly outcome: "saved" | "mechanic_unavailable" | "not_saved" }
  | { readonly outcome: "plate_has_open_job" | "earlier_try_saved"; readonly job: OpenJob };

interface AddJobProps {
  /** The mechanics who can get a job. */
  readonly mechanics: readonly StaffName[];
  /** After the job is saved, this function also goes to the next screen. */
  readonly onAdd: (input: JobInput, acceptsSecondJob: boolean) => AddResult | Promise<AddResult>;
}

type AddState =
  | { readonly step: "typing" | "saving" | "mechanic_unavailable" | "not_saved" }
  | {
      readonly step: "asking";
      readonly input: JobInput;
      readonly openJob: OpenJob;
      /** An earlier try of this form is saved, but the phone did not get the answer. */
      readonly isFirstTextSaved: boolean;
    };

/** The form stays on the screen in all steps, so that it keeps its text. */
export function AddJob({ mechanics, onAdd }: AddJobProps): JSX.Element {
  const [state, setState] = useState<AddState>({ step: "typing" });

  async function add(input: JobInput, acceptsSecondJob: boolean): Promise<void> {
    setState({ step: "saving" });
    const result = await onAdd(input, acceptsSecondJob);
    if (result.outcome === "not_saved" || result.outcome === "mechanic_unavailable") {
      setState({ step: result.outcome });
    }
    if (result.outcome === "plate_has_open_job" || result.outcome === "earlier_try_saved") {
      const isFirstTextSaved = result.outcome === "earlier_try_saved";
      setState({ step: "asking", input, openJob: result.job, isFirstTextSaved });
    }
  }

  return (
    <>
      <h1>{text.jobForm.addTitle}</h1>
      <JobForm
        job={null}
        mechanics={mechanics}
        submitText={state.step === "saving" ? text.saving : text.jobForm.add}
        isSaving={state.step === "saving"}
        isMechanicUnavailable={state.step === "mechanic_unavailable"}
        onSubmit={(input) => void add(input, false)}
      />
      {state.step === "not_saved" && (
        <p ref={showWholeMessage} class="error" role="alert">
          {text.jobForm.notSaved}
        </p>
      )}
      {state.step === "asking" && (
        <Question
          note={state.isFirstTextSaved ? text.jobForm.firstTextIsSaved : undefined}
          question={text.jobForm.alreadyOpen(
            formatPlate(state.openJob.plate),
            text.status[state.openJob.status],
          )}
          yes={text.jobForm.addAnyway}
          onYes={() => void add(state.input, true)}
          onNo={() => {
            setState({ step: "typing" });
          }}
        />
      )}
    </>
  );
}

interface CorrectJobProps {
  readonly job: Job;
  readonly mechanics: readonly StaffName[];
  readonly onCorrect: (correction: Correction) => void;
}

export function CorrectJob({ job, mechanics, onCorrect }: CorrectJobProps): JSX.Element {
  return (
    <>
      <h1>{text.jobForm.correctTitle}</h1>
      <JobForm job={job} mechanics={mechanics} submitText={text.save} onSubmit={onCorrect} />
    </>
  );
}

interface JobFormProps {
  /** `null` for a new job. */
  readonly job: Job | null;
  readonly mechanics: readonly StaffName[];
  readonly submitText: string;
  /** The text cannot change during this time, because the server already has it. */
  readonly isSaving?: boolean;
  /** The server refused the named mechanic, because the owner stopped or removed this person. */
  readonly isMechanicUnavailable?: boolean;
  readonly onSubmit: (correction: Correction) => void;
}

function JobForm(props: JobFormProps): JSX.Element {
  const { job, mechanics, submitText, isSaving = false, onSubmit } = props;
  const { isMechanicUnavailable = false } = props;
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [plate, setPlate] = useState(job?.plate ?? "");
  const [status, setStatus] = useState<OpenState>(
    job !== null && isOpenState(job.status) ? job.status : "waiting",
  );
  const [namedMechanic, setNamedMechanic] = useState<StaffName | null>(
    mechanics.find(({ id }) => id === job?.namedMechanic?.id) ?? null,
  );
  // An update can take the chosen mechanic out of the list. The form must not change the choice to
  // "Siapa saja" without a word, so the name stays until the person chooses again.
  const isListed = mechanics.some(({ id }) => id === namedMechanic?.id);
  const namedMechanics =
    namedMechanic === null || isListed ? mechanics : [...mechanics, namedMechanic];

  useEffect(() => {
    if (!isMechanicUnavailable) return;
    setErrors({ namedMechanic: text.moveJob.unavailable });
    if (formRef.current !== null) focusFirstError(formRef.current, ["namedMechanic"]);
  }, [isMechanicUnavailable]);

  function readMechanic(form: FormData, name: string): StaffName | null {
    return mechanics.find(({ id }) => id.toString() === form.get(name)) ?? null;
  }

  function submit(element: HTMLFormElement): void {
    const form = new FormData(element);
    const input = {
      plate: normalizePlate(readText(form, "plate")),
      customerName: readText(form, "customerName"),
      problem: readText(form, "problem"),
      namedMechanic,
      status,
      repairMechanic: status === "waiting" ? null : readMechanic(form, "repairMechanic"),
    };
    const newErrors = findErrors(input);
    setErrors(newErrors);
    const names = Object.keys(newErrors);
    if (names.length === 0) onSubmit(input);
    else focusFirstError(element, names);
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit(event.currentTarget);
      }}
    >
      <Field label={text.plate} error={errors.plate} hint={plateHint(plate)}>
        {(attributes) => (
          <input
            {...attributes}
            class="plate"
            name="plate"
            defaultValue={formatPlate(plate)}
            readOnly={isSaving}
            autocomplete="off"
            autocapitalize="characters"
            // The note about an unusual plate comes when the person goes to the next input.
            onChange={(event) => {
              setPlate(normalizePlate(event.currentTarget.value));
            }}
          />
        )}
      </Field>
      <Field label={text.customerName} error={errors.customerName}>
        {(attributes) => (
          <input
            {...attributes}
            name="customerName"
            defaultValue={job?.customerName ?? ""}
            readOnly={isSaving}
            maxLength={maxLength.customerName}
            autocomplete="off"
          />
        )}
      </Field>
      <Field label={text.problem} error={errors.problem}>
        {(attributes) => (
          <textarea
            {...attributes}
            name="problem"
            rows={2}
            defaultValue={job?.problem ?? ""}
            readOnly={isSaving}
            maxLength={maxLength.problem}
          />
        )}
      </Field>
      <Field label={text.jobForm.namedMechanic} error={errors.namedMechanic}>
        {(attributes) => (
          <select
            {...attributes}
            name="namedMechanic"
            disabled={isSaving}
            onChange={(event) => {
              const { value } = event.currentTarget;
              setNamedMechanic(namedMechanics.find(({ id }) => id.toString() === value) ?? null);
            }}
          >
            <option value="">{text.jobForm.anyMechanic}</option>
            <MechanicOptions mechanics={namedMechanics} selected={namedMechanic} />
          </select>
        )}
      </Field>
      {job !== null && (
        <Field label={text.jobForm.status}>
          {(attributes) => (
            <select
              {...attributes}
              name="status"
              onChange={(event) => {
                const newStatus = openStates.find((state) => state === event.currentTarget.value);
                if (newStatus !== undefined) setStatus(newStatus);
              }}
            >
              {openStates.map((state) => (
                <option key={state} value={state} selected={state === status}>
                  {text.status[state]}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {status !== "waiting" && (
        <Field label={text.jobForm.repairMechanic} error={errors.repairMechanic}>
          {(attributes) => (
            <select {...attributes} name="repairMechanic">
              <option value="">{text.jobForm.chooseMechanic}</option>
              <MechanicOptions mechanics={mechanics} selected={job?.repairMechanic ?? null} />
            </select>
          )}
        </Field>
      )}
      <button type="submit" disabled={isSaving}>
        {submitText}
      </button>
    </form>
  );
}

interface MechanicOptionsProps {
  readonly mechanics: readonly StaffName[];
  readonly selected: StaffName | null;
}

function MechanicOptions({ mechanics, selected }: MechanicOptionsProps): JSX.Element {
  return (
    <>
      {mechanics.map(({ id, name }) => (
        <option key={id} value={id} selected={id === selected?.id}>
          {name}
        </option>
      ))}
    </>
  );
}

function plateHint(plate: string): string {
  return plate === "" || isUsualPlate(plate) ? text.jobForm.plateHint : text.jobForm.plateIsUnusual;
}

function findErrors(input: Correction): Errors {
  const errors: Errors = {};
  if (input.plate === "") errors.plate = text.required;
  else if (!hasPlateLength(input.plate)) errors.plate = text.jobForm.plateLength;
  if (input.customerName === "") errors.customerName = text.required;
  if (input.problem === "") errors.problem = text.required;
  if (input.status !== "waiting" && input.repairMechanic === null) {
    errors.repairMechanic = text.jobForm.chooseMechanic;
  }
  return errors;
}
