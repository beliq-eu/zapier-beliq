import { Beliq, BeliqApiError, retryClass } from '@beliq/sdk';
import type { ZObject } from 'zapier-platform-core';

/**
 * Zapier ends every action's perform at 30 seconds
 * (https://docs.zapier.com/platform/build/troubleshoot-action-timeouts). The
 * SDK's default budget of 15 minutes would always be cut there, with Zapier's
 * "did not respond in-time" in place of beliq's own error. With this budget no
 * retry starts later than 20 seconds after the SDK call's first attempt. The
 * budget bounds when an attempt starts, not how long it runs, and the perform's
 * file download before the call and file stash after it count toward Zapier's
 * 30 seconds too: an attempt still running then meets Zapier's cut.
 */
export const RETRY_BUDGET_MS = 20_000;

/**
 * Zapier's wait before it runs a throttled step again, when beliq's answer gave
 * no `Retry-After` in seconds.
 */
export const THROTTLE_DELAY_DEFAULT_S = 60;

/**
 * The shortest wait Zapier is asked for. A `Retry-After: 0` that the SDK has
 * already retried into would otherwise send the next run straight back into
 * the same limit.
 */
export const THROTTLE_DELAY_MIN_S = 10;

export interface BeliqAuthData {
  apiKey?: string;
}

/**
 * Build a configured beliq SDK client from the connected account. The SDK owns
 * the wire format (raw-body upload, content-type sniff, the `{success,data,error}`
 * envelope), so every create drives the same tested transport. An optional
 * `fetchImpl` lets tests inject a recording fetch in place of the global one.
 */
export function createClient(authData: BeliqAuthData, fetchImpl?: typeof fetch): Beliq {
  return new Beliq({
    apiKey: authData?.apiKey ?? '',
    fetch: fetchImpl,
    retryBudgetMs: RETRY_BUDGET_MS,
    // BELIQ_BASE_URL is a Zapier environment variable that points a version at
    // another API host. Only the integration's own team can set one
    // (`zapier-platform env:set`), for a private version run against a stub.
    // Zapier copies a version's variables into every version pushed after it,
    // so it must be unset before a version is promoted.
    baseUrl: process.env.BELIQ_BASE_URL?.trim() || undefined,
  });
}

/**
 * Turn an SDK error into a final Error with a readable message. A
 * BeliqApiError carries the typed `{ code, message }` from beliq's error
 * envelope; anything else is surfaced verbatim.
 */
export function finalError(error: unknown): Error {
  if (error instanceof BeliqApiError) {
    return new Error(error.code ? `${error.message} (${error.code})` : error.message);
  }
  return error instanceof Error ? error : new Error(String(error));
}

/** A failure `fetch` threw for the network, which names its cause by a code. */
function isNetworkFailure(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown } } | undefined)?.cause;
  return typeof cause?.code === 'string';
}

/**
 * Turn a step's SDK error into the error Zapier should see. A beliq answer or a
 * network failure the SDK would have retried, had its budget allowed (an
 * outage, a rate limit, a lost connection), becomes a `ThrottledError`, so
 * Zapier runs the step again after a wait instead of failing the run. beliq
 * does not charge a repeat of a charged request within 15 minutes, up to 10
 * repeats, and the step sends the same bytes again. Every other failure is
 * final, an error of this code's own included.
 */
export function mapError(z: ZObject, error: unknown): Error {
  const retry = retryClass(error);
  const retriable = retry === 'budget' || retry === 'count';
  if (retriable && (error instanceof BeliqApiError || isNetworkFailure(error))) {
    const named = error instanceof BeliqApiError ? error.retryAfterSeconds : undefined;
    const delay = Math.max(named ?? THROTTLE_DELAY_DEFAULT_S, THROTTLE_DELAY_MIN_S);
    return new z.errors.ThrottledError(finalError(error).message, delay);
  }
  return finalError(error);
}

/** Coerce an object or JSON-string value into a non-empty plain object, or undefined. */
export function asJsonObject(value: unknown): Record<string, unknown> | undefined {
  let candidate: unknown = value;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (trimmed === '') {
      return undefined;
    }
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
    const obj = candidate as Record<string, unknown>;
    return Object.keys(obj).length > 0 ? obj : undefined;
  }
  return undefined;
}
