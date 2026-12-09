const METHODS = ["get", "post", "put", "delete", "patch", "head", "options"];

const METHOD_RE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(.*)$/i;

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url.split("/").filter(Boolean)[0] || "APIs";
  }
}

/** "https://api.one.com/v1/users" -> "https://api.one.com" ("" if not absolute). */
export function originOf(u) {
  try {
    return new URL(u).origin;
  } catch {
    return "";
  }
}

/** Build an OpenAPI-like object from a flat list of {method,url,tag,summary,body,headers}. */
function buildSpec(title, items, meta = {}) {
  const spec = { openapi: "3.0.0", info: { title, version: "imported" }, paths: {} };
  const hasMeta =
    meta.token || meta.baseUrl || meta.servers?.length || Object.keys(meta.tokens || {}).length;
  if (hasMeta) spec["x-api-test"] = meta; // removed again in SpecContext.loadSpec
  for (const it of items) {
    const op = { tags: [it.tag], summary: it.summary || "" };
    if (it.headers?.length) {
      op.parameters = it.headers.map((h) => ({
        name: h.name,
        in: "header",
        required: false,
        schema: { type: "string", default: h.value },
      }));
    }
    if (it.body !== undefined) {
      op.requestBody = { content: { "application/json": { schema: { example: it.body } } } };
    }
    (spec.paths[it.url] ||= {})[it.method.toLowerCase()] = op;
  }
  return spec;
}

/**
 * Notepad format: one API per line.
 *
 *   base_url: https://api.one.com        <- starts a section (5+ sections allowed)
 *   token: abc123                        <- token for the section's domain
 *   GET /users                           <- relative path gets the section's base URL
 *   POST /orders {"id":1}
 *   GET https://api.other.com/health     <- absolute URLs always win
 */
function parseTextList(text) {
  const items = [];
  const meta = { servers: [], tokens: {} };
  let currentBase = "";
  const rawLines = text.split(/\r?\n/);
  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i].trim().replace(/^[-*\u2022]\s*/, "");
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;

    // Settings lines:  Authorization: Bearer xxx | token=xxx | base_url: https://...
    const kv =
      line.match(/^(authorization|auth|token|jwt|access[_-]?token)\s*[:=]\s*(.+)$/i) ||
      line.match(/^(bearer)\s+(\S{10,})$/i);
    if (kv) {
      const v = kv[2].trim().replace(/^(bearer|token)\s+/i, "");
      if (v && !v.includes("{{")) {
        meta.token = v; // global fallback (old behaviour)
        if (currentBase) meta.tokens[originOf(currentBase)] = v; // token of this domain
      }
      continue;
    }
    const bu = line.match(/^(base[_ -]?url|server|host)\s*[:=]\s*(https?:\/\/\S+)$/i);
    if (bu) {
      currentBase = bu[2].replace(/\/$/, "");
      meta.baseUrl ||= currentBase; // first one = default
      if (!meta.servers.includes(currentBase)) meta.servers.push(currentBase);
      continue;
    }

    let method = "GET";
    let rest = line;
    const m = line.match(METHOD_RE);
    if (m) {
      method = m[1].toUpperCase();
      rest = m[2].trim();
    }
    const um = rest.match(/^(\S+)\s*(.*)$/);
    if (!um) continue;
    let url = um[1];
    if (!/^https?:\/\//i.test(url) && !url.startsWith("/")) continue;
    // A relative path is accepted only with an explicit method (GET /users) or inside a
    // base_url section. A bare "/Font" line is NOT an API (this was the PDF-junk bug).
    if (url.startsWith("/") && !m && !currentBase) continue;
    if (url.startsWith("/") && !/^\/[\w\-./{}:~%?=&]*$/.test(url)) continue;
    if (url.startsWith("/") && currentBase) url = currentBase + url; // attach section's base URL
    let body;
    if (um[2] && /^[{[]/.test(um[2])) {
      try {
        body = JSON.parse(um[2]);
      } catch {
        /* ignore invalid body */
      }
    }
    // Multi-line JSON body written on the lines right below the API line:
    //   POST https://api.one.com/orders
    //   {
    //     "id": 1
    //   }
    if (body === undefined && !um[2]) {
      let j = i + 1;
      while (j < rawLines.length && !rawLines[j].trim()) j++;
      if (j < rawLines.length && /^[{[]/.test(rawLines[j].trim())) {
        let buf = "";
        for (let k = j; k < rawLines.length && k < j + 300; k++) {
          const t = rawLines[k].trim();
          if (k > j && (METHOD_RE.test(t) || t.startsWith("====="))) break;
          buf += rawLines[k] + "\n";
          try {
            body = JSON.parse(buf);
            i = k; // body lines are consumed, do not parse them again
            break;
          } catch {
            /* body not finished yet, keep reading lines */
          }
        }
      }
    }
    const tag = url.startsWith("/") ? url.split("/").filter(Boolean)[0] || "APIs" : hostOf(url);
    items.push({ method, url, tag, summary: "", body });
  }
  return { items, meta };
}


/**
 * Free-text scanner (PDF, Word, docs, notes): finds base URL, token and endpoints anywhere
 * in the text, not only at the start of a line.
 */
function parseLooseText(text) {
  const items = [];
  const meta = { servers: [], tokens: {} };
  const clip = (u) => u.replace(/[.,;:)\]}>"']+$/, "");

  const bu = text.match(/base[_ -]?url\s*[:=]?\s*(https?:\/\/[^\s"'<>)]+)/i);
  let base = "";
  if (bu) {
    base = clip(bu[1]).replace(/\/$/, "");
    meta.baseUrl = base;
    meta.servers.push(base);
  }
  const tk = text.match(/\b(?:Bearer|Token)\s+([A-Za-z0-9._~+/=-]{20,})/);
  if (tk) {
    meta.token = tk[1];
    if (base) meta.tokens[originOf(base)] = tk[1];
  }

  const seen = new Set();
  const add = (method, raw) => {
    let url = clip(raw);
    if (url.startsWith("/") && base) url = base + url;
    const key = `${method} ${url}`;
    if (seen.has(key)) return;
    seen.add(key);
    const tag = url.startsWith("/") ? url.split("/").filter(Boolean)[0] || "APIs" : hostOf(url);
    items.push({ method, url, tag, summary: "" });
  };

  const re = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(https?:\/\/[^\s"'<>)]+|\/[A-Za-z0-9_\-./{}:~%?=&]+)/gi;
  let m;
  while ((m = re.exec(text))) add(m[1].toUpperCase(), m[2]);

  if (!items.length) {
    // last resort: every absolute URL in the text becomes a GET
    for (const u of text.match(/https?:\/\/[^\s"'<>)]+/g) || []) add("GET", u);
  }
  return { items, meta };
}

function convertPostman(col) {
  const vars = {};
  (col.variable || []).forEach((v) => v.key && (vars[v.key] = v.value ?? ""));
  const sub = (str) =>
    String(str ?? "").replace(/\{\{([^}]+)\}\}/g, (m, k) => (vars[k.trim()] ? vars[k.trim()] : m));
  const meta = { servers: [], tokens: {} };

  const bearerOf = (auth) =>
    auth?.type === "bearer" ? (auth.bearer || []).find((x) => x.key === "token")?.value : undefined;
  const keepToken = (v, url) => {
    const t = sub(v || "").trim().replace(/^(bearer|token)\s+/i, "");
    if (!t || t.includes("{{")) return;
    if (!meta.token) meta.token = t;
    const o = url ? originOf(url) : "";
    if (o) meta.tokens[o] ||= t; // per-domain token
  };
  keepToken(bearerOf(col.auth));

  // Every variable that holds a URL is a server (supports many base URLs).
  for (const k of Object.keys(vars)) {
    if (/^https?:\/\//i.test(vars[k] || "")) {
      const u = vars[k].replace(/\/$/, "");
      if (!meta.servers.includes(u)) meta.servers.push(u);
    }
  }
  for (const k of ["baseUrl", "base_url", "baseURL", "BASE_URL", "apiUrl", "url", "host"]) {
    if (/^https?:\/\//i.test(vars[k] || "")) {
      meta.baseUrl = vars[k].replace(/\/$/, "");
      break;
    }
  }

  const items = [];
  const walk = (list, folder) => {
    for (const it of list || []) {
      if (it.item) {
        walk(it.item, it.name);
        continue;
      }
      const r = it.request;
      if (!r) continue;
      const req = typeof r === "string" ? { method: "GET", url: r } : r;
      const raw = typeof req.url === "string" ? req.url : req.url?.raw;
      if (!raw) continue;
      const url = sub(raw);
      keepToken(bearerOf(req.auth) || bearerOf(it.auth), url);
      let body;
      if (req.body?.mode === "raw" && req.body.raw) {
        try {
          body = JSON.parse(sub(req.body.raw));
        } catch {
          /* non-JSON raw body ignored */
        }
      }
      const headers = [];
      for (const h of req.header || []) {
        if (h.disabled || !h.key) continue;
        const key = h.key.toLowerCase();
        if (key === "authorization") keepToken(h.value, url); // token never stored as a header default
        else if (key !== "content-type") headers.push({ name: h.key, value: sub(h.value) });
      }
      items.push({
        method: (req.method || "GET").toUpperCase(),
        url,
        tag: folder || "Requests",
        summary: it.name || "",
        body,
        headers,
      });
    }
  };
  walk(col.item, null);
  return buildSpec(col.info?.name || "Postman collection", items, meta);
}

/**
 * Read text from ANY uploaded file and turn it into a spec object.
 * Supports: Swagger/OpenAPI JSON, Postman collection JSON, JSON list of APIs,
 * and plain text lists (one API per line).
 */
export function parseSpecText(text, fileName = "API list") {
  const clean = text.replace(/^\uFEFF/, "");
  if (clean.startsWith("%PDF") || clean.includes("\u0000")) {
    throw new Error(
      "This is a binary file (PDF/Word/etc.) and its text could not be read. Use the file reader (readFileText) or upload JSON / text."
    );
  }
  let json;
  try {
    json = JSON.parse(clean);
  } catch {
    json = undefined;
  }

  if (json !== undefined) {
    if (json && typeof json.paths === "object") return json; // Swagger / OpenAPI
    if (json && Array.isArray(json.item)) return convertPostman(json); // Postman
    if (Array.isArray(json)) {
      const lines = json.filter((x) => typeof x === "string").join("\n");
      const { items, meta } = parseTextList(lines);
      json.forEach((x) => {
        if (x && typeof x === "object" && x.url) {
          items.push({
            method: (x.method || "GET").toUpperCase(),
            url: x.url,
            tag: hostOf(x.url),
            summary: x.name || "",
            body: x.body,
          });
        }
      });
      if (items.length) return buildSpec(fileName, items, meta);
    }
    throw new Error(
      "This JSON is not a Swagger/OpenAPI file, a Postman collection, or a list of APIs."
    );
  }

  let { items, meta } = parseTextList(clean);
  if (!items.length) ({ items, meta } = parseLooseText(clean));
  if (!items.length) {
    throw new Error(
      "No APIs found in this file. Use Swagger/OpenAPI JSON, a Postman collection, or a text file with one API per line, e.g.  GET https://example.com/api/users"
    );
  }
  return buildSpec(fileName, items, meta);
}

/** Default value for a parameter from its example / default / enum. */
export function paramDefault(p) {
  const sc = p.schema || p;
  const v = p.example ?? sc.example ?? sc.default ?? (sc.enum ? sc.enum[0] : undefined);
  return v === undefined ? "" : String(v);
}

/** Work out the base URL from OpenAPI 3 (servers) or Swagger 2 (host/basePath). */
export function getBaseUrl(spec) {
  const sv = spec.servers?.[0]?.url;
  if (sv && /^https?:\/\//i.test(sv)) return sv.replace(/\/$/, "");
  if (spec.host) {
    const scheme = spec.schemes?.[0] || "https";
    return `${scheme}://${spec.host}${spec.basePath || ""}`.replace(/\/$/, "");
  }
  return "";
}

/** Follow "$ref": "#/components/schemas/X" style references. */
export function resolveRef(spec, node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 10) return node;
  if (node.$ref) {
    let cur = spec;
    for (const part of node.$ref.replace(/^#\//, "").split("/")) cur = cur?.[part];
    return resolveRef(spec, cur, depth + 1);
  }
  return node;
}

/** Group endpoints by tag (module). Falls back to first path segment. */
export function getModules(spec) {
  const modules = {};
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const m of METHODS) {
      const op = item[m];
      if (!op) continue;
      const tags = op.tags?.length ? op.tags : [path.split("/").filter(Boolean)[0] || "default"];
      for (const tag of tags) {
        (modules[tag] ||= []).push({
          id: `${m}:${path}`,
          method: m.toUpperCase(),
          path,
          op,
          pathLevelParams: item.parameters || [],
        });
      }
    }
  }
  return modules;
}

/** Generate a sample JSON value from a schema. */
export function sampleFromSchema(spec, schema, depth = 0) {
  schema = resolveRef(spec, schema);
  if (!schema || depth > 6) return null;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum) return schema.enum[0];
  if (schema.allOf) {
    return Object.assign({}, ...schema.allOf.map((s) => sampleFromSchema(spec, s, depth + 1)));
  }
  if (schema.oneOf || schema.anyOf) {
    return sampleFromSchema(spec, (schema.oneOf || schema.anyOf)[0], depth + 1);
  }
  if (schema.type === "array") return [sampleFromSchema(spec, schema.items, depth + 1)];
  if (schema.type === "object" || schema.properties) {
    const out = {};
    for (const [k, v] of Object.entries(schema.properties || {})) {
      out[k] = sampleFromSchema(spec, v, depth + 1);
    }
    return out;
  }
  switch (schema.type) {
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return true;
    case "string":
      if (schema.format === "date-time") return new Date().toISOString();
      if (schema.format === "date") return new Date().toISOString().slice(0, 10);
      if (schema.format === "email") return "user@example.com";
      if (schema.format === "uuid") return "3fa85f64-5717-4562-b3fc-2c963f66afa6";
      return "string";
    default:
      return null;
  }
}

/** Merge path-level + operation-level parameters and resolve $refs. */
export function getParameters(spec, endpoint) {
  const all = [...endpoint.pathLevelParams, ...(endpoint.op.parameters || [])].map((p) =>
    resolveRef(spec, p)
  );
  const map = new Map();
  all.forEach((p) => p && map.set(`${p.in}:${p.name}`, p));
  return [...map.values()].filter((p) => p.in !== "body" && p.in !== "formData");
}

function formFields(spec, schema) {
  schema = resolveRef(spec, schema);
  return Object.entries(schema?.properties || {}).map(([name, raw]) => {
    const s = resolveRef(spec, raw) || {};
    const item = s.type === "array" ? resolveRef(spec, s.items) || {} : s;
    return {
      name,
      isFile: item.format === "binary" || item.type === "file",
      isArray: s.type === "array",
      required: (schema.required || []).includes(name),
      description: s.description,
    };
  });
}

/** Find the request body (OpenAPI 3 requestBody, Swagger 2 in:body / in:formData). */
export function getRequestBody(spec, endpoint) {
  const rb = resolveRef(spec, endpoint.op.requestBody);
  if (rb?.content) {
    const types = Object.keys(rb.content);
    const type =
      types.find((t) => t.includes("json")) ||
      types.find((t) => t.includes("multipart")) ||
      types[0];
    const schema = rb.content[type]?.schema;
    if (type.includes("multipart") || type.includes("x-www-form-urlencoded")) {
      return { kind: "form", contentType: type, required: !!rb.required, fields: formFields(spec, schema) };
    }
    return { kind: "json", contentType: type, required: !!rb.required, sample: sampleFromSchema(spec, schema), schema };
  }

  const all = [...endpoint.pathLevelParams, ...(endpoint.op.parameters || [])].map((p) =>
    resolveRef(spec, p)
  );
  const formParams = all.filter((p) => p?.in === "formData");
  if (formParams.length) {
    const hasFile = formParams.some((p) => p.type === "file");
    return {
      kind: "form",
      contentType: hasFile ? "multipart/form-data" : "application/x-www-form-urlencoded",
      required: false,
      fields: formParams.map((p) => ({
        name: p.name,
        isFile: p.type === "file",
        isArray: p.type === "array",
        required: !!p.required,
        description: p.description,
      })),
    };
  }
  const bodyParam = all.find((p) => p?.in === "body");
  if (bodyParam) {
    return {
      kind: "json",
      contentType: "application/json",
      required: !!bodyParam.required,
      sample: sampleFromSchema(spec, bodyParam.schema),
      schema: bodyParam.schema,
    };
  }
  return null;
}

/** Most common origin among absolute URLs in the file (for Postman / Notepad lists). */
function commonOrigin(spec) {
  const count = {};
  for (const path of Object.keys(spec.paths)) {
    if (!/^https?:\/\//i.test(path)) continue;
    const o = originOf(path);
    if (o) count[o] = (count[o] || 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}

/**
 * ALL distinct servers (domains) found in the file: [{ id, baseUrl, host }].
 * id = origin (also the key used for per-domain tokens).
 */
export function getServers(spec) {
  const meta = spec["x-api-test"] || {};
  const map = new Map(); // origin -> full base url
  const add = (u) => {
    if (!u || !/^https?:\/\//i.test(u)) return;
    const o = originOf(u);
    if (o && !map.has(o)) map.set(o, u.replace(/\/$/, ""));
  };
  (meta.servers || []).forEach(add);
  (spec.servers || []).forEach((s) => add(s.url));
  add(getBaseUrl(spec));
  for (const path of Object.keys(spec.paths || {})) add(originOf(path));
  return [...map.entries()].map(([origin, baseUrl]) => ({
    id: origin,
    baseUrl,
    host: new URL(origin).host,
  }));
}

/** Base URL(s) and token(s) found inside the uploaded file (all may be empty). */
export function getConnection(spec) {
  const meta = spec["x-api-test"] || {};
  const baseUrl = meta.baseUrl || getBaseUrl(spec) || commonOrigin(spec);
  return {
    baseUrl: baseUrl || "",
    token: meta.token || "",
    tokens: meta.tokens || {}, // { "https://api.one.com": "token", ... }
    servers: getServers(spec), // [{ id, baseUrl, host }, ...]
  };
}

/** Base URL that belongs to ONE endpoint (its own domain, else the default). */
export function baseUrlForEndpoint(endpoint, defaultBaseUrl = "") {
  return /^https?:\/\//i.test(endpoint.path) ? originOf(endpoint.path) : defaultBaseUrl;
}