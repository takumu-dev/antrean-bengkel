import type { Job, JobStatus } from "../shared/job.ts";

/** All jobs in queue order. */
export async function listJobs(db: D1Database): Promise<readonly Job[]> {
  const { results } = await db.prepare("SELECT id, plate, status FROM job ORDER BY id").all<Job>();
  return results;
}

/** Returns the changed job, or `null` if the job does not exist. */
export async function changeJobStatus(
  db: D1Database,
  jobId: number,
  status: JobStatus,
): Promise<Job | null> {
  return db
    .prepare("UPDATE job SET status = ? WHERE id = ? RETURNING id, plate, status")
    .bind(status, jobId)
    .first<Job>();
}
