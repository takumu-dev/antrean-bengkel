import type { JSX } from "preact";
import { formatPlate } from "../../shared/plate.ts";
import type { JobToMove } from "../../shared/staff-record.ts";
import { text } from "../text.ts";
import { StatusWord } from "./parts.tsx";

interface JobsToMoveProps {
  readonly jobs: readonly JobToMove[];
  readonly jobAddress: (jobId: number) => string;
}

/** The jobs that need another mechanic. The front desk corrects the mechanic on the page of a job. */
export function JobsToMove({ jobs, jobAddress }: JobsToMoveProps): JSX.Element {
  return (
    <>
      {jobs.map((job) => (
        <a key={job.id} class={`card small ${job.status}`} href={jobAddress(job.id)}>
          <span class="plate-and-name">
            <strong class="plate">{formatPlate(job.plate)}</strong>
            <StatusWord status={job.status} />
          </span>
          <span>
            {job.problem}
            {` · ${mechanicOf(job)}`}
          </span>
        </a>
      ))}
    </>
  );
}

function mechanicOf({ namedMechanic, repairMechanic }: JobToMove): string {
  return repairMechanic === null
    ? text.queue.onlyFor(namedMechanic?.name ?? "")
    : text.queue.repairedBy(repairMechanic.name);
}
