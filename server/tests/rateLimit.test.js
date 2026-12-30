import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "../middleware/rateLimit.js";

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    set(key, value) {
      headers[key] = value;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
}

test("createRateLimiter allows requests up to max and blocks afterwards", () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 2, message: "Slow down" });
  const req = { ip: "127.0.0.1" };

  let nextCalls = 0;
  const next = () => {
    nextCalls += 1;
  };

  limiter(req, createMockRes(), next);
  limiter(req, createMockRes(), next);
  assert.equal(nextCalls, 2);

  const blockedRes = createMockRes();
  limiter(req, blockedRes, next);
  assert.equal(nextCalls, 2);
  assert.equal(blockedRes.statusCode, 429);
  assert.deepEqual(blockedRes.body, { message: "Slow down" });
  assert.ok(Number(blockedRes.headers["Retry-After"]) >= 1);
});

test("createRateLimiter isolates counters by IP", () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
  let nextCalls = 0;
  const next = () => {
    nextCalls += 1;
  };

  limiter({ ip: "10.0.0.1" }, createMockRes(), next);
  limiter({ ip: "10.0.0.2" }, createMockRes(), next);
  assert.equal(nextCalls, 2);
});
