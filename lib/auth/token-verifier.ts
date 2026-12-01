import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { getFirebaseProjectId } from "@/lib/firebase";
import { errorToHttpResponse } from "@/lib/validation";
import type {
  AuthContext,
  AuthenticatedUser,
  KeyResolverFn,
  TokenVerificationOptions,
} from "@/types";
import { AuthError } from "./errors";

const FIREBASE_SECURE_TOKEN_JWKS_URL = new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
);

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getDefaultKeyResolver(): KeyResolverFn {
  if (!cachedJwks) {
    cachedJwks = createRemoteJWKSet(FIREBASE_SECURE_TOKEN_JWKS_URL, {
      cacheMaxAge: 60 * 60 * 1000,
      cooldownDuration: 30 * 1000,
    });
  }
  return cachedJwks as unknown as KeyResolverFn;
}

export function extractBearerToken(
  source: Request | Headers | string | null | undefined
): string {
  let headerValue: string | null = null;

  if (typeof source === "string") {
    headerValue = source;
  } else if (source && typeof (source as Request).headers !== "undefined") {
    headerValue = (source as Request).headers.get("authorization");
  } else if (source && typeof (source as Headers).get === "function") {
    headerValue = (source as Headers).get("authorization");
  }

  if (!headerValue || headerValue.trim().length === 0) {
    throw new AuthError(
      "MISSING_AUTH_HEADER",
      "Missing Authorization header."
    );
  }

  const parts = headerValue.trim().split(/\s+/);
  if (parts[0].toLowerCase() !== "bearer") {
    throw new AuthError(
      "INVALID_AUTH_SCHEME",
      "Authorization header must use Bearer scheme."
    );
  }

  if (parts.length !== 2 || !parts[1] || parts[1].length === 0) {
    throw new AuthError(
      "EMPTY_TOKEN",
      "Bearer token must be non-empty and contain no whitespace."
    );
  }

  return parts[1];
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options: TokenVerificationOptions = {}
): Promise<AuthenticatedUser> {
  if (!idToken || typeof idToken !== "string" || idToken.trim().length === 0) {
    throw new AuthError("EMPTY_TOKEN", "Firebase ID token is required.");
  }

  const projectId = options.projectId ?? getFirebaseProjectId();
  const clockTolerance = options.clockToleranceSeconds ?? 5;
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const keyResolver = options.keyResolver ?? getDefaultKeyResolver();

  try {
    const { payload, protectedHeader } = await jwtVerify(
      idToken,
      keyResolver as Parameters<typeof jwtVerify>[1],
      {
        algorithms: ["RS256"],
        audience: projectId,
        issuer: expectedIssuer,
        clockTolerance,
      }
    );

    if (!protectedHeader.kid || typeof protectedHeader.kid !== "string") {
      throw new AuthError(
        "INVALID_TOKEN_CLAIMS",
        "Firebase ID token is missing key identifier (kid)."
      );
    }

    if (
      typeof payload.sub !== "string" ||
      payload.sub.trim().length === 0 ||
      payload.sub.length > 128
    ) {
      throw new AuthError(
        "INVALID_TOKEN_CLAIMS",
        "Firebase ID token has an invalid subject (sub) claim."
      );
    }

    if (typeof payload.iat !== "number" || typeof payload.exp !== "number") {
      throw new AuthError(
        "INVALID_TOKEN_CLAIMS",
        "Firebase ID token is missing required timestamp claims."
      );
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (
      payload.auth_time !== undefined &&
      (typeof payload.auth_time !== "number" ||
        payload.auth_time > nowSeconds + clockTolerance)
    ) {
      throw new AuthError(
        "INVALID_TOKEN_CLAIMS",
        "Firebase ID token has an invalid auth_time claim."
      );
    }

    const firebaseClaim =
      typeof payload.firebase === "object" && payload.firebase !== null
        ? (payload.firebase as Record<string, unknown>)
        : null;

    return {
      uid: payload.sub,
      email: typeof payload.email === "string" ? payload.email : null,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === "string" ? payload.name : null,
      picture: typeof payload.picture === "string" ? payload.picture : null,
      authTime: typeof payload.auth_time === "number" ? payload.auth_time : null,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
      signInProvider:
        firebaseClaim && typeof firebaseClaim.sign_in_provider === "string"
          ? firebaseClaim.sign_in_provider
          : null,
    };
  } catch (error) {
    if (error instanceof AuthError) {
      throw error;
    }
    if (error instanceof joseErrors.JWTExpired) {
      throw new AuthError("TOKEN_EXPIRED", "Firebase ID token has expired.");
    }
    if (error instanceof joseErrors.JWSSignatureVerificationFailed) {
      throw new AuthError(
        "INVALID_TOKEN_SIGNATURE",
        "Firebase ID token signature verification failed."
      );
    }
    if (error instanceof joseErrors.JWTClaimValidationFailed) {
      throw new AuthError(
        "INVALID_TOKEN_CLAIMS",
        "Firebase ID token claims failed validation."
      );
    }
    throw new AuthError(
      "TOKEN_VERIFICATION_FAILED",
      "Unable to verify Firebase ID token."
    );
  }
}

export async function authenticateRequest(
  req: Request,
  options: TokenVerificationOptions = {}
): Promise<AuthContext> {
  const idToken = extractBearerToken(req);
  const user = await verifyFirebaseIdToken(idToken, options);
  return { user, idToken };
}

export type RequireAuthResult =
  | { ok: true; auth: AuthContext }
  | { ok: false; response: NextResponse };

export async function requireAuth(
  req: Request,
  options: TokenVerificationOptions = {}
): Promise<RequireAuthResult> {
  try {
    const auth = await authenticateRequest(req, options);
    return { ok: true, auth };
  } catch (error) {
    return { ok: false, response: errorToHttpResponse(error) };
  }
}
