import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { formatPlateInText } from "../../shared/plate.ts";
import type { MechanicField } from "../../shared/queue-rules.ts";
import type { StaffName } from "../../shared/staff.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { Job } from "./job.ts";
import { Field, Question, focusFirstError, readText } from "./parts.tsx";

type OpenJob = Pick<Job, "plate" | "status">;

export type ReturnResult =
  | { readonly outcome: "finished" }
  | { readonly outcome: "plate_has_open_job"; readonly job: OpenJob }
  /** The mechanic of this field was removed. */
  | { readonly outcome: "mechanic_unavailable"; readonly field: MechanicField };

/** Without `mechanicId`, the job keeps its mechanic. `null` is "Siapa saja". */
export type ReturnToQueue = (
  acceptsSecondJob: boolean,
  mechanicId: number | null | undefined,
) => ReturnResult | Promise<ReturnResult>;

interface ReturnJobProps {
  readonly job: Pick<Job, "status" | "namedMechanic" | "repairMechanic">;
  /** The mechanics who can get a job. */
  readonly mechanics: readonly StaffName[];
  /** The page saves a change. */
  readonly isSaving?: boolean;
  readonly onReturn: ReturnToQueue;
}

type ReturnState =
  | { readonly step: "ready" | "saving" }
  | {
      readonly step: "asking";
      readonly openJob: OpenJob;
      readonly mechanicId: number | null | undefined;
    };

const inputName = "mechanic";
const anyMechanic = "any";

/** Opens a closed job again. It asks for a mechanic only if the server refused the old one. */
export function ReturnJob(props: ReturnJobProps): JSX.Element {
  const { job, mechanics, isSaving = false, onReturn } = props;
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ReturnState>({ step: "ready" });
  const [field, setField] = useState<MechanicField>();
  const [error, setError] = useState<string>();
  const isDisabled = isSaving || state.step === "saving";

  // The choice comes on the screen together with its error.
  useEffect(() => {
    if (error !== undefined && formRef.current !== null) {
      focusFirstError(formRef.current, [inputName]);
    }
  }, [error]);

  async function save(
    acceptsSecondJob: boolean,
    mechanicId: number | null | undefined,
  ): Promise<void> {
    setError(undefined);
    setState({ step: "saving" });
    const result = await onReturn(acceptsSecondJob, mechanicId);
    ignoreTaps();
    if (result.outcome === "plate_has_open_job") {
      setState({ step: "asking", openJob: result.job, mechanicId });
      return;
    }
    setState({ step: "ready" });
    if (result.outcome === "mechanic_unavailable") {
      setField(result.field);
      setError(text.moveJob.unavailable);
    }
  }

  function submit(form: HTMLFormElement): void {
    if (field === undefined) {
      void save(false, undefined);
      return;
    }
    const choice = readText(new FormData(form), inputName);
    if (choice === "") {
      setError(text.jobForm.chooseMechanic);
      focusFirstError(form, [inputName]);
      return;
    }
    void save(false, choice === anyMechanic ? null : Number(choice));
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
      {field !== undefined && (
        <Field label={text.job[field]} error={error}>
          {(attributes) => (
            <select {...attributes} name={inputName} disabled={isDisabled}>
              <option value="">{text.jobForm.chooseMechanic}</option>
              {/* Somebody must complete a repair. */}
              {field === "namedMechanic" && (
                <option value={anyMechanic}>{text.jobForm.anyMechanic}</option>
              )}
              {mechanics
                .filter(({ id }) => id !== job[field]?.id)
                .map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          )}
        </Field>
      )}
      <button type="submit" class="second" disabled={isDisabled}>
        {state.step === "saving"
          ? text.saving
          : job.status === "cancelled"
            ? text.job.returnToQueue
            : text.job.backToReady}
      </button>
      {state.step === "asking" && (
        <Question
          question={text.job.returnQuestion(
            formatPlateInText(state.openJob.plate),
            text.status[state.openJob.status],
          )}
          yes={text.job.yesReturn}
          onYes={() => void save(true, state.mechanicId)}
          onNo={() => {
            setState({ step: "ready" });
          }}
        />
      )}
    </form>
  );
}
