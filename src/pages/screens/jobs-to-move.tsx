import { Fragment, type ComponentChildren, type JSX } from "preact";
import { formatPlate } from "../../shared/plate.ts";
import { text } from "../text.ts";
import type { Job } from "./job.ts";
import { StatusWord } from "./parts.tsx";

type JobToMove = Pick<
  Job,
  "id" | "plate" | "problem" | "status" | "namedMechanic" | "repairMechanic"
>;

interface JobsToMoveProps<ListedJob extends JobToMove> {
  readonly jobs: readonly ListedJob[];
  readonly jobAddress: (jobId: number) => string;
  /** What is below a job. Without it, the front desk changes the mechanic on the page of the job. */
  readonly children?: (job: ListedJob) => ComponentChildren;
}

/** The jobs that need another mechanic, because their mechanic has no access any more. */
export function JobsToMove<ListedJob extends JobToMove>(
  props: JobsToMoveProps<ListedJob>,
): JSX.Element {
  const { jobs, jobAddress, children } = props;
  return (
    <>
      {jobs.map((job) => (
        <Fragment key={job.id}>
          <a class={`card small ${job.status}`} href={jobAddress(job.id)}>
            <span class="plate-and-name">
              <strong class="plate">{formatPlate(job.plate)}</strong>
              <StatusWord status={job.status} />
            </span>
            <span>
              {job.problem}
              {` · ${mechanicOf(job)}`}
            </span>
          </a>
          {children?.(job)}
        </Fragment>
      ))}
    </>
  );
}

function mechanicOf({ namedMechanic, repairMechanic }: JobToMove): string {
  return repairMechanic === null
    ? text.queue.onlyFor(namedMechanic?.name ?? "")
    : text.queue.repairedBy(repairMechanic.name);
}
