import { AppError } from "@/lib/validation";

export type AuthErrorCode =
  | "MISSING_AUTH_HEADER"
  | "INVALID_AUTH_SCHEME"
  | "EMPTY_TOKEN"
  | "TOKEN_EXPIRED"
  | "INVALID_TOKEN_SIGNATURE"
  | "INVALID_TOKEN_CLAIMS"
  | "TOKEN_VERIFICATION_FAILED"
  | "EMAIL_NOT_VERIFIED"
  | "USER_PROFILE_NOT_FOUND"
  | "USER_PROFILE_PENDING"
  | "USER_PROFILE_SUSPENDED"
  | "USER_PROFILE_INACTIVE"
  | "INSUFFICIENT_ROLE"
  | "FORBIDDEN";

export class AuthError extends AppError {
  public readonly authCode: AuthErrorCode;

  constructor(authCode: AuthErrorCode, message: string, statusCode = 401) {
    super(statusCode, authCode, message);
    this.name = "AuthError";
    this.authCode = authCode;
  }
}
