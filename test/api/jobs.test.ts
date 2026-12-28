import { applyD1Migrations, reset } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test } from "vitest";
import addSampleJobs from "../../sample-data/jobs.sql?raw";

async function readJobs(): Promise<unknown> {
  const response = await exports.default.fetch("https://queue.test/api/jobs");
  expect(response.status).toBe(200);
  return response.json();
}

function changeStatus(jobId: string, body: unknown): Promise<Response> {
  return exports.default.fetch(`https://queue.test/api/jobs/${jobId}/status`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.exec(addSampleJobs);
});

afterEach(async () => {
  await reset();
});

test("the list of jobs has the plate and the status of the sample job", async () => {
  expect(await readJobs()).toEqual({
    jobs: [{ id: 1, plate: "B1234XYZ", status: "waiting" }],
  });
});

test("a new status is in the answer and in the list", async () => {
  const response = await changeStatus("1", { status: "in_repair" });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: 1, plate: "B1234XYZ", status: "in_repair" });
  expect(await readJobs()).toEqual({
    jobs: [{ id: 1, plate: "B1234XYZ", status: "in_repair" }],
  });
});

test("a status that does not exist is refused and changes nothing", async () => {
  const response = await changeStatus("1", { status: "sold" });

  expect(response.status).toBe(400);
  expect(await readJobs()).toMatchObject({ jobs: [{ status: "waiting" }] });
});

test.each(["", "{", "null", '"in_repair"', "{}"])(
  "a change with the text %j instead of a status is refused",
  async (body) => {
    const response = await exports.default.fetch("https://queue.test/api/jobs/1/status", {
      method: "PUT",
      body,
    });

    expect(response.status).toBe(400);
  },
);

test.each(["2", "0", "abc", "1.5", "1e0", "0x1"])(
  "a change of the unknown job %s is not found",
  async (jobId) => {
    const response = await changeStatus(jobId, { status: "in_repair" });

    expect(response.status).toBe(404);
  },
);

test("only a PUT request changes a status", async () => {
  const response = await exports.default.fetch("https://queue.test/api/jobs/1/status", {
    method: "POST",
    body: JSON.stringify({ status: "in_repair" }),
  });

  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe("PUT");
  expect(await readJobs()).toMatchObject({ jobs: [{ status: "waiting" }] });
});

test("an unknown address of the API is not found", async () => {
  const response = await exports.default.fetch("https://queue.test/api/unknown");

  expect(response.status).toBe(404);
});

test("no cache keeps the list of jobs", async () => {
  const response = await exports.default.fetch("https://queue.test/api/jobs");

  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("adding the sample data again keeps a changed status", async () => {
  await changeStatus("1", { status: "in_repair" });

  await env.DB.exec(addSampleJobs);

  expect(await readJobs()).toEqual({
    jobs: [{ id: 1, plate: "B1234XYZ", status: "in_repair" }],
  });
});

test("the list of jobs is only for reading", async () => {
  const response = await exports.default.fetch("https://queue.test/api/jobs", { method: "POST" });

  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe("GET");
});

test("an error in the server gives an answer without details of the code", async () => {
  await env.DB.exec("DROP TABLE job");

  const response = await exports.default.fetch("https://queue.test/api/jobs");

  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "server_error" });
});

test("the list of jobs is in queue order", async () => {
  await env.DB.exec("INSERT INTO job (plate, status) VALUES ('B5678ABC', 'waiting')");

  expect(await readJobs()).toMatchObject({ jobs: [{ plate: "B1234XYZ" }, { plate: "B5678ABC" }] });
});
