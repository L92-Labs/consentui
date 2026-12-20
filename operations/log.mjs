// Structured JSON logs with redaction; optional OTLP/HTTP JSON export.
const SECRET_KEY = /pass|secret|token|auth|cookie|session|key|dsn|database_url|spec|report|headers/i;

export function redactString(s) {
  return String(s)
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1[REDACTED]@")
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, "$1?[REDACTED]")
    .replace(/\b(bearer|basic)\s+[a-z0-9._~+/=-]+/gi, "$1 [REDACTED]")
    .slice(0, 500);
}

export function redact(value, depth = 0) {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return redactString(value);
  if (depth > 4) return "[TRUNCATED]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value))
      out[k] = SECRET_KEY.test(k) ? "[REDACTED]" : redact(v, depth + 1);
    return out;
  }
  return String(typeof value);
}

const SEVERITY = { debug: 5, info: 9, warn: 13, error: 17 };

export function createLogger({
  service = "consentui-qa-worker",
  write = (line) => process.stdout.write(line + "\n"),
  endpoint = process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT ||
    (process.env.OTEL_EXPORTER_OTLP_ENDPOINT
      ? process.env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/$/, "") + "/v1/logs"
      : ""),
  headers = parseHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS),
  fetchImpl = globalThis.fetch,
} = {}) {
  const pending = [];
  const log = (level, msg, fields = {}) => {
    const rec = { time: new Date().toISOString(), level, service, msg: redactString(msg), ...redact(fields) };
    write(JSON.stringify(rec));
    if (endpoint) pending.push(rec);
    if (pending.length >= 50) void flush();
  };
  async function flush() {
    if (!endpoint || !pending.length) return;
    const batch = pending.splice(0);
    const body = {
      resourceLogs: [{
        resource: { attributes: [{ key: "service.name", value: { stringValue: service } }] },
        scopeLogs: [{
          scope: { name: "consentui.operations" },
          logRecords: batch.map(({ time, level, msg, service: _s, ...attrs }) => ({
            timeUnixNano: String(Date.parse(time) * 1e6),
            severityNumber: SEVERITY[level] ?? 9,
            severityText: level.toUpperCase(),
            body: { stringValue: msg },
            attributes: Object.entries(attrs).map(([key, v]) => ({ key, value: { stringValue: typeof v === "string" ? v : JSON.stringify(v) } })),
          })),
        }],
      }],
    };
    try {
      await fetchImpl(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      write(JSON.stringify({ time: new Date().toISOString(), level: "warn", service, msg: "otlp export failed", dropped: batch.length }));
    }
  }
  return {
    debug: (m, f) => log("debug", m, f),
    info: (m, f) => log("info", m, f),
    warn: (m, f) => log("warn", m, f),
    error: (m, f) => log("error", m, f),
    flush,
  };
}

function parseHeaders(s) {
  const out = {};
  for (const part of (s || "").split(",")) {
    const i = part.indexOf("=");
    if (i > 0) out[decodeURIComponent(part.slice(0, i).trim())] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
