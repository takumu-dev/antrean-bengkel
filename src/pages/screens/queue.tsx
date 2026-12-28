import type { JSX } from "preact";
import { useRef } from "preact/hooks";
import { openStates, type OpenState } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { text } from "../text.ts";
import { numberInFront, type Job } from "./job.ts";

/** The part of a job that a card shows. */
type CardJob = Pick<
  Job,
  "id" | "plate" | "customerName" | "problem" | "status" | "namedMechanic" | "repairMechanic"
>;

interface QueueProps {
  readonly jobs: readonly CardJob[];
  /** Only the front desk and the owner can add a job. */
  readonly addAddress: string | undefined;
  /** Without this function, the cards are not links. */
  readonly jobAddress?: (jobId: number) => string;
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
                  address={jobAddress?.(job.id)}
                />
              ))}
            </section>
          ))}
      </div>
    </>
  );
}

interface JobCardProps {
  readonly job: CardJob;
  readonly status: OpenState;
  readonly inFront: number;
  readonly address: string | undefined;
}

function JobCard({ job, status, inFront, address }: JobCardProps): JSX.Element {
  const content = (
    <>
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
    </>
  );
  return address === undefined ? (
    <article class="card small">{content}</article>
  ) : (
    <a class="card small" href={address}>
      {content}
    </a>
  );
}
