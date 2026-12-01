import type { z } from "zod";
import { AppError, ValidationError } from "./errors";
import { assertSafeJsonStructure } from "./sanitize";

const DEFAULT_MAX_JSON_BYTES = 1024 * 1024; // 1 MB

export interface ParseJsonOptions {
  maxBytes?: number;
}

export async function parseJsonBody<TSchema extends z.ZodTypeAny>(
  req: Request,
  schema: TSchema,
  options: ParseJsonOptions = {}
): Promise<z.infer<TSchema>> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_JSON_BYTES;

  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredSize = Number(contentLengthHeader);
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
      throw new AppError(
        413,
        "PAYLOAD_TOO_LARGE",
        `Request body exceeds maximum allowed size of ${maxBytes} bytes.`
      );
    }
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    throw new AppError(400, "INVALID_REQUEST_BODY", "Unable to read request body.");
  }

  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    throw new AppError(
      413,
      "PAYLOAD_TOO_LARGE",
      `Request body exceeds maximum allowed size of ${maxBytes} bytes.`
    );
  }

  if (rawText.trim().length === 0) {
    throw new AppError(400, "EMPTY_BODY", "Request body must not be empty.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new AppError(400, "MALFORMED_JSON", "Request body contains malformed JSON.");
  }

  assertSafeJsonStructure(parsedJson);

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    throw ValidationError.fromZodError(result.error);
  }

  return result.data;
}

export function parseSearchParams<TSchema extends z.ZodTypeAny>(
  source: URL | URLSearchParams | string,
  schema: TSchema
): z.infer<TSchema> {
  let params: URLSearchParams;
  if (source instanceof URL) {
    params = source.searchParams;
  } else if (source instanceof URLSearchParams) {
    params = source;
  } else {
    params = new URL(source, "http://localhost").searchParams;
  }

  const raw: Record<string, string> = {};
  params.forEach((value, key) => {
    raw[key] = value;
  });

  const result = schema.safeParse(raw);
  if (!result.success) {
    throw ValidationError.fromZodError(result.error, "Query parameter validation failed");
  }

  return result.data;
}
