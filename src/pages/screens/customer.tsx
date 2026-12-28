import type { JSX } from "preact";
import { formatPlate } from "../../shared/plate.ts";
import { text } from "../text.ts";
import { numberInFront, type Job } from "./job.ts";
import { StatusWord } from "./parts.tsx";

interface CustomerProps {
  readonly job: Job;
  readonly jobs: readonly Job[];
}

/** Shows no name, no problem and no mechanic, because each person with the link can open it. */
export function Customer({ job, jobs }: CustomerProps): JSX.Element {
  return (
    <>
      <h1>{text.customer.title}</h1>
      <div class={`card customer ${job.status}`}>
        <strong class="plate">{formatPlate(job.plate)}</strong>
        <StatusWord status={job.status} />
        <span>
          {job.status === "waiting"
            ? text.customer.inFront(numberInFront(job, jobs))
            : text.customer.explanation[job.status]}
        </span>
      </div>
    </>
  );
}
