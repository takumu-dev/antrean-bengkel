import type { JSX } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { Job, JobStatus } from "../shared/job.ts";
import { changeJobStatus, fetchJobs } from "./api.ts";
import { formatPlate } from "./plate.ts";
import { startRegularUpdates } from "./regular-updates.ts";
import { text } from "./text.ts";

const updateIntervalMs = 10_000;

export function QueuePage(): JSX.Element {
  const [jobs, setJobs] = useState<readonly Job[]>([]);
  const [changeFailed, setChangeFailed] = useState(false);
  const newestRequestRef = useRef(0);
  // An answer to an earlier request is older than the data on the screen.
  const firstUsefulRequestRef = useRef(0);

  const update = useCallback(async () => {
    newestRequestRef.current += 1;
    const request = newestRequestRef.current;
    const newJobs = await fetchJobs();
    if (newJobs === undefined || request < firstUsefulRequestRef.current) return;
    firstUsefulRequestRef.current = request;
    setJobs(newJobs);
  }, []);

  useEffect(() => startRegularUpdates(() => void update(), updateIntervalMs), [update]);

  async function changeStatus(job: Job, status: JobStatus): Promise<void> {
    const savedJob = await changeJobStatus(job.id, status);
    setChangeFailed(savedJob === undefined);
    if (savedJob === undefined) return;
    firstUsefulRequestRef.current = newestRequestRef.current + 1;
    setJobs((oldJobs) => oldJobs.map((old) => (old.id === savedJob.id ? savedJob : old)));
  }

  return (
    <>
      <h1>{text.title}</h1>
      {changeFailed && (
        <p class="error" role="alert">
          {text.notSaved}
        </p>
      )}
      {jobs.map((job) => (
        <JobCard key={job.id} job={job} onChange={(status) => void changeStatus(job, status)} />
      ))}
    </>
  );
}

interface JobCardProps {
  readonly job: Job;
  readonly onChange: (status: JobStatus) => void;
}

function JobCard({ job, onChange }: JobCardProps): JSX.Element {
  const plate = formatPlate(job.plate);
  const nextStatus = job.status === "waiting" ? "in_repair" : "waiting";

  return (
    <article class={`job ${job.status}`} aria-label={plate}>
      <h2>{plate}</h2>
      <p class="status">{text.status[job.status]}</p>
      <button
        type="button"
        onClick={() => {
          onChange(nextStatus);
        }}
      >
        {text.changeTo[nextStatus]}
      </button>
    </article>
  );
}
