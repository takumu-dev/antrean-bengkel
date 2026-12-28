import { isJobStatus, type JobStatus } from "../shared/job.ts";
import { changeJobStatus, listJobs } from "./jobs.ts";

const jobStatusAddress = new URLPattern({ pathname: "/api/jobs/:id(\\d+)/status" });

export default {
  async fetch(request, env): Promise<Response> {
    const response = await answer(request, env).catch((error: unknown) => {
      console.error(error);
      return failure(500, "server_error");
    });
    // A phone must never show an old queue from a cache.
    response.headers.set("Cache-Control", "no-store");
    return response;
  },
} satisfies ExportedHandler<Env>;

async function answer(request: Request, env: Env): Promise<Response> {
  if (new URL(request.url).pathname === "/api/jobs") {
    if (request.method !== "GET") return methodNotAllowed("GET");
    return Response.json({ jobs: await listJobs(env.DB) });
  }

  const jobId = jobStatusAddress.exec(request.url)?.pathname.groups["id"];
  if (jobId !== undefined) {
    if (request.method !== "PUT") return methodNotAllowed("PUT");
    const status = await readStatus(request);
    if (status === undefined) return failure(400, "unknown_status");
    const job = await changeJobStatus(env.DB, Number(jobId), status);
    return job === null ? failure(404, "unknown_job") : Response.json(job);
  }

  return failure(404, "unknown_address");
}

async function readStatus(request: Request): Promise<JobStatus | undefined> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return undefined;
  }
  if (typeof body !== "object" || body === null || !("status" in body)) return undefined;
  return isJobStatus(body.status) ? body.status : undefined;
}

function failure(httpStatus: number, error: string): Response {
  return Response.json({ error }, { status: httpStatus });
}

function methodNotAllowed(allowed: string): Response {
  const response = failure(405, "method_not_allowed");
  response.headers.set("Allow", allowed);
  return response;
}
