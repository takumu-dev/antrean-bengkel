import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { StatusChange } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { JobToAskAbout } from "./job.ts";
import { Question } from "./parts.tsx";

export type ChangeStatus = (
  change: StatusChange,
  acceptsOneMore: boolean,
) => JobToAskAbout | Promise<JobToAskAbout>;

interface StatusButtonsProps {
  readonly changes: readonly StatusChange[];
  /** The page saves a different change. */
  readonly isDisabled?: boolean;
  readonly onChange: ChangeStatus;
}

type ButtonState =
  | { readonly step: "ready" }
  | { readonly step: "saving"; readonly change: StatusChange }
  | { readonly step: "asking"; readonly change: StatusChange; readonly plate: string };

/** The normal changes of section 5.1 of the specification. "Take next" has its own button. */
export function StatusButtons(props: StatusButtonsProps): JSX.Element {
  const { changes, isDisabled = false, onChange } = props;
  const [state, setState] = useState<ButtonState>({ step: "ready" });

  async function save(change: StatusChange, acceptsOneMore: boolean): Promise<void> {
    setState({ step: "saving", change });
    const jobInRepair = await onChange(change, acceptsOneMore);
    ignoreTaps();
    setState(
      jobInRepair === undefined
        ? { step: "ready" }
        : { step: "asking", change, plate: jobInRepair.plate },
    );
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
          question={text.job.continueToo(formatPlate(state.plate))}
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
