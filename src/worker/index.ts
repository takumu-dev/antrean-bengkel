import {
  isOpenState,
  isStatusChange,
  maxLength,
  type CancellationRequest,
  type CorrectionRequest,
  type MechanicChangeRequest,
  type NewJob,
  type ReturnRequest,
  type StatusChangeRequest,
  type TakeNextRequest,
} from "../shared/job.ts";
import { hasPlateLength, normalizePlate } from "../shared/plate.ts";
import { isEasyPin, isPin } from "../shared/pin.ts";
import type { NewStaffMember } from "../shared/staff-record.ts";
import {
  canTakeJobs,
  isFrontDesk,
  isOwner,
  isStaffRole,
  longestStaffName,
  staffIdHeader,
  staffRoles,
  type SetupRequest,
  type SignInRequest,
  type StaffMember,
  type StaffRole,
} from "../shared/staff.ts";
import {
  findSender,
  sessionMs,
  setUpOwner,
  signIn,
  signOut,
  type Phone,
  type SetupResult,
  type SignInResult,
} from "./access.ts";
import {
  addJob,
  cancelJob,
  changeMechanic,
  changeStatus,
  correctJob,
  findJob,
  listOpenJobs,
  listReturnableJobs,
  returnJob,
  takeNext,
  type ChangeJobResult,
  type FrontDeskRefusal,
} from "./jobs.ts";
import {
  addStaff,
  findJobsToMove,
  listMechanics,
  listStaff,
  removeStaff,
  setPin,
  stopAccess,
  type ChangeStaffResult,
} from "./staff.ts";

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
  const { pathname, origin } = new URL(request.url);
  // Another website can send a request with the cookie of the staff member, but not with this origin.
  if (request.method !== "GET" && request.headers.get("Origin") !== origin) {
    return failure(403, "wrong_origin");
  }
  const phone = readPhone(request);
  switch (pathname) {
    case "/api/sign-in":
      if (request.method === "POST") return answerSignIn(request, env, phone);
      return methodNotAllowed("POST");
    case "/api/setup":
      if (request.method === "POST") return answerSetup(request, env, phone);
      return methodNotAllowed("POST");
  }

  // Each address below, also a new one, is only for people who are signed in.
  const sender = await findSender(env.DB, phone, new Date());
  const shownStaffId = request.headers.get(staffIdHeader) ?? sender?.id.toString();
  if (sender === null || shownStaffId !== sender.id.toString()) {
    return failure(401, "not_signed_in");
  }
  return answerStaff(request, env, sender, phone);
}

const answersToJobChange = {
  changes: answerStatusChange,
  mechanic: answerMechanicChange,
  correction: answerCorrection,
  cancellation: answerCancellation,
  return: answerReturn,
} as const;

function isJobChange(name: string): name is keyof typeof answersToJobChange {
  return Object.hasOwn(answersToJobChange, name);
}

async function answerStaff(
  request: Request,
  env: Env,
  sender: StaffMember,
  phone: Phone,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  const [, jobId, jobChange] = /^\/api\/jobs\/(\d{1,15})(?:\/([a-z]+))?$/.exec(pathname) ?? [];
  if (jobId !== undefined) {
    if (jobChange !== undefined) {
      if (!isJobChange(jobChange)) return failure(404, "unknown_address");
      if (request.method !== "POST") return methodNotAllowed("POST");
      return answersToJobChange[jobChange](request, env, sender, Number(jobId));
    }
    if (request.method === "GET") return answerJob(env, Number(jobId));
    return methodNotAllowed("GET");
  }
  const [, staffId, staffChange] =
    /^\/api\/staff\/(\d{1,15})\/(pin|stop|remove)$/.exec(pathname) ?? [];
  if (staffId !== undefined) {
    if (!isOwner(sender)) return failure(403, "not_permitted");
    if (request.method !== "POST") return methodNotAllowed("POST");
    if (staffChange === "pin") return answerNewPin(request, env, phone, Number(staffId));
    const endAccess = staffChange === "stop" ? stopAccess : removeStaff;
    return answerStaffChange(await endAccess(env.DB, Number(staffId), phone, new Date()));
  }
  switch (pathname) {
    case "/api/staff":
      if (!isOwner(sender)) return failure(403, "not_permitted");
      if (request.method === "GET") return Response.json({ staff: await listStaff(env.DB) });
      if (request.method === "POST") return answerNewStaffMember(request, env, phone);
      return methodNotAllowed("GET, POST");
    case "/api/jobs":
      if (request.method === "GET") return answerQueue(env, sender);
      if (request.method === "POST") return answerNewJob(request, env, sender);
      return methodNotAllowed("GET, POST");
    case "/api/jobs/take-next":
      if (request.method === "POST") return answerTakeNext(request, env, sender);
      return methodNotAllowed("POST");
    case "/api/session":
      if (request.method === "GET") return Response.json(sender);
      return methodNotAllowed("GET");
    case "/api/sign-out":
      if (request.method === "POST") return answerSignOut(request, env, phone);
      return methodNotAllowed("POST");
    default:
      return failure(404, "unknown_address");
  }
}

async function answerSignIn(request: Request, env: Env, phone: Phone): Promise<Response> {
  const input = await readSignInRequest(request);
  if (input === undefined) return failure(400, "wrong_data");
  return answerSignInResult(request, await signIn(env, input, phone, new Date()));
}

async function answerSetup(request: Request, env: Env, phone: Phone): Promise<Response> {
  const input = await readSetupRequest(request);
  if (input === undefined) return failure(400, "wrong_data");
  return answerSignInResult(request, await setUpOwner(env, input, phone, new Date()));
}

function answerSignInResult(request: Request, result: SignInResult | SetupResult): Response {
  switch (result.outcome) {
    case "signed_in": {
      const response = Response.json(result.person);
      response.headers.set("Set-Cookie", makeCookie(request, result.token, sessionMs / 1000));
      return response;
    }
    case "wrong_name_or_pin":
      return failure(401, result.outcome);
    case "locked":
    case "address_locked":
      return Response.json({ error: result.outcome, lockEnd: result.lockEnd }, { status: 429 });
    case "wrong_code":
      return failure(403, result.outcome);
    case "name_taken":
      return failure(409, result.outcome);
  }
}

async function answerSignOut(request: Request, env: Env, phone: Phone): Promise<Response> {
  await signOut(env.DB, phone);
  const response = Response.json({});
  response.headers.set("Set-Cookie", makeCookie(request, "", 0));
  return response;
}

/** A browser accepts the prefix `__Host-` only from this host and only with HTTPS. */
function cookieName(request: Request): string {
  return isSecure(request) ? "__Host-session" : "session";
}

function makeCookie(request: Request, token: string, maxAgeSeconds: number): string {
  const cookie = `${cookieName(request)}=${token}; Path=/; Max-Age=${maxAgeSeconds.toString()}`;
  // The local server has no HTTPS.
  return `${cookie}; HttpOnly; SameSite=Strict${isSecure(request) ? "; Secure" : ""}`;
}

function isSecure(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

function readPhone(request: Request): Phone {
  const start = `${cookieName(request)}=`;
  const cookies = request.headers.get("Cookie")?.split(/; */) ?? [];
  const token = cookies.find((cookie) => cookie.startsWith(start))?.slice(start.length);
  return {
    token: token === "" ? undefined : token,
    // Cloudflare sets this header, and a visitor cannot change it.
    internetAddress: request.headers.get("CF-Connecting-IP") ?? "unknown",
  };
}

async function answerQueue(env: Env, sender: StaffMember): Promise<Response> {
  const jobs = await listOpenJobs(env.DB);
  // Only the front desk can move and return a job. A mechanic does not get these lists.
  if (!isFrontDesk(sender)) return Response.json({ jobs });
  const [jobsToMove, mechanics, returnableJobs] = await Promise.all([
    findJobsToMove(env.DB, jobs),
    listMechanics(env.DB),
    listReturnableJobs(env.DB, new Date()),
  ]);
  const jobIdsToMove = jobsToMove.map(({ id }) => id);
  return Response.json({ jobs, jobIdsToMove, mechanics, returnableJobs });
}

async function answerNewStaffMember(request: Request, env: Env, phone: Phone): Promise<Response> {
  const input = await readNewStaffMember(request);
  if (input === undefined) return failure(400, "wrong_data");

  const result = await addStaff(env, input, phone, new Date());
  switch (result.outcome) {
    case "saved":
      return Response.json(result.person, { status: 201 });
    case "earlier_try_saved":
      return Response.json({ error: result.outcome, person: result.person }, { status: 409 });
    case "name_taken":
      return failure(409, result.outcome);
    case "not_signed_in":
      return failure(401, result.outcome);
  }
}

async function answerNewPin(
  request: Request,
  env: Env,
  phone: Phone,
  staffId: number,
): Promise<Response> {
  const body = await readBody(request);
  const pin = body && readNewPin(body);
  if (pin === undefined) return failure(400, "wrong_data");
  return answerStaffChange(await setPin(env, staffId, pin, phone, new Date()));
}

function answerStaffChange(result: ChangeStaffResult): Response {
  switch (result.outcome) {
    case "changed":
      return Response.json(result.person);
    case "last_owner":
      return failure(409, result.outcome);
    case "unknown_person":
      return failure(404, result.outcome);
    case "not_signed_in":
      return failure(401, result.outcome);
  }
}

async function answerNewJob(request: Request, env: Env, sender: StaffMember): Promise<Response> {
  if (!isFrontDesk(sender)) return failure(403, "not_permitted");
  const input = await readNewJob(request);
  if (input === undefined) return failure(400, "wrong_data");

  const result = await addJob(env.DB, input, sender.id, new Date());
  if (result.outcome === "saved") return Response.json(result.job, { status: 201 });
  const { outcome: error, ...data } = result;
  return Response.json({ error, ...data }, { status: 409 });
}

async function answerTakeNext(request: Request, env: Env, sender: StaffMember): Promise<Response> {
  if (!canTakeJobs(sender)) return failure(403, "not_permitted");
  const input = await readTakeNextRequest(request);
  if (input === undefined) return failure(400, "wrong_data");

  const result = await takeNext(env.DB, input, sender, new Date());
  if (result.outcome === "taken") return Response.json(result.job);
  const { outcome: error, ...data } = result;
  return Response.json({ error, ...data }, { status: 409 });
}

async function answerJob(env: Env, jobId: number): Promise<Response> {
  const job = await findJob(env.DB, jobId);
  return job === null ? failure(404, "unknown_job") : Response.json(job);
}

async function answerStatusChange(
  request: Request,
  env: Env,
  sender: StaffMember,
  jobId: number,
): Promise<Response> {
  const input = await readStatusChangeRequest(request);
  if (input === undefined) return failure(400, "wrong_data");

  return answerJobChange(await changeStatus(env.DB, jobId, input, sender, new Date()));
}

async function answerMechanicChange(
  request: Request,
  env: Env,
  sender: StaffMember,
  jobId: number,
): Promise<Response> {
  if (!isFrontDesk(sender)) return failure(403, "not_permitted");
  const input = await readMechanicChangeRequest(request);
  if (input === undefined) return failure(400, "wrong_data");

  const result = await changeMechanic(env.DB, jobId, input, sender, new Date());
  return result.outcome === "mechanic_unavailable"
    ? failure(409, result.outcome)
    : answerJobChange(result);
}

async function answerCorrection(
  request: Request,
  env: Env,
  sender: StaffMember,
  jobId: number,
): Promise<Response> {
  if (!isFrontDesk(sender)) return failure(403, "not_permitted");
  const input = await readCorrectionRequest(request);
  if (input === undefined) return failure(400, "wrong_data");

  return answerJobChange(await correctJob(env.DB, jobId, input, sender, new Date()));
}

async function answerCancellation(
  request: Request,
  env: Env,
  sender: StaffMember,
  jobId: number,
): Promise<Response> {
  if (!isFrontDesk(sender)) return failure(403, "not_permitted");
  const body = await readBody(request);
  const input = body && readCancellationRequest(body);
  if (input === undefined) return failure(400, "wrong_data");

  return answerJobChange(await cancelJob(env.DB, jobId, input, sender, new Date()));
}

async function answerReturn(
  request: Request,
  env: Env,
  sender: StaffMember,
  jobId: number,
): Promise<Response> {
  if (!isFrontDesk(sender)) return failure(403, "not_permitted");
  const input = await readReturnRequest(request);
  if (input === undefined) return failure(400, "wrong_data");

  return answerJobChange(await returnJob(env.DB, jobId, input, sender, new Date()));
}

function answerJobChange(result: ChangeJobResult | FrontDeskRefusal): Response {
  switch (result.outcome) {
    case "changed":
      return Response.json(result.job);
    case "job_changed":
    case "plate_has_open_job":
      return Response.json({ error: result.outcome, job: result.job }, { status: 409 });
    case "mechanic_unavailable":
      return Response.json({ error: result.outcome, field: result.field }, { status: 409 });
    case "too_late":
      return failure(409, result.outcome);
    case "has_job_in_repair":
      return Response.json({ error: result.outcome, jobs: result.jobs }, { status: 409 });
    case "not_permitted":
      return failure(403, result.outcome);
    case "unknown_job":
      return failure(404, result.outcome);
    case "wrong_data":
      return failure(400, result.outcome);
  }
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
async function readSignInRequest(request: Request): Promise<SignInRequest | undefined> {
  const body = await readBody(request);
  return body && readNameAndPin(body);
}

/** Returns `undefined` if a value is missing or wrong. */
async function readSetupRequest(request: Request): Promise<SetupRequest | undefined> {
  const body = await readBody(request);
  const input = body && readNameAndPin(body);
  if (body === undefined || input === undefined || isEasyPin(input.pin)) return undefined;
  return { ...input, code: readText(body, "code") };
}

function readNameAndPin(body: object): SignInRequest | undefined {
  const [name, pin] = [readText(body, "name"), readText(body, "pin")];
  return hasLength(name, longestStaffName) && isPin(pin) ? { name, pin } : undefined;
}

/** Returns `undefined` if a value is missing or wrong. */
async function readNewStaffMember(request: Request): Promise<NewStaffMember | undefined> {
  const body = await readBody(request);
  if (body === undefined) return undefined;
  const [name, pin, roles] = [readText(body, "name"), readNewPin(body), readRoles(body)];
  const requestNumber = readText(body, "requestNumber");
  const earlierRequestNumbers = readEarlierRequestNumbers(body);
  if (!hasLength(name, longestStaffName) || pin === undefined || roles === undefined) {
    return undefined;
  }
  return isRequestNumber(requestNumber) && earlierRequestNumbers !== undefined
    ? { name, roles, pin, requestNumber, earlierRequestNumbers }
    : undefined;
}

/** Returns `undefined` if there is no PIN, or if an attacker would try it first. */
function readNewPin(body: object): string | undefined {
  const pin = readText(body, "pin");
  return isPin(pin) && !isEasyPin(pin) ? pin : undefined;
}

/** Returns `undefined` if there is no role, or an unknown one. */
function readRoles(body: object): readonly StaffRole[] | undefined {
  const values: unknown = "roles" in body ? body.roles : undefined;
  if (!Array.isArray(values) || values.length === 0 || !values.every(isStaffRole)) return undefined;
  return staffRoles.filter((role) => values.includes(role));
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
async function readStatusChangeRequest(request: Request): Promise<StatusChangeRequest | undefined> {
  const body = await readBody(request);
  if (body === undefined) return undefined;
  const requestNumber = readText(body, "requestNumber");
  const change = readText(body, "change");
  const version = readWholeNumber(body, "version");
  if (!isRequestNumber(requestNumber) || !isStatusChange(change)) return undefined;
  if (typeof version !== "number") return undefined;
  return { requestNumber, change, version, acceptsOneMore: isTrue(body, "acceptsOneMore") };
}

/** Returns `undefined` if a value is missing or wrong. */
async function readMechanicChangeRequest(
  request: Request,
): Promise<MechanicChangeRequest | undefined> {
  const body = await readBody(request);
  if (body === undefined) return undefined;
  const requestNumber = readText(body, "requestNumber");
  const version = readWholeNumber(body, "version");
  const mechanicId = readWholeNumber(body, "mechanicId");
  if (!isRequestNumber(requestNumber) || typeof version !== "number") return undefined;
  return mechanicId === undefined ? undefined : { requestNumber, mechanicId, version };
}

/** Returns `undefined` if a value is missing or wrong. */
async function readCorrectionRequest(request: Request): Promise<CorrectionRequest | undefined> {
  const body = await readBody(request);
  const data = body && readJobData(body);
  const version = body && readCancellationRequest(body);
  if (body === undefined || data === undefined || version === undefined) return undefined;
  const status = readText(body, "status");
  const namedMechanicId = readWholeNumber(body, "namedMechanicId");
  const repairMechanicId = readWholeNumber(body, "repairMechanicId");
  if (!isOpenState(status) || namedMechanicId === undefined || repairMechanicId === undefined) {
    return undefined;
  }
  return { ...version, ...data, status, namedMechanicId, repairMechanicId };
}

/** Returns `undefined` if a value is missing or wrong. */
function readCancellationRequest(body: object): CancellationRequest | undefined {
  const requestNumber = readText(body, "requestNumber");
  const version = readWholeNumber(body, "version");
  if (!isRequestNumber(requestNumber) || typeof version !== "number") return undefined;
  return { requestNumber, version };
}

/** Returns `undefined` if a value is missing or wrong. */
async function readReturnRequest(request: Request): Promise<ReturnRequest | undefined> {
  const body = await readBody(request);
  const version = body && readCancellationRequest(body);
  if (body === undefined || version === undefined) return undefined;
  const input = { ...version, acceptsSecondJob: isTrue(body, "acceptsSecondJob") };
  if (!("mechanicId" in body)) return input;
  const mechanicId = readWholeNumber(body, "mechanicId");
  return mechanicId === undefined ? undefined : { ...input, mechanicId };
}

/** The data that a person types. Returns `undefined` if a value is missing or wrong. */
function readJobData(
  body: object,
): Pick<CorrectionRequest, "plate" | "customerName" | "problem"> | undefined {
  const data = {
    plate: normalizePlate(readText(body, "plate")),
    customerName: readText(body, "customerName"),
    problem: readText(body, "problem"),
  };
  const isCorrect =
    hasPlateLength(data.plate) &&
    hasLength(data.customerName, maxLength.customerName) &&
    hasLength(data.problem, maxLength.problem);
  return isCorrect ? data : undefined;
}

/** Returns `undefined` if a value is missing or wrong. */
async function readNewJob(request: Request): Promise<NewJob | undefined> {
  const body = await readBody(request);
  const data = body && readJobData(body);
  if (body === undefined || data === undefined) return undefined;
  const requestNumber = readText(body, "requestNumber");
  const earlierRequestNumbers = readEarlierRequestNumbers(body);
  const namedMechanicId =
    "namedMechanicId" in body ? readWholeNumber(body, "namedMechanicId") : null;
  if (earlierRequestNumbers === undefined || namedMechanicId === undefined) return undefined;
  if (!isRequestNumber(requestNumber)) return undefined;
  const acceptsSecondJob = isTrue(body, "acceptsSecondJob");
  return { ...data, namedMechanicId, requestNumber, earlierRequestNumbers, acceptsSecondJob };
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

/** `null` stays `null`. Returns `undefined` if the value is missing or not a whole number. */
function readWholeNumber(body: object, name: string): number | null | undefined {
  const value: unknown = Object.entries(body).find(([key]) => key === name)?.[1];
  return value === null || (typeof value === "number" && Number.isSafeInteger(value))
    ? value
    : undefined;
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
