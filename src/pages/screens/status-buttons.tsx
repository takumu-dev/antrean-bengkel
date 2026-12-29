import type { JSX } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { StatusChange } from "../../shared/job.ts";
import { formatPlateInText } from "../../shared/plate.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { JobsToAskAbout } from "./job.ts";
import { Question } from "./parts.tsx";

export type ChangeStatus = (
  change: StatusChange,
  acceptsOneMore: boolean,
) => JobsToAskAbout | Promise<JobsToAskAbout>;

interface StatusButtonsProps {
  readonly plate: string;
  readonly changes: readonly StatusChange[];
  /** The page saves a different change. */
  readonly isDisabled?: boolean;
  readonly onChange: ChangeStatus;
}

type ButtonState =
  | { readonly step: "ready" }
  | { readonly step: "saving"; readonly change: StatusChange }
  | { readonly step: "asking"; readonly change: StatusChange; readonly jobs: JobsToAskAbout };

/** The normal changes of section 5.1 of the specification. "Take next" has its own button. */
export function StatusButtons(props: StatusButtonsProps): JSX.Element {
  const { plate, changes, isDisabled = false, onChange } = props;
  const [state, setState] = useState<ButtonState>({ step: "ready" });
  // Another person can change the job while the question is open. Then the question is wrong.
  if (state.step === "asking" && !changes.includes(state.change)) setState({ step: "ready" });

  // An update can put a different button below the finger, for example "undo" after a lost answer.
  const buttons = changes.join();
  const lastButtonsRef = useRef(buttons);
  useLayoutEffect(() => {
    if (lastButtonsRef.current !== buttons) ignoreTaps();
    lastButtonsRef.current = buttons;
  }, [buttons]);

  async function save(change: StatusChange, acceptsOneMore: boolean): Promise<void> {
    setState({ step: "saving", change });
    const jobs = await onChange(change, acceptsOneMore);
    ignoreTaps();
    setState(jobs.length === 0 ? { step: "ready" } : { step: "asking", change, jobs });
  }

  return (
    <div class="actions">
      {changes.map((change, index) => (
        <button
          key={change}
          type="button"
          // An undo is for a mistake only, so it does not look like the next step.
          class={index === 0 && change !== "ready_undone" ? "" : "second"}
          disabled={isDisabled || state.step === "saving"}
          onClick={() => void save(change, false)}
        >
          {state.step === "saving" && state.change === change
            ? text.saving
            : text.job.change[change]}
        </button>
      ))}
      {state.step === "asking" && (
        <Question
          question={text.job.continueToo(
            state.jobs.map((job) => formatPlateInText(job.plate)),
            formatPlateInText(plate),
          )}
          yes={text.job.yesContinue}
          onYes={() => void save(state.change, true)}
          onNo={() => {
            setState({ step: "ready" });
          }}
        />
      )}
    </div>
  );
}
