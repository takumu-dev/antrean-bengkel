import { maxLength, type NewJob, type TakeNextRequest } from "../shared/job.ts";
import { hasPlateLength, normalizePlate } from "../shared/plate.ts";
import { canAddJobs, canTakeJobs } from "../shared/staff.ts";
import { addJob, listOpenJobs, takeNext } from "./jobs.ts";
import { findSender, listStaff } from "./staff.ts";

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
  switch (new URL(request.url).pathname) {
    case "/api/jobs":
      if (request.method === "GET") return Response.json({ jobs: await listOpenJobs(env.DB) });
      if (request.method === "POST") return answerNewJob(request, env);
      return methodNotAllowed("GET, POST");
    case "/api/jobs/take-next":
      if (request.method === "POST") return answerTakeNext(request, env);
      return methodNotAllowed("POST");
    // The sign-in will replace this list. It lets a tester select who they are.
    case "/api/sample-staff":
      if (request.method === "GET") return Response.json({ staff: await listStaff(env.DB) });
      return methodNotAllowed("GET");
    default:
      return failure(404, "unknown_address");
  }
}

async function answerNewJob(request: Request, env: Env): Promise<Response> {
  const sender = await findSender(env.DB, request);
  if (sender === null || !canAddJobs(sender)) return failure(403, "not_permitted");
  const input = await readNewJob(request);
  if (input === undefined) return failure(400, "wrong_data");

  const { outcome, job } = await addJob(env.DB, input, sender.id, new Date());
  return outcome === "saved"
    ? Response.json(job, { status: 201 })
    : Response.json({ error: outcome, job }, { status: 409 });
}

async function answerTakeNext(request: Request, env: Env): Promise<Response> {
  const sender = await findSender(env.DB, request);
  if (sender === null || !canTakeJobs(sender)) return failure(403, "not_permitted");
  const input = await readTakeNextRequest(request);
  if (input === undefined) return failure(400, "wrong_data");

  const result = await takeNext(env.DB, input, sender, new Date());
  if (result.outcome === "taken") return Response.json(result.job);
  const { outcome: error, ...data } = result;
  return Response.json({ error, ...data }, { status: 409 });
}

/** Returns `undefined` if the request has no object. */
async function readBody(request: Request): Promise<object | undefined> {
  try {
    const body: unknown = await request.json();
    return typeof body === "object" && body !== null ? body : undefined;
  } catch {
    return undefined;
  }
}

/** Returns `undefined` if a value is missing or wrong. */
async function readTakeNextRequest(request: Request): Promise<TakeNextRequest | undefined> {
  const body = await readBody(request);
  if (body === undefined) return undefined;
  const requestNumber = readText(body, "requestNumber");
  if (!isRequestNumber(requestNumber)) return undefined;
  return { requestNumber, acceptsOneMore: isTrue(body, "acceptsOneMore") };
}

/** Returns `undefined` if a value is missing or wrong. */
async function readNewJob(request: Request): Promise<NewJob | undefined> {
  const body = await readBody(request);
  if (body === undefined) return undefined;
  const earlierRequestNumbers = readEarlierRequestNumbers(body);
  if (earlierRequestNumbers === undefined) return undefined;

  const input = {
    plate: normalizePlate(readText(body, "plate")),
    customerName: readText(body, "customerName"),
    problem: readText(body, "problem"),
    requestNumber: readText(body, "requestNumber"),
    earlierRequestNumbers,
    acceptsSecondJob: isTrue(body, "acceptsSecondJob"),
  };
  const isCorrect =
    hasPlateLength(input.plate) &&
    hasLength(input.customerName, maxLength.customerName) &&
    hasLength(input.problem, maxLength.problem) &&
    isRequestNumber(input.requestNumber);
  return isCorrect ? input : undefined;
}

function isRequestNumber(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/.test(value);
}

/** Most requests have no earlier tries. Returns `undefined` if the list is wrong. */
function readEarlierRequestNumbers(body: object): readonly string[] | undefined {
  const value: unknown = "earlierRequestNumbers" in body ? body.earlierRequestNumbers : [];
  return Array.isArray(value) && value.every(isRequestNumber) ? value : undefined;
}

function isTrue(body: object, name: string): boolean {
  return Object.entries(body).some(([key, value]) => key === name && value === true);
}

/** The text without spaces at its ends, or an empty text if there is none. */
function readText(body: object, name: string): string {
  const value: unknown = Object.entries(body).find(([key]) => key === name)?.[1];
  return typeof value === "string" ? value.trim() : "";
}

function hasLength(value: string, longest: number): boolean {
  return value !== "" && value.length <= longest;
}

function failure(httpStatus: number, error: string): Response {
  return Response.json({ error }, { status: httpStatus });
}

function methodNotAllowed(allowed: string): Response {
  const response = failure(405, "method_not_allowed");
  response.headers.set("Allow", allowed);
  return response;
}
