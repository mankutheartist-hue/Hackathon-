import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";
import { FirestoreRestClient, FirestoreRestError } from "@/lib/firestore";
import { HealthResponseSchema } from "@/schemas";
import { getBackendHealthStatus } from "@/services";

describe("GET /api/health & health service", () => {
  it("reports healthy status and config presence without exposing secrets or falsely claiming Firestore is connected", async () => {
    const res = await GET(new Request("http://localhost/api/health"));
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);

    const parsed = HealthResponseSchema.parse(json.data);
    expect(parsed.status).toBe("ok");
    expect(parsed.service).toBe("grip-backend");
    expect(parsed.firebase.configured).toBe(true);
    expect(parsed.firebase.projectId).toBe("composite-bonito-k53bd");
    expect(parsed.firebase.databaseIdConfigured).toBe(true);
    expect(parsed.checks.firestore).toBe("not_checked_requires_user_token");

    const serialized = JSON.stringify(json);
    expect(serialized).not.toContain("AIza");
    expect(serialized).not.toContain("apiKey");
    expect(serialized).not.toContain("MY_GEMINI_API_KEY");
  });

  it("requires authentication when checkFirestore=true is requested", async () => {
    const res = await GET(
      new Request("http://localhost/api/health?checkFirestore=true")
    );
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("MISSING_AUTH_HEADER");
  });

  it("reports connected or permission_denied honestly when checked with a user token", async () => {
    const connectedClient = {
      getDocument: vi.fn(async () => null),
    } as unknown as FirestoreRestClient;

    const okHealth = await getBackendHealthStatus({
      authenticatedIdToken: "user-token",
      checkFirestoreWithUserToken: true,
      firestoreClient: connectedClient,
    });
    expect(okHealth.checks.firestore).toBe("connected");

    const deniedClient = {
      getDocument: vi.fn(async () => {
        throw new FirestoreRestError(403, "PERMISSION_DENIED", "Denied");
      }),
    } as unknown as FirestoreRestClient;

    const deniedHealth = await getBackendHealthStatus({
      authenticatedIdToken: "user-token",
      checkFirestoreWithUserToken: true,
      firestoreClient: deniedClient,
    });
    expect(deniedHealth.checks.firestore).toBe("permission_denied");
  });
});
