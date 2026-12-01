import { AppError } from "./errors";

const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// Strip ASCII control characters except tab (\x09), LF (\x0A), and CR (\x0D).
// Preserves Devanagari (Hindi), Latin, Hinglish, and Unicode punctuation cleanly.
export function stripControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

export function normalizeWhitespace(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function sanitizePlainText(input: string): string {
  return normalizeWhitespace(stripControlChars(input));
}

export function assertSafeJsonStructure(
  value: unknown,
  depth = 0,
  maxDepth = 12
): void {
  if (depth > maxDepth) {
    throw new AppError(
      400,
      "PAYLOAD_TOO_DEEP",
      "JSON payload exceeds maximum nesting depth."
    );
  }
  if (value === null || typeof value !== "object") {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafeJsonStructure(item, depth + 1, maxDepth);
    }
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || key.startsWith("$")) {
      throw new AppError(
        400,
        "UNSAFE_PAYLOAD_KEY",
        `Disallowed property key in request payload.`
      );
    }
    assertSafeJsonStructure(
      (value as Record<string, unknown>)[key],
      depth + 1,
      maxDepth
    );
  }
}
