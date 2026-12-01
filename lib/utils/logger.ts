const SENSITIVE_KEY_PATTERN =
  /token|authorization|apikey|api_key|secret|password|credential|description|complaint|feedback|remarks/i;

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[MAX_DEPTH]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.startsWith("Bearer ") || value.split(".").length === 3 && value.length > 60) {
      return "[REDACTED_TOKEN]";
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export const safeLogger = {
  info(message: string, meta?: Record<string, unknown>) {
    const payload = meta ? redactValue(meta) : undefined;
    if (payload) {
      console.info(`[GRIP] ${message}`, JSON.stringify(payload));
    } else {
      console.info(`[GRIP] ${message}`);
    }
  },
  warn(message: string, meta?: Record<string, unknown>) {
    const payload = meta ? redactValue(meta) : undefined;
    if (payload) {
      console.warn(`[GRIP] ${message}`, JSON.stringify(payload));
    } else {
      console.warn(`[GRIP] ${message}`);
    }
  },
  error(message: string, meta?: Record<string, unknown>) {
    const payload = meta ? redactValue(meta) : undefined;
    if (payload) {
      console.error(`[GRIP] ${message}`, JSON.stringify(payload));
    } else {
      console.error(`[GRIP] ${message}`);
    }
  },
};
