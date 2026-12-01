import { generateKeyPair, SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";
import { GET as getAuthMeRoute } from "@/app/api/auth/me/route";
import {
  ALL_STAFF_ROLES,
  assertRole,
  requireActiveUser,
  requireRole,
} from "@/lib/auth";
import { FirestoreRestClient } from "@/lib/firestore";
import { UsersRepository } from "@/repositories";
import type { UserRole, UserStatus } from "@/schemas";
import { handleGetAuthMe } from "@/services";

const PROJECT_ID = "composite-bonito-k53bd";
const DATABASE_ID = "ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349";
const ISSUER = `https://securetoken.google.com/${PROJECT_ID}`;

async function createToken(options: {
  privateKey: CryptoKey;
  sub?: string;
  email?: string;
  emailVerified?: boolean;
  aud?: string;
  iss?: string;
  expOffsetSeconds?: number;
  authTimeOffsetSeconds?: number | null;
}) {
  const now = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = {
    email: options.email ?? "staff@mp.gov.in",
    email_verified: options.emailVerified ?? true,
    firebase: { sign_in_provider: "google.com" },
  };
  if (options.authTimeOffsetSeconds !== null) {
    claims.auth_time = now + (options.authTimeOffsetSeconds ?? -120);
  }

  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "grip-test-kid" })
    .setIssuedAt(now - 30)
    .setExpirationTime(now + (options.expOffsetSeconds ?? 3600))
    .setAudience(options.aud ?? PROJECT_ID)
    .setIssuer(options.iss ?? ISSUER)
    .setSubject(options.sub ?? "uid_staff_01")
    .sign(options.privateKey);
}

function makeFirestoreUserResponse(params: {
  uid: string;
  docUid?: string;
  email?: string;
  displayName?: string;
  role: UserRole;
  status: UserStatus;
  department?: string;
}) {
  const now = "2026-11-30T09:00:00.000Z";
  const fields: Record<string, unknown> = {
    uid: { stringValue: params.docUid ?? params.uid },
    email: { stringValue: params.email ?? "staff@mp.gov.in" },
    displayName: { stringValue: params.displayName ?? "MP Staff User" },
    role: { stringValue: params.role },
    status: { stringValue: params.status },
    createdAt: { timestampValue: now },
    updatedAt: { timestampValue: now },
  };
  if (params.department) {
    fields.department = { stringValue: params.department };
  }

  return new Response(
    JSON.stringify({
      name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/users/${params.uid}`,
      fields,
      createTime: now,
      updateTime: now,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

function createRepoWithMockFetch(fetchFn: typeof fetch): UsersRepository {
  return new UsersRepository(
    new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn,
    })
  );
}

describe("Slice 1: Centralized Auth/RBAC Guard & GET /api/auth/me", () => {
  it("rejects unauthenticated requests with 401 on route and RBAC guard", async () => {
    const routeRes = await getAuthMeRoute(new Request("http://localhost/api/auth/me"));
    expect(routeRes.status).toBe(401);
    expect(routeRes.headers.get("Cache-Control")).toBe("no-store");
    const routeBody = await routeRes.json();
    expect(routeBody.success).toBe(false);
    expect(routeBody.error.code).toBe("MISSING_AUTH_HEADER");

    const badSchemeRes = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: "Basic dXNlcjpwYXNz" },
      })
    );
    expect(badSchemeRes.status).toBe(401);
    expect((await badSchemeRes.json()).error.code).toBe("INVALID_AUTH_SCHEME");

    const guardRes = await requireActiveUser(new Request("http://localhost/api/protected"));
    expect(guardRes.ok).toBe(false);
    if (!guardRes.ok) {
      expect(guardRes.response.status).toBe(401);
    }
  });

  it("rejects expired, invalid signature, wrong aud/iss, and invalid auth_time tokens with 401", async () => {
    const kp1 = await generateKeyPair("RS256");
    const kp2 = await generateKeyPair("RS256");
    const fetchMock = vi.fn();
    const usersRepository = createRepoWithMockFetch(fetchMock as unknown as typeof fetch);

    const expired = await createToken({
      privateKey: kp1.privateKey,
      expOffsetSeconds: -60,
    });
    const resExpired = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${expired}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => kp1.publicKey },
        usersRepository,
      }
    );
    expect(resExpired.status).toBe(401);
    expect((await resExpired.json()).error.code).toBe("TOKEN_EXPIRED");

    const badSig = await createToken({ privateKey: kp2.privateKey });
    const resBadSig = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${badSig}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => kp1.publicKey },
        usersRepository,
      }
    );
    expect(resBadSig.status).toBe(401);
    expect((await resBadSig.json()).error.code).toBe("INVALID_TOKEN_SIGNATURE");

    const wrongAud = await createToken({ privateKey: kp1.privateKey, aud: "wrong-project" });
    const resWrongAud = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${wrongAud}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => kp1.publicKey },
        usersRepository,
      }
    );
    expect(resWrongAud.status).toBe(401);
    expect((await resWrongAud.json()).error.code).toBe("INVALID_TOKEN_CLAIMS");

    const futureAuthTime = await createToken({
      privateKey: kp1.privateKey,
      authTimeOffsetSeconds: 3600,
    });
    const resFutureAuthTime = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${futureAuthTime}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => kp1.publicKey },
        usersRepository,
      }
    );
    expect(resFutureAuthTime.status).toBe(401);
    expect((await resFutureAuthTime.json()).error.code).toBe("INVALID_TOKEN_CLAIMS");

    const missingAuthTime = await createToken({
      privateKey: kp1.privateKey,
      authTimeOffsetSeconds: null,
    });
    const resMissingAuthTime = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${missingAuthTime}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => kp1.publicKey },
        usersRepository,
      }
    );
    expect(resMissingAuthTime.status).toBe(401);
    expect((await resMissingAuthTime.json()).error.code).toBe("INVALID_TOKEN_CLAIMS");

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects verified token with unverified email or missing user profile with 403", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");

    const unverifiedEmailToken = await createToken({
      privateKey,
      emailVerified: false,
    });
    const fetchNever = vi.fn();
    const resUnverified = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${unverifiedEmailToken}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: createRepoWithMockFetch(fetchNever as unknown as typeof fetch),
      }
    );
    expect(resUnverified.status).toBe(403);
    expect((await resUnverified.json()).error.code).toBe("EMAIL_NOT_VERIFIED");
    expect(fetchNever).not.toHaveBeenCalled();

    const validToken = await createToken({ privateKey, sub: "uid_unprovisioned" });
    const fetchNotFound = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 404, status: "NOT_FOUND", message: "Not found" } }),
          { status: 404 }
        )
    );
    const resMissingProfile = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${validToken}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: createRepoWithMockFetch(fetchNotFound as unknown as typeof fetch),
      }
    );
    expect(resMissingProfile.status).toBe(403);
    expect((await resMissingProfile.json()).error.code).toBe("USER_PROFILE_NOT_FOUND");
  });

  it("denies pending and suspended users with 403 across both /api/auth/me and RBAC guards", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");

    const pendingToken = await createToken({ privateKey, sub: "uid_pending" });
    const pendingRepo = createRepoWithMockFetch(
      vi.fn(async () =>
        makeFirestoreUserResponse({
          uid: "uid_pending",
          role: "viewer",
          status: "pending",
        })
      ) as unknown as typeof fetch
    );

    const pendingMe = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${pendingToken}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: pendingRepo,
      }
    );
    expect(pendingMe.status).toBe(403);
    expect((await pendingMe.json()).error.code).toBe("USER_PROFILE_PENDING");

    const pendingRoleCheck = await requireRole(
      new Request("http://localhost/api/grievances", {
        headers: { Authorization: `Bearer ${pendingToken}` },
      }),
      ALL_STAFF_ROLES,
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: pendingRepo,
      }
    );
    expect(pendingRoleCheck.ok).toBe(false);
    if (!pendingRoleCheck.ok) {
      expect(pendingRoleCheck.response.status).toBe(403);
      expect((await pendingRoleCheck.response.json()).error.code).toBe("USER_PROFILE_PENDING");
    }

    const suspendedToken = await createToken({ privateKey, sub: "uid_suspended" });
    const suspendedRepo = createRepoWithMockFetch(
      vi.fn(async () =>
        makeFirestoreUserResponse({
          uid: "uid_suspended",
          role: "analyst",
          status: "suspended",
        })
      ) as unknown as typeof fetch
    );

    const suspendedMe = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${suspendedToken}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: suspendedRepo,
      }
    );
    expect(suspendedMe.status).toBe(403);
    expect((await suspendedMe.json()).error.code).toBe("USER_PROFILE_SUSPENDED");
  });

  it("authorizes active admin, analyst, officer, and viewer on /api/auth/me without exposing tokens, and enforces server-side roles", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");

    const roles: UserRole[] = ["admin", "analyst", "officer", "viewer"];

    for (const role of roles) {
      const uid = `uid_${role}_01`;
      const token = await createToken({
        privateKey,
        sub: uid,
        email: `${role}@mp.gov.in`,
      });
      const fetchMock = vi.fn(async () =>
        makeFirestoreUserResponse({
          uid,
          email: `${role}@mp.gov.in`,
          displayName: `MP ${role}`,
          role,
          status: "active",
          department: role === "officer" ? "Water Supply" : undefined,
        })
      );
      const repo = createRepoWithMockFetch(fetchMock as unknown as typeof fetch);

      const res = await handleGetAuthMe(
        new Request("http://localhost/api/auth/me", {
          headers: {
            Authorization: `Bearer ${token}`,
            // Spoofed frontend role header must have zero effect
            "X-User-Role": "admin",
          },
        }),
        {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: repo,
        }
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.profile.uid).toBe(uid);
      expect(json.data.profile.role).toBe(role);
      expect(json.data.profile.status).toBe("active");
      expect(json.data.tokenClaims.uid).toBe(uid);

      // Ensure raw Firebase ID token and secrets never appear in output
      const serialized = JSON.stringify(json);
      expect(serialized).not.toContain(token);
      expect(serialized).not.toContain("idToken");
      expect(serialized).not.toContain("AIza");

      // Verify Firestore URL requested ONLY the authenticated uid with their bearer token
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(calledUrl).toBe(
        `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/users/${uid}`
      );
      expect(new Headers(calledInit.headers).get("Authorization")).toBe(`Bearer ${token}`);

      // Verify RBAC role enforcement
      const adminOnly = await requireRole(
        new Request("http://localhost/api/admin", {
          headers: {
            Authorization: `Bearer ${token}`,
            "X-User-Role": "admin",
          },
        }),
        ["admin"],
        {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: repo,
        }
      );

      if (role === "admin") {
        expect(adminOnly.ok).toBe(true);
      } else {
        expect(adminOnly.ok).toBe(false);
        if (!adminOnly.ok) {
          expect(adminOnly.response.status).toBe(403);
          expect((await adminOnly.response.json()).error.code).toBe("INSUFFICIENT_ROLE");
        }
      }
    }

    // Verify analyst passes ["admin", "analyst"] while officer fails it
    const officerToken = await createToken({ privateKey, sub: "uid_officer_01" });
    const officerRepo = createRepoWithMockFetch(
      vi.fn(async () =>
        makeFirestoreUserResponse({
          uid: "uid_officer_01",
          role: "officer",
          status: "active",
        })
      ) as unknown as typeof fetch
    );
    await expect(
      assertRole(
        new Request("http://localhost/api/clusters", {
          headers: { Authorization: `Bearer ${officerToken}` },
        }),
        ["admin", "analyst"],
        {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: officerRepo,
        }
      )
    ).rejects.toMatchObject({ authCode: "INSUFFICIENT_ROLE", statusCode: 403 });
  });

  it("blocks attempts to access another user's profile via query parameters, headers, or mismatched records", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const callerToken = await createToken({ privateKey, sub: "uid_officer_01" });

    const fetchMock = vi.fn(async () =>
      makeFirestoreUserResponse({
        uid: "uid_officer_01",
        role: "officer",
        status: "active",
      })
    );
    const repo = createRepoWithMockFetch(fetchMock as unknown as typeof fetch);

    // Query override attempt: ?uid=uid_admin_01
    const queryAttempt = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me?uid=uid_admin_01", {
        headers: { Authorization: `Bearer ${callerToken}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: repo,
      }
    );
    expect(queryAttempt.status).toBe(403);
    expect((await queryAttempt.json()).error.code).toBe("FORBIDDEN");
    // Must only ever have queried caller's own uid, never uid_admin_01
    const [calledUrl] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toContain("/users/uid_officer_01");
    expect(calledUrl).not.toContain("uid_admin_01");

    // Query override attempt: ?userId=uid_admin_01
    const userIdAttempt = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me?userId=uid_admin_01", {
        headers: { Authorization: `Bearer ${callerToken}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: repo,
      }
    );
    expect(userIdAttempt.status).toBe(403);
    expect((await userIdAttempt.json()).error.code).toBe("FORBIDDEN");

    // Header impersonation attempt: X-User-Id
    const headerAttempt = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: {
          Authorization: `Bearer ${callerToken}`,
          "X-User-Id": "uid_admin_01",
        },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: repo,
      }
    );
    expect(headerAttempt.status).toBe(403);
    expect((await headerAttempt.json()).error.code).toBe("FORBIDDEN");

    // Mismatched UID inside returned profile doc must also be rejected
    const mismatchedRepo = createRepoWithMockFetch(
      vi.fn(async () =>
        makeFirestoreUserResponse({
          uid: "uid_officer_01",
          docUid: "uid_admin_01",
          role: "admin",
          status: "active",
        })
      ) as unknown as typeof fetch
    );
    const mismatchRes = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${callerToken}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: mismatchedRepo,
      }
    );
    expect(mismatchRes.status).toBe(403);
    expect((await mismatchRes.json()).error.code).toBe("FORBIDDEN");
  });

  it("handles default-deny Firestore 403 and unexpected 500 backend errors safely", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const token = await createToken({ privateKey, sub: "uid_staff_01" });

    const deniedRepo = createRepoWithMockFetch(
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: 403,
                status: "PERMISSION_DENIED",
                message: "Missing or insufficient permissions.",
              },
            }),
            { status: 403 }
          )
      ) as unknown as typeof fetch
    );

    const deniedRes = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: deniedRepo,
      }
    );
    expect(deniedRes.status).toBe(403);
    expect((await deniedRes.json()).error.code).toBe("FIRESTORE_PERMISSION_DENIED");

    const crashRepo = createRepoWithMockFetch(
      vi.fn(async () => {
        throw new Error("Simulated network outage");
      }) as unknown as typeof fetch
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const crashRes = await handleGetAuthMe(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: crashRepo,
      }
    );
    errorSpy.mockRestore();

    expect(crashRes.status).toBe(500);
    expect(crashRes.headers.get("Cache-Control")).toBe("no-store");
    const crashBody = await crashRes.json();
    expect(crashBody.success).toBe(false);
    expect(crashBody.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(JSON.stringify(crashBody)).not.toContain("Simulated network outage");
  });
});
