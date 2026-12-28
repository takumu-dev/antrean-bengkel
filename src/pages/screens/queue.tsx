import type { JSX } from "preact";
import { useRef } from "preact/hooks";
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
  const groupsRef = useRef<HTMLDivElement>(null);
  const groups = openStates.map((status) => {
    const groupJobs = jobs.filter((job) => job.status === status);
    return { status, groupJobs, title: text.queue.group(text.status[status], groupJobs.length) };
  });

  return (
    <>
      <div class="title-row">
        <h1>{text.queue.title}</h1>
        {addAddress !== undefined && (
          <a class="button" href={addAddress}>
            {text.queue.add}
          </a>
        )}
      </div>
      {/* The groups are below each other on a phone, and the last group can be far down. */}
      <div class="status-buttons">
        {groups.map(({ status, groupJobs, title }) => (
          <button
            key={status}
            type="button"
            class={`second ${status}`}
            disabled={groupJobs.length === 0}
            onClick={() => {
              groupsRef.current?.querySelector(`.${status}`)?.scrollIntoView();
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <div class="groups" ref={groupsRef}>
        {groups
          .filter(({ groupJobs }) => groupJobs.length > 0)
          .map(({ status, groupJobs, title }) => (
            <section key={status} class={status} aria-label={title}>
              <h2 class="status-word">{title}</h2>
              {groupJobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  status={status}
                  inFront={numberInFront(job, jobs)}
                  address={jobAddress(job.id)}
                />
              ))}
            </section>
          ))}
      </div>
    </>
  );
}

interface JobCardProps {
  readonly job: Job;
  readonly status: OpenState;
  readonly inFront: number;
  readonly address: string;
}

function JobCard({ job, status, inFront, address }: JobCardProps): JSX.Element {
  return (
    <a class="card small" href={address}>
      <span class="plate-and-name">
        <strong class="plate">{formatPlate(job.plate)}</strong>
        <span class="name">{job.customerName}</span>
      </span>
      <span>
        {job.problem}
        {status !== "waiting" &&
          job.repairMechanic !== null &&
          ` · ${text.queue.repairedBy(job.repairMechanic)}`}
      </span>
      {status === "waiting" && (
        <span>
          {text.inFront(inFront)}
          {job.namedMechanic !== null && ` · ${text.queue.onlyFor(job.namedMechanic)}`}
        </span>
      )}
    </a>
  );
}
