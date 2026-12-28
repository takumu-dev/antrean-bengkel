import type { JSX } from "preact";
import { useId } from "preact/hooks";
import { formatPlate } from "../plate.ts";
import { text } from "../text.ts";
import { numberInFront, openStates, type Job, type OpenState } from "./job.ts";

interface QueueProps {
  readonly jobs: readonly Job[];
  /** Only the front desk and the owner can add a job. */
  readonly addAddress: string | undefined;
  readonly jobAddress: (jobId: number) => string;
}

export function Queue({ jobs, addAddress, jobAddress }: QueueProps): JSX.Element {
  return (
    <>
      <h1>{text.queue.title}</h1>
      {addAddress !== undefined && (
        <a class="button" href={addAddress}>
          {text.queue.add}
        </a>
      )}
      <div class="groups">
        {openStates.map((status) => (
          <Group key={status} status={status} jobs={jobs} jobAddress={jobAddress} />
        ))}
      </div>
    </>
  );
}

interface GroupProps {
  readonly status: OpenState;
  readonly jobs: readonly Job[];
  readonly jobAddress: (jobId: number) => string;
}

function Group({ status, jobs, jobAddress }: GroupProps): JSX.Element | null {
  const headingId = useId();
  const groupJobs = jobs.filter((job) => job.status === status);
  if (groupJobs.length === 0) return null;

  return (
    <section class={status} aria-labelledby={headingId}>
      <h2 id={headingId} class="status-word">
        {text.queue.group(text.status[status], groupJobs.length)}
      </h2>
      {groupJobs.map((job) => (
        <a key={job.id} class="card" href={jobAddress(job.id)}>
          <strong class="plate">{formatPlate(job.plate)}</strong>
          <span>{job.problem}</span>
          {job.repairMechanic !== null && <span>{text.queue.repairedBy(job.repairMechanic)}</span>}
          {status === "waiting" && (
            <span>
              {text.inFront(numberInFront(job, jobs))}
              {job.namedMechanic !== null && ` · ${text.queue.onlyFor(job.namedMechanic)}`}
            </span>
          )}
        </a>
      ))}
    </section>
  );
}
