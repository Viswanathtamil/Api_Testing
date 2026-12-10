import { getParameters, getRequestBody, paramDefault, getModules, originOf } from "./parseSpec.js";
import { runRequest } from "./requestRunner.js";

/** Value to use for a required parameter when the spec gives no example. */
function fallbackValue(p) {
  const d = paramDefault(p);
  if (d !== "") return d;
  return (p.schema || p).type === "boolean" ? "true" : "1";
}

/** Turn a result into a status category used by the summary and the table. */
export function classify(r) {
  if (!r) return "pending";
  if (r.skipped) return "skipped";
  if (r.error) return "failed";
  if (r.partial === "timeout") return "slow"; // server answered, body did not finish in time
  if (r.status >= 200 && r.status < 400) return "ok";
  if (r.status === 401 || r.status === 403) return "auth";
  if (r.status >= 500) return "server";
  return "client";
}

export const CATEGORY_LABEL = {
  pending: "Waiting",
  ok: "Working",
  auth: "Needs token",
  client: "Client error",
  server: "Server error",
  slow: "Slow response",
  failed: "Unreachable",
  skipped: "Skipped",
};

/** Domain (origin) an endpoint belongs to: its own absolute URL, else the default base URL. */
export function domainOfEndpoint(endpoint, baseUrl = "") {
  return originOf(endpoint.path) || originOf(baseUrl) || "default";
}

/**
 * Verify the response: actual status must be one of the codes documented in the spec;
 * when the spec documents none, any 2xx counts as correct.
 */
function withVerdict(endpoint, res, domain) {
  if (res.skipped) return { ...res, domain, verified: null };
  if (res.error) return { ...res, domain, verified: false };
  const expected = Object.keys(endpoint.op?.responses || {}).filter((c) => /^\d{3}$/.test(c));
  const verified = expected.length
    ? expected.includes(String(res.status))
    : res.status >= 200 && res.status < 300;
  return { ...res, domain, verified, expected };
}

/**
 * Runs runRequest with an optional timeout, optional retries and an optional stop signal.
 * Defaults (timeoutMs = 0, retries = 0, no signal) keep the old behaviour.
 * The timeout / stop really CANCELS the fetch (AbortController), not just the waiting.
 */
async function runGuarded(args, { timeoutMs = 0, retries = 0, signal } = {}) {
  // Only retry GET: retrying POST/PUT/DELETE could create or delete things twice.
  const maxRetries = args.endpoint?.method === "GET" ? retries : 0;
  let res;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) return { error: true, message: "Stopped by user.", url: "", time: 0 };

    const ctrl = new AbortController();
    let timedOut = false;
    let threw = false;
    const onStop = () => ctrl.abort();
    signal?.addEventListener("abort", onStop, { once: true });
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          ctrl.abort();
        }, timeoutMs)
      : null;
    try {
      res = await runRequest({ ...args, signal: ctrl.signal, timeoutMs: timeoutMs || undefined });
    } catch (e) {
      threw = true; // e.g. missing path parameter: retrying will not help
      res = { error: true, message: e.message, url: "" };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onStop);
    }

    if (timedOut && res.error) res = { ...res, message: `Timed out after ${timeoutMs} ms` };
    if (signal?.aborted) return res.error ? { ...res, message: "Stopped by user." } : res;
    const retryable = !threw && (res.error || res.status >= 500);
    if (!retryable || attempt === maxRetries) return res;
  }
  return res;
}

/**
 * Send one endpoint using sample values, so it can be run without any typing.
 * live = true  -> `tokens` is a private copy that requestRunner may update with the
 *                 newest CSRF values (used by "Check Status of All").
 * options      -> { timeoutMs, retries, signal } (all optional, default = off)
 */
export async function checkEndpoint({
  spec,
  endpoint,
  baseUrl,
  token,
  tokens = {},
  live = false,
  options = {},
}) {
  const domain = domainOfEndpoint(endpoint, baseUrl);
  const params = getParameters(spec, endpoint);
  const body = getRequestBody(spec, endpoint);

  if (body?.kind === "form" && body.fields.some((f) => f.isFile && f.required)) {
    return withVerdict(
      endpoint,
      { skipped: true, message: "Needs a file upload. Test it manually from its module page." },
      domain
    );
  }
  if (!baseUrl && !/^https?:\/\//i.test(endpoint.path)) {
    return withVerdict(endpoint, { error: true, message: "Base URL is empty.", url: "" }, domain);
  }

  const values = {};
  for (const p of params) {
    const v = p.required || p.in === "path" ? fallbackValue(p) : paramDefault(p);
    if (v !== "") values[`${p.in}:${p.name}`] = v;
  }
  const formValues = {};
  if (body?.kind === "form") {
    body.fields.forEach((f) => {
      if (!f.isFile && f.required) formValues[f.name] = "1";
    });
  }

  try {
    const res = await runGuarded(
      {
        baseUrl,
        endpoint,
        params,
        values,
        token,
        tokens,
        live,
        bodyKind: body?.kind,
        bodyText: body?.kind === "json" ? JSON.stringify(body.sample ?? {}) : "",
        formValues,
        contentType: body?.contentType,
      },
      options
    );
    return withVerdict(endpoint, res, domain);
  } catch (e) {
    return withVerdict(endpoint, { error: true, message: e.message, url: "" }, domain);
  }
}

/** True when at least one domain has CSRF switched on. */
function anyCsrf(tokens) {
  return Object.values(tokens || {}).some((v) => v && typeof v === "object" && v.csrfEnabled);
}

/**
 * "Check Status of All": runs every endpoint (all methods, all domains).
 * onResult(endpoint, result) is called as each one finishes, so the UI can update live.
 * Returns a Map: endpoint.id -> result.
 *
 * CSRF: the server may send a new token in every response. So
 *  - the run works on a LIVE COPY of the tokens, which requestRunner keeps up to date,
 *  - when CSRF is on, requests run one after another (concurrency 1), otherwise two
 *    parallel requests could use a token the server has just replaced.
 *
 * options -> { timeoutMs, retries } (optional), e.g. { timeoutMs: 15000, retries: 1 }
 */
export async function checkAll({
  spec,
  baseUrl,
  token,
  tokens = {},
  onResult,
  concurrency = 4,
  options = {},
  signal, // optional AbortSignal: Stop button cancels requests that are in flight
  shouldStop = () => false,
}) {
  const seen = new Set();
  const endpoints = Object.values(getModules(spec))
    .flat()
    .filter((e) => (seen.has(e.id) ? false : seen.add(e.id)));

  const live = JSON.parse(JSON.stringify(tokens || {}));
  const workers = anyCsrf(live) ? 1 : concurrency;

  const opts = signal ? { ...options, signal } : options;
  const results = new Map();
  let next = 0;
  const worker = async () => {
    while (next < endpoints.length && !shouldStop() && !signal?.aborted) {
      const ep = endpoints[next++];
      const res = await checkEndpoint({
        spec,
        endpoint: ep,
        baseUrl,
        token,
        tokens: live,
        live: true,
        options: opts,
      });
      results.set(ep.id, res);
      onResult?.(ep, res);
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, endpoints.length) }, worker));
  return results;
}

/** Dashboard summary: per-domain and overall counts (status category, verified, avg time). */
export function summarize(endpoints, results) {
  const byDomain = {};
  const total = { total: 0, ok: 0, verified: 0, failed: 0, skipped: 0, statusCodes: {} };
  for (const ep of endpoints) {
    const r = results.get ? results.get(ep.id) : results[ep.id];
    if (!r) continue;
    const d = r.domain || "default";
    const s = (byDomain[d] ||= {
      total: 0,
      ok: 0,
      verified: 0,
      failed: 0,
      skipped: 0,
      statusCodes: {},
      timeSum: 0,
      timedCount: 0,
    });
    const cat = classify(r);
    for (const t of [s, total]) {
      t.total++;
      if (cat === "ok") t.ok++;
      else if (cat === "skipped") t.skipped++;
      else t.failed++;
      if (r.verified) t.verified++;
      if (r.status) t.statusCodes[r.status] = (t.statusCodes[r.status] || 0) + 1;
    }
    // average only over requests that actually have a measured time
    if (r.time) {
      s.timeSum += r.time;
      s.timedCount++;
    }
  }
  for (const s of Object.values(byDomain)) {
    s.avgTime = s.timedCount ? Math.round(s.timeSum / s.timedCount) : 0;
  }
  return { byDomain, total };
}