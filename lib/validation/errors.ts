import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import type { ApiErrorDetail, ApiErrorResponse } from "@/types";
import { safeLogger } from "@/lib/utils";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: ApiErrorDetail[]
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  toResponseBody(): ApiErrorResponse {
    return {
      success: false,
      error: {
        code: this.code,
        message: this.message,
        ...(this.details && this.details.length > 0
          ? { details: this.details }
          : {}),
        timestamp: new Date().toISOString(),
      },
    };
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: ApiErrorDetail[]) {
    super(400, "VALIDATION_ERROR", message, details);
    this.name = "ValidationError";
  }

  static fromZodError(err: ZodError, message = "Request validation failed"): ValidationError {
    const details: ApiErrorDetail[] = err.issues.map((issue) => ({
      field: issue.path.length > 0 ? issue.path.join(".") : undefined,
      message: issue.message,
      code: issue.code,
    }));
    return new ValidationError(message, details);
  }
}

export function isAppErrorLike(
  error: unknown
): error is {
  statusCode: number;
  toResponseBody: () => ApiErrorResponse;
} {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof (error as { statusCode: unknown }).statusCode === "number" &&
    "toResponseBody" in error &&
    typeof (error as { toResponseBody: unknown }).toResponseBody === "function"
  );
}

export function errorToHttpResponse(error: unknown): NextResponse<ApiErrorResponse> {
  if (error instanceof AppError || isAppErrorLike(error)) {
    return NextResponse.json(error.toResponseBody(), {
      status: error.statusCode,
      headers: { "Cache-Control": "no-store" },
    });
  }

  safeLogger.error("Unhandled backend error", {
    errorName: error instanceof Error ? error.name : typeof error,
    errorMessage: error instanceof Error ? error.message : "Unknown error",
  });

  const body: ApiErrorResponse = {
    success: false,
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected internal error occurred.",
      timestamp: new Date().toISOString(),
    },
  };

  return NextResponse.json(body, {
    status: 500,
    headers: { "Cache-Control": "no-store" },
  });
}
