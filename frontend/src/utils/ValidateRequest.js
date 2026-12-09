// utils/validateRequest.js
// Frontend validation (before sending) + server error classification (after response).
// Works on the OpenAPI-like spec produced by parseSpec.js.
import { resolveRef, getParameters, getRequestBody } from "./parseSpec";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
const isEmpty = (v) => v === undefined || v === null || v === "";
const join = (path, key) => (path ? `${path}.${key}` : key);

function add(errors, field, kind, message, extra = {}) {
  errors.push({ field: field || "body", kind, message, ...extra });
}

/** Notepad / Postman imports only have an example body. Build a basic schema from it. */
function inferSchema(ex) {
  if (Array.isArray(ex)) return { type: "array", items: ex.length ? inferSchema(ex[0]) : {} };
  if (ex && typeof ex === "object") {
    const properties = {};
    for (const [k, v] of Object.entries(ex)) properties[k] = inferSchema(v);
    return { type: "object", properties };
  }
  if (typeof ex === "number") return { type: Number.isInteger(ex) ? "integer" : "number" };
  if (typeof ex === "string") return { type: "string" };
  if (typeof ex === "boolean") return { type: "boolean" };
  return {};
}

/**
 * coerce = true for query/path/header values (they are always typed as text in the UI),
 * coerce = false for JSON body (there "5" for an integer field IS a mismatch).
 */
function validateValue(spec, rawSchema, value, field, errors, coerce = false, depth = 0) {
  const schema = resolveRef(spec, rawSchema);
  if (!schema || depth > 8) return;

  if (schema.allOf) {
    schema.allOf.forEach((s) => validateValue(spec, s, value, field, errors, coerce, depth + 1));
    return;
  }
  if (schema.oneOf || schema.anyOf) return; // too ambiguous to judge safely

  const type = schema.type || (schema.properties ? "object" : undefined);

  if (value === null) {
    if (type && !schema.nullable) {
      add(errors, field, "type", `${field}: expected ${type}, got null`, { expected: type, received: "null" });
    }
    return;
  }

  if (schema.enum && !schema.enum.map(String).includes(String(value))) {
    add(errors, field, "enum", `${field}: must be one of ${schema.enum.join(", ")}`, {
      expected: schema.enum,
      received: value,
    });
    return;
  }

  const mismatch = (expected) =>
    add(errors, field, "type", `${field}: expected ${expected}, got ${typeOf(value)}`, {
      expected,
      received: typeOf(value),
    });

  switch (type) {
    case "integer":
    case "number": {
      const n = coerce && typeof value === "string" && value.trim() !== "" ? Number(value) : value;
      if (typeof n !== "number" || Number.isNaN(n)) return mismatch(type);
      if (type === "integer" && !Number.isInteger(n)) return mismatch("integer");
      if (schema.minimum !== undefined && n < schema.minimum)
        add(errors, field, "range", `${field}: must be >= ${schema.minimum}`);
      if (schema.maximum !== undefined && n > schema.maximum)
        add(errors, field, "range", `${field}: must be <= ${schema.maximum}`);
      return;
    }
    case "boolean": {
      const ok = typeof value === "boolean" || (coerce && (value === "true" || value === "false"));
      if (!ok) mismatch("boolean");
      return;
    }
    case "string": {
      if (typeof value !== "string") return mismatch("string");
      const bad = (what) => add(errors, field, "format", `${field}: invalid ${what}`, { received: value });
      if (schema.format === "email" && !EMAIL_RE.test(value)) bad("email");
      if (schema.format === "uuid" && !UUID_RE.test(value)) bad("uuid");
      if (schema.format === "date" && !DATE_RE.test(value)) bad("date (YYYY-MM-DD)");
      if (schema.format === "date-time" && Number.isNaN(Date.parse(value))) bad("date-time");
      if (schema.minLength !== undefined && value.length < schema.minLength)
        add(errors, field, "range", `${field}: minimum length is ${schema.minLength}`);
      if (schema.maxLength !== undefined && value.length > schema.maxLength)
        add(errors, field, "range", `${field}: maximum length is ${schema.maxLength}`);
      if (schema.pattern) {
        try {
          if (!new RegExp(schema.pattern).test(value)) bad("format (pattern)");
        } catch {
          /* bad regex in spec, ignore */
        }
      }
      return;
    }
    case "array": {
      const arr = coerce && typeof value === "string" ? value.split(",") : value;
      if (!Array.isArray(arr)) return mismatch("array");
      arr.forEach((item, i) =>
        validateValue(spec, schema.items, item, `${field}[${i}]`, errors, coerce, depth + 1)
      );
      return;
    }
    case "object": {
      if (typeOf(value) !== "object") return mismatch("object");
      for (const name of schema.required || []) {
        if (isEmpty(value[name])) {
          add(errors, join(field, name), "missing", `${join(field, name)} is required`);
        }
      }
      for (const [name, sub] of Object.entries(schema.properties || {})) {
        if (value[name] !== undefined) {
          validateValue(spec, sub, value[name], join(field, name), errors, coerce, depth + 1);
        }
      }
      return;
    }
    default:
      return;
  }
}

/**
 * @param spec      the parsed spec (from SpecContext)
 * @param endpoint  one item from getModules(spec)
 * @param input     { params: { [paramName]: string }, body: object | JSON string }
 * @returns         [{ field, kind: "missing"|"type"|"format"|"enum"|"range", message, ... }]
 */
export function validateRequest(spec, endpoint, { params = {}, body } = {}) {
  const errors = [];

  // path / query / header parameters
  for (const p of getParameters(spec, endpoint)) {
    const value = params[`${p.in}:${p.name}`] ?? params[p.name]; // app keys: "query:page"
    if (isEmpty(value)) {
      if (p.required) add(errors, p.name, "missing", `${p.name} (${p.in}) is required`);
      continue;
    }
    validateValue(spec, p.schema || p, value, p.name, errors, true);
  }

  // request body
  const rb = getRequestBody(spec, endpoint);
  if (rb?.kind === "json") {
    let data = body;
    if (typeof data === "string") {
      if (data.trim() === "") data = undefined;
      else {
        try {
          data = JSON.parse(data);
        } catch {
          add(errors, "body", "format", "Request body is not valid JSON");
          return errors;
        }
      }
    }
    if (data === undefined) {
      if (rb.required) add(errors, "body", "missing", "Request body is required");
    } else {
      let schema = rb.schema;
      const resolved = resolveRef(spec, schema);
      if (resolved && !resolved.type && !resolved.properties && !resolved.allOf && resolved.example !== undefined) {
        schema = inferSchema(resolved.example); // imported list/Postman: no real schema
      }
      if (schema) validateValue(spec, schema, data, "", errors, false);
    }
  } else if (rb?.kind === "form") {
    for (const f of rb.fields) {
      if (f.required && isEmpty(body?.[f.name])) {
        add(errors, f.name, "missing", `${f.name} is required`);
      }
    }
  }

  return errors;
}

/**
 * Turn a failed HTTP response into a labelled server error.
 * kind: "duplicate" | "auth" | "not_found" | "validation" | "server" | "client"
 */
export function classifyServerError(status, data) {
  if (!status || status < 400) return null;
  const text = typeof data === "string" ? data : JSON.stringify(data ?? "");
  let kind = "client";
  if (status === 409 || /duplicate|already exists|unique/i.test(text)) kind = "duplicate";
  else if (status === 401 || status === 403) kind = "auth";
  else if (status === 404) kind = "not_found";
  else if (status === 400 || status === 422) kind = "validation";
  else if (status >= 500) kind = "server";

  const message =
    (data && typeof data === "object" && (data.message || data.error || data.detail)) ||
    text.slice(0, 200);
  return { kind, status, message: typeof message === "string" ? message : JSON.stringify(message) };
}