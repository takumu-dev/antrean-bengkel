import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { formatPlate, isUsualPlate, normalizePlate } from "../plate.ts";
import { text } from "../text.ts";
import { isOpenState, openStates, type Job, type JobInput, type OpenState } from "./job.ts";
import { Field, Question, focusFirstError, readText } from "./parts.tsx";

/** What the front desk can correct in an open job. */
export interface Correction extends JobInput {
  readonly status: OpenState;
  /** Each status except "waiting" needs a repair mechanic. */
  readonly repairMechanic: string | null;
}

type InputName = "plate" | "customerName" | "problem" | "repairMechanic";
type Errors = Partial<Record<InputName, string>>;

interface AddJobProps {
  readonly mechanics: readonly string[];
  readonly openJobs: readonly Job[];
  readonly onAdd: (input: JobInput) => void;
}

export function AddJob({ mechanics, openJobs, onAdd }: AddJobProps): JSX.Element {
  // The form keeps its text while the app asks about a plate that is already in the queue.
  const [asksAbout, setAsksAbout] = useState<{ input: JobInput; openJob: Job } | null>(null);

  return (
    <>
      <h1>{text.jobForm.addTitle}</h1>
      <JobForm
        job={null}
        mechanics={mechanics}
        submitText={text.jobForm.add}
        onSubmit={(input) => {
          const openJob = openJobs.find((job) => job.plate === input.plate);
          if (openJob === undefined) onAdd(input);
          else setAsksAbout({ input, openJob });
        }}
      />
      {asksAbout !== null && (
        <Question
          question={text.jobForm.alreadyOpen(
            formatPlate(asksAbout.openJob.plate),
            text.status[asksAbout.openJob.status],
          )}
          yes={text.jobForm.addAnyway}
          onYes={() => {
            onAdd(asksAbout.input);
          }}
          onNo={() => {
            setAsksAbout(null);
          }}
        />
      )}
    </>
  );
}

interface CorrectJobProps {
  readonly job: Job;
  readonly mechanics: readonly string[];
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
  readonly mechanics: readonly string[];
  readonly submitText: string;
  readonly onSubmit: (correction: Correction) => void;
}

function JobForm({ job, mechanics, submitText, onSubmit }: JobFormProps): JSX.Element {
  const [errors, setErrors] = useState<Errors>({});
  const [plate, setPlate] = useState(job?.plate ?? "");
  const [status, setStatus] = useState<OpenState>(
    job !== null && isOpenState(job.status) ? job.status : "waiting",
  );

  function submit(element: HTMLFormElement): void {
    const form = new FormData(element);
    const input = {
      plate: normalizePlate(readText(form, "plate")),
      customerName: readText(form, "customerName"),
      problem: readText(form, "problem"),
      namedMechanic: readText(form, "namedMechanic") || null,
      status,
      repairMechanic: status === "waiting" ? null : readText(form, "repairMechanic") || null,
    };
    const newErrors = findErrors(input);
    setErrors(newErrors);
    const names = Object.keys(newErrors);
    if (names.length === 0) onSubmit(input);
    else focusFirstError(element, names);
  }

  return (
    <form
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
            autocomplete="off"
          />
        )}
      </Field>
      <Field label={text.problem} error={errors.problem}>
        {(attributes) => (
          <textarea {...attributes} name="problem" rows={2} defaultValue={job?.problem ?? ""} />
        )}
      </Field>
      <Field label={text.jobForm.namedMechanic}>
        {(attributes) => (
          <select {...attributes} name="namedMechanic">
            <option value="">{text.jobForm.anyMechanic}</option>
            <MechanicOptions names={mechanics} selected={job?.namedMechanic ?? null} />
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
              <MechanicOptions names={mechanics} selected={job?.repairMechanic ?? null} />
            </select>
          )}
        </Field>
      )}
      <button type="submit">{submitText}</button>
    </form>
  );
}

interface MechanicOptionsProps {
  readonly names: readonly string[];
  readonly selected: string | null;
}

function MechanicOptions({ names, selected }: MechanicOptionsProps): JSX.Element {
  return (
    <>
      {names.map((name) => (
        <option key={name} value={name} selected={name === selected}>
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
  else if (input.plate.length < 2 || input.plate.length > 12) {
    errors.plate = text.jobForm.plateLength;
  }
  if (input.customerName === "") errors.customerName = text.required;
  if (input.problem === "") errors.problem = text.required;
  if (input.status !== "waiting" && input.repairMechanic === null) {
    errors.repairMechanic = text.jobForm.chooseMechanic;
  }
  return errors;
}
