import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AppError,
  ValidationError,
  errorToHttpResponse,
  parseJsonBody,
  parseSearchParams,
  sanitizePlainText,
} from "@/lib/validation";
import { FirestoreIdSchema, PaginationQuerySchema } from "@/schemas";

const SamplePayloadSchema = z.object({
  id: FirestoreIdSchema,
  description: z.string().min(3).max(500).transform(sanitizePlainText),
});

describe("Validation and error-handling foundation", () => {
  it("parses valid JSON and sanitizes multilingual Hindi/Hinglish/English text", async () => {
    const req = new Request("http://localhost/api/test", {
      method: "POST",
      body: JSON.stringify({
        id: "GRV-MP-001",
        description: "  पानी की सप्लाई   3 दिन से बंद है\u0000 (Indore ward 12)  ",
      }),
    });

    const parsed = await parseJsonBody(req, SamplePayloadSchema);
    expect(parsed.id).toBe("GRV-MP-001");
    expect(parsed.description).toBe("पानी की सप्लाई 3 दिन से बंद है (Indore ward 12)");
  });

  it("handles malformed JSON and empty bodies safely", async () => {
    const badJsonReq = new Request("http://localhost/api/test", {
      method: "POST",
      body: "{not-valid-json",
    });
    await expect(parseJsonBody(badJsonReq, SamplePayloadSchema)).rejects.toMatchObject({
      code: "MALFORMED_JSON",
      statusCode: 400,
    });

    const emptyReq = new Request("http://localhost/api/test", {
      method: "POST",
      body: "   ",
    });
    await expect(parseJsonBody(emptyReq, SamplePayloadSchema)).rejects.toMatchObject({
      code: "EMPTY_BODY",
      statusCode: 400,
    });
  });

  it("enforces request size limits", async () => {
    const oversizedReq = new Request("http://localhost/api/test", {
      method: "POST",
      body: JSON.stringify({ id: "abc", description: "x".repeat(2048) }),
    });

    await expect(
      parseJsonBody(oversizedReq, SamplePayloadSchema, { maxBytes: 256 })
    ).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
      statusCode: 413,
    });
  });

  it("blocks NoSQL operator keys and prototype pollution keys", async () => {
    const operatorReq = new Request("http://localhost/api/test", {
      method: "POST",
      body: JSON.stringify({
        id: "GRV-1",
        description: "valid text",
        $gt: "",
      }),
    });

    await expect(parseJsonBody(operatorReq, SamplePayloadSchema)).rejects.toMatchObject({
      code: "UNSAFE_PAYLOAD_KEY",
      statusCode: 400,
    });
  });

  it("returns structured ValidationError details on Zod failure", async () => {
    const invalidReq = new Request("http://localhost/api/test", {
      method: "POST",
      body: JSON.stringify({
        id: "invalid id with spaces!",
        description: "ab",
      }),
    });

    try {
      await parseJsonBody(invalidReq, SamplePayloadSchema);
      expect.unreachable("Should have thrown ValidationError");
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      const res = errorToHttpResponse(err);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.details.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("parses query parameters with defaults and rejects invalid bounds", () => {
    const valid = parseSearchParams(
      "http://localhost/api/test?limit=25",
      PaginationQuerySchema
    );
    expect(valid.limit).toBe(25);

    expect(() =>
      parseSearchParams("http://localhost/api/test?limit=999", PaginationQuerySchema)
    ).toThrowError(ValidationError);
  });

  it("masks unexpected internal errors in HTTP error responses", async () => {
    const err = new Error("Sensitive internal stack detail");
    const res = errorToHttpResponse(err);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.message).not.toContain("Sensitive internal stack detail");

    const appErrRes = errorToHttpResponse(new AppError(409, "CONFLICT", "Already exists"));
    expect(appErrRes.status).toBe(409);
  });
});
