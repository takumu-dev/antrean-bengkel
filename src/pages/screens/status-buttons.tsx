import type { JSX } from "preact";
import type { JobState } from "../../shared/job.ts";
import { text } from "../text.ts";

type NextState = keyof typeof text.job.moveTo;

interface StatusButtonsProps {
  readonly status: JobState;
  readonly isFrontDesk: boolean;
  readonly onChange: (status: NextState) => void;
}

/** The normal changes of section 5.1 of the specification. "Take next" has its own button. */
export function StatusButtons({ status, isFrontDesk, onChange }: StatusButtonsProps): JSX.Element {
  return (
    <>
      {nextStates(status, isFrontDesk).map((next, index) => (
        <button
          key={next}
          type="button"
          class={index === 0 ? "" : "second"}
          onClick={() => {
            onChange(next);
          }}
        >
          {text.job.moveTo[next]}
        </button>
      ))}
    </>
  );
}

function nextStates(status: JobState, isFrontDesk: boolean): readonly NextState[] {
  switch (status) {
    case "in_repair":
      return ["ready", "waiting_for_parts"];
    case "waiting_for_parts":
      return ["in_repair"];
    case "ready":
      return isFrontDesk ? ["collected"] : [];
    case "waiting":
    case "collected":
    case "cancelled":
      return [];
  }
}
