import { generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  AuthError,
  authenticateRequest,
  extractBearerToken,
  requireAuth,
  verifyFirebaseIdToken,
} from "@/lib/auth";

const PROJECT_ID = "composite-bonito-k53bd";
const ISSUER = `https://securetoken.google.com/${PROJECT_ID}`;

async function createSignedToken(options: {
  privateKey: CryptoKey;
  kid?: string;
  aud?: string;
  iss?: string;
  sub?: string;
  expSecondsOffset?: number;
  authTimeOffset?: number;
  email?: string;
  emailVerified?: boolean;
}) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (options.expSecondsOffset ?? 3600);
  const authTime = now + (options.authTimeOffset ?? -60);

  return new SignJWT({
    email: options.email ?? "officer@mp.gov.in",
    email_verified: options.emailVerified ?? true,
    auth_time: authTime,
    firebase: {
      sign_in_provider: "google.com",
    },
  })
    .setProtectedHeader({
      alg: "RS256",
      kid: options.kid ?? "test-kid-1",
    })
    .setIssuedAt(now - 10)
    .setExpirationTime(exp)
    .setAudience(options.aud ?? PROJECT_ID)
    .setIssuer(options.iss ?? ISSUER)
    .setSubject(options.sub ?? "uid_mp_officer_01")
    .sign(options.privateKey);
}

describe("Authentication foundation", () => {
  it("extracts Bearer token cleanly and supports case-insensitive scheme", () => {
    const req1 = new Request("http://localhost/api/test", {
      headers: { Authorization: "Bearer abc.def.ghi" },
    });
    expect(extractBearerToken(req1)).toBe("abc.def.ghi");

    const req2 = new Request("http://localhost/api/test", {
      headers: { authorization: "bearer xyz.123.456" },
    });
    expect(extractBearerToken(req2)).toBe("xyz.123.456");
  });

  it("rejects missing, malformed, or empty Authorization headers", () => {
    expect(() =>
      extractBearerToken(new Request("http://localhost/api/test"))
    ).toThrowError(AuthError);

    try {
      extractBearerToken("Basic dXNlcjpwYXNz");
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).authCode).toBe("INVALID_AUTH_SCHEME");
      expect((err as AuthError).statusCode).toBe(401);
    }

    try {
      extractBearerToken("Bearer   ");
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).authCode).toBe("EMPTY_TOKEN");
    }

    try {
      extractBearerToken("Bearer token1 extra");
    } catch (err) {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).authCode).toBe("EMPTY_TOKEN");
    }
  });

  it("verifies a valid Firebase ID token for project composite-bonito-k53bd", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const token = await createSignedToken({ privateKey });

    const user = await verifyFirebaseIdToken(token, {
      projectId: PROJECT_ID,
      keyResolver: async () => publicKey,
    });

    expect(user.uid).toBe("uid_mp_officer_01");
    expect(user.email).toBe("officer@mp.gov.in");
    expect(user.emailVerified).toBe(true);
    expect(user.signInProvider).toBe("google.com");
  });

  it("rejects expired tokens", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const expiredToken = await createSignedToken({
      privateKey,
      expSecondsOffset: -120,
    });

    await expect(
      verifyFirebaseIdToken(expiredToken, {
        projectId: PROJECT_ID,
        keyResolver: async () => publicKey,
      })
    ).rejects.toMatchObject({
      authCode: "TOKEN_EXPIRED",
      statusCode: 401,
    });
  });

  it("rejects tokens with wrong audience or issuer", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");

    const wrongAudToken = await createSignedToken({
      privateKey,
      aud: "other-project-id",
    });
    await expect(
      verifyFirebaseIdToken(wrongAudToken, {
        projectId: PROJECT_ID,
        keyResolver: async () => publicKey,
      })
    ).rejects.toMatchObject({
      authCode: "INVALID_TOKEN_CLAIMS",
      statusCode: 401,
    });

    const wrongIssToken = await createSignedToken({
      privateKey,
      iss: "https://securetoken.google.com/other-project-id",
    });
    await expect(
      verifyFirebaseIdToken(wrongIssToken, {
        projectId: PROJECT_ID,
        keyResolver: async () => publicKey,
      })
    ).rejects.toMatchObject({
      authCode: "INVALID_TOKEN_CLAIMS",
      statusCode: 401,
    });
  });

  it("rejects tokens signed by an untrusted key or with empty subject", async () => {
    const kp1 = await generateKeyPair("RS256");
    const kp2 = await generateKeyPair("RS256");

    const badSigToken = await createSignedToken({ privateKey: kp1.privateKey });
    await expect(
      verifyFirebaseIdToken(badSigToken, {
        projectId: PROJECT_ID,
        keyResolver: async () => kp2.publicKey,
      })
    ).rejects.toMatchObject({
      authCode: "INVALID_TOKEN_SIGNATURE",
      statusCode: 401,
    });

    const emptySubToken = await createSignedToken({
      privateKey: kp1.privateKey,
      sub: "",
    });
    await expect(
      verifyFirebaseIdToken(emptySubToken, {
        projectId: PROJECT_ID,
        keyResolver: async () => kp1.publicKey,
      })
    ).rejects.toMatchObject({
      authCode: "INVALID_TOKEN_CLAIMS",
      statusCode: 401,
    });
  });

  it("authenticates a Request and returns standardized 401 NextResponse via requireAuth", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const token = await createSignedToken({ privateKey });

    const validReq = new Request("http://localhost/api/protected", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const authCtx = await authenticateRequest(validReq, {
      projectId: PROJECT_ID,
      keyResolver: async () => publicKey,
    });
    expect(authCtx.user.uid).toBe("uid_mp_officer_01");
    expect(authCtx.idToken).toBe(token);

    const missingReq = new Request("http://localhost/api/protected");
    const result = await requireAuth(missingReq);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      const body = await result.response.json();
      expect(body.success).toBe(false);
      expect(body.error.code).toBe("MISSING_AUTH_HEADER");
    }
  });
});
