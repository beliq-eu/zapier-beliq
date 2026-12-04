import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import zapier, { type Bundle, type ZObject } from 'zapier-platform-core';
import authentication from '../src/authentication';
import validateInvoice from '../src/creates/validateInvoice';
import {
  RETRY_BUDGET_MS,
  THROTTLE_DELAY_DEFAULT_S,
  THROTTLE_DELAY_MIN_S,
  mapError,
} from '../src/lib/client';
import { validateRecorded } from '../src/lib/samples';

// A real HTTP server stands in for beliq, reached through BELIQ_BASE_URL as a
// Zapier environment variable would point a private version at a stub. Each
// test sets the answer; the server records what reached it.

interface Answer {
  status: number;
  headers?: Record<string, string>;
  body: unknown;
  /** Close the connection without an answer. */
  drop?: boolean;
}

const hits: { method: string; url: string }[] = [];
let answer: Answer;
let server: Server;
let baseUrlBefore: string | undefined;

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res) => {
    hits.push({ method: req.method ?? '', url: req.url ?? '' });
    req.resume();
    req.on('end', () => {
      if (answer.drop) {
        req.socket.destroy();
        return;
      }
      res.writeHead(answer.status, { 'Content-Type': 'application/json', ...answer.headers });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrlBefore = process.env.BELIQ_BASE_URL;
  process.env.BELIQ_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (baseUrlBefore === undefined) delete process.env.BELIQ_BASE_URL;
  else process.env.BELIQ_BASE_URL = baseUrlBefore;
  await new Promise((resolve) => server.close(resolve));
});

afterEach(() => {
  hits.length = 0;
});

const z = { errors: zapier.errors } as unknown as ZObject;
const bundle = {
  authData: { apiKey: 'test-key-123' },
  inputData: { documentText: '<Invoice/>', format: 'ubl' },
} as unknown as Bundle;

const failure = (code: string, message: string) => ({ success: false, error: { code, message } });

/** Run Validate's perform, or another call, and return what it threw. */
async function thrown(run: () => Promise<unknown> = () => validateInvoice.operation.perform(z, bundle)): Promise<Error> {
  try {
    await run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('the call resolved; a failure was expected');
}

/** A ThrottledError carries its message and delay as JSON in `message`. */
function throttled(error: Error): { message: string; delay: number } {
  expect(error).toBeInstanceOf(zapier.errors.ThrottledError);
  return JSON.parse(error.message);
}

// Past the SDK's budget, so the SDK hands the failure on at once.
const LONG_WAIT_S = RETRY_BUDGET_MS / 1000 + 10;

describe('a failure the SDK would retry goes to Zapier as a ThrottledError', () => {
  it('sends the request to BELIQ_BASE_URL', async () => {
    answer = { status: 200, body: { success: true, data: validateRecorded } };
    const result = await validateInvoice.operation.perform(z, bundle);
    expect(result.valid).toBe(validateRecorded.valid);
    expect(hits).toHaveLength(1);
    expect(hits[0].url).toMatch(/^\/v1\/validate/);
  });

  it('hands an outage to Zapier with beliq\'s Retry-After', async () => {
    answer = {
      status: 503,
      headers: { 'Retry-After': String(LONG_WAIT_S) },
      body: failure('DATABASE_UNAVAILABLE', 'The database cannot serve this request.'),
    };
    const started = Date.now();
    const error = throttled(await thrown());
    expect(error).toEqual({
      message: 'The database cannot serve this request. (DATABASE_UNAVAILABLE)',
      delay: LONG_WAIT_S,
    });
    expect(hits).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('hands a throttle to Zapier', async () => {
    answer = {
      status: 429,
      headers: { 'Retry-After': String(LONG_WAIT_S) },
      body: failure('RATE_LIMITED', 'Too many requests.'),
    };
    expect(throttled(await thrown()).delay).toBe(LONG_WAIT_S);
  });

  // With no delay in seconds the SDK spends its own retries first (1 + its
  // default of 3), with backoff, so this test runs about 5 seconds.
  it('uses the default delay when beliq names none in seconds', { timeout: 20_000 }, async () => {
    answer = {
      status: 503,
      headers: { 'Retry-After': 'Fri, 04 Dec 2026 12:00:00 GMT' },
      body: failure('ENGINE_UNAVAILABLE', 'The engine is unavailable.'),
    };
    expect(throttled(await thrown()).delay).toBe(THROTTLE_DELAY_DEFAULT_S);
    expect(hits).toHaveLength(4);
  });

  it('hands a lost connection to Zapier', { timeout: 20_000 }, async () => {
    answer = { status: 0, body: null, drop: true };
    expect(throttled(await thrown()).delay).toBe(THROTTLE_DELAY_DEFAULT_S);
    expect(hits).toHaveLength(4);
  });

  it('never asks Zapier for less than the minimum wait', async () => {
    answer = {
      status: 429,
      headers: { 'Retry-After': '0' },
      body: failure('RATE_LIMITED', 'Too many requests.'),
    };
    expect(throttled(await thrown()).delay).toBe(THROTTLE_DELAY_MIN_S);
  });
});

describe('a final failure stays a plain error', () => {
  it.each([
    [429, 'QUOTA_EXCEEDED', 'The monthly quota is used up.'],
    [400, 'VALIDATION_ERROR', 'format must be one of auto, cii, ubl.'],
    [504, 'ENGINE_TIMEOUT', 'The engine did not answer in time.'],
  ])('%i %s', async (status, code, message) => {
    answer = { status, headers: { 'Retry-After': '1' }, body: failure(code, message) };
    const error = await thrown();
    expect(error).not.toBeInstanceOf(zapier.errors.ThrottledError);
    expect(error.message).toBe(`${message} (${code})`);
    expect(hits).toHaveLength(1);
  });

  it('an error of the step\'s own, with no network cause', () => {
    const own = new TypeError('Invalid character');
    expect(mapError(z, own)).toBe(own);
  });

  it('the connection test, which Zapier does not run again', async () => {
    answer = {
      status: 503,
      headers: { 'Retry-After': String(LONG_WAIT_S) },
      body: failure('DATABASE_UNAVAILABLE', 'The database cannot serve this request.'),
    };
    const authBundle = { authData: { apiKey: 'test-key-123' } };
    const connectionTest = authentication.test as (z: ZObject, bundle: Bundle) => Promise<unknown>;
    const error = await thrown(() => connectionTest(z, authBundle as unknown as Bundle));
    expect(error).not.toBeInstanceOf(zapier.errors.ThrottledError);
    expect(error.message).toBe('The database cannot serve this request. (DATABASE_UNAVAILABLE)');
    expect(hits[0].url).toBe('/v1/me');
  });
});
