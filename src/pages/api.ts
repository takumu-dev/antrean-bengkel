import { isJobStatus, type Job, type JobStatus } from "../shared/job.ts";

/** Returns `undefined` if the server cannot be reached or does not give a correct answer. */
export async function fetchJobs(): Promise<readonly Job[] | undefined> {
  const body = await fetchJson("/api/jobs");
  if (typeof body !== "object" || body === null || !("jobs" in body)) return undefined;
  const { jobs } = body;
  return Array.isArray(jobs) && jobs.every(isJob) ? jobs : undefined;
}

/** Returns the saved job, or `undefined` if the server did not confirm the change. */
export async function changeJobStatus(jobId: number, status: JobStatus): Promise<Job | undefined> {
  const body = await fetchJson(`/api/jobs/${jobId.toString()}/status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  return isJob(body) ? body : undefined;
}

async function fetchJson(address: string, init?: RequestInit): Promise<unknown> {
  try {
    const response = await fetch(address, init);
    return await response.json();
  } catch {
    return undefined;
  }
}

function isJob(value: unknown): value is Job {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "number" &&
    "plate" in value &&
    typeof value.plate === "string" &&
    "status" in value &&
    isJobStatus(value.status)
  );
}
