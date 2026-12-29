import type { JSX } from "preact";
import { useRef } from "preact/hooks";
import { openStates } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { numberInFront } from "../../shared/queue-rules.ts";
import { text } from "../text.ts";
import type { Job } from "./job.ts";
import { JobsToMove } from "./jobs-to-move.tsx";
import { StatusWord } from "./parts.tsx";

/** The part of a job that a card shows. */
type CardJob = Pick<
  Job,
  "id" | "plate" | "customerName" | "problem" | "status" | "namedMechanic" | "repairMechanic"
>;

interface QueueProps {
  readonly jobs: readonly CardJob[];
  /** The numbers of the jobs that need another mechanic. A mechanic does not get them. */
  readonly jobIdsToMove?: readonly number[];
  /** The closed jobs that can come back, the newest one first. A mechanic does not get them. */
  readonly returnableJobs?: readonly CardJob[];
  /** Only the front desk and the owner can add a job. */
  readonly addAddress: string | undefined;
  readonly jobAddress: (jobId: number) => string;
}

export function Queue(props: QueueProps): JSX.Element {
  const { jobs, jobIdsToMove = [], returnableJobs = [], addAddress, jobAddress } = props;
  const groupsRef = useRef<HTMLDivElement>(null);
  const jobsOfNotice = jobs.filter(({ id }) => jobIdsToMove.includes(id));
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
      {jobsOfNotice.length > 0 && (
        // The jobs of a stopped mechanic can stay here for days, so a person can close the notice.
        <details open class="notice">
          <summary>{text.queue.group(text.staff.jobsToMove, jobsOfNotice.length)}</summary>
          <JobsToMove jobs={jobsOfNotice} jobAddress={jobAddress} />
        </details>
      )}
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
                  inFront={numberInFront(job, jobs)}
                  address={jobAddress(job.id)}
                />
              ))}
            </section>
          ))}
      </div>
      {returnableJobs.length > 0 && (
        <section class="returnable" aria-label={text.queue.returnable}>
          <h2>{text.queue.returnable}</h2>
          <div class="returnable-jobs">
            {returnableJobs.map((job) => (
              <ReturnableCard key={job.id} job={job} address={jobAddress(job.id)} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

interface JobCardProps {
  readonly job: CardJob;
  /** `null` if the job does not wait. */
  readonly inFront: number | null;
  readonly address: string;
}

function JobCard({ job, inFront, address }: JobCardProps): JSX.Element {
  return (
    <a class="card small" href={address}>
      <span class="plate-and-name">
        <strong class="plate">{formatPlate(job.plate)}</strong>
        <span class="name">{job.customerName}</span>
      </span>
      <span>
        {job.problem}
        {job.repairMechanic !== null && ` · ${text.queue.repairedBy(job.repairMechanic.name)}`}
      </span>
      {inFront !== null && (
        <span>
          {text.inFront(inFront)}
          {job.namedMechanic !== null && ` · ${text.queue.onlyFor(job.namedMechanic.name)}`}
        </span>
      )}
    </a>
  );
}

function ReturnableCard({ job, address }: Pick<JobCardProps, "job" | "address">): JSX.Element {
  return (
    <a class={`card small ${job.status}`} href={address}>
      <span class="plate-and-name">
        <strong class="plate">{formatPlate(job.plate)}</strong>
        <StatusWord status={job.status} />
      </span>
      <span>
        {job.customerName !== null && `${job.customerName} · `}
        {job.problem}
      </span>
    </a>
  );
}
