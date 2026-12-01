import { getFirebasePublicMeta } from "@/lib/firebase";
import { FirestoreRestClient, FirestoreRestError } from "@/lib/firestore";
import { getBackendVersion, getRuntimeEnvSummary } from "@/lib/utils";
import type { HealthCheckState, HealthResponse } from "@/schemas";

export interface HealthCheckOptions {
  authenticatedIdToken?: string;
  authenticatedUid?: string;
  checkFirestoreWithUserToken?: boolean;
  firestoreClient?: FirestoreRestClient;
}

export async function getBackendHealthStatus(
  options: HealthCheckOptions = {}
): Promise<HealthResponse> {
  const firebaseMeta = getFirebasePublicMeta();
  const envSummary = getRuntimeEnvSummary();

  const firebaseConfigState: HealthCheckState = firebaseMeta.configured
    ? "ok"
    : "not_configured";

  const authVerifierState: HealthCheckState = firebaseMeta.configured
    ? "ok"
    : "not_configured";

  let firestoreState: HealthCheckState = "not_checked_requires_user_token";

  if (options.checkFirestoreWithUserToken && options.authenticatedIdToken) {
    if (!firebaseMeta.configured) {
      firestoreState = "not_configured";
    } else {
      try {
        const client = options.firestoreClient ?? new FirestoreRestClient();
        if (options.authenticatedUid) {
          await client.getDocument(
            "users",
            options.authenticatedUid,
            options.authenticatedIdToken
          );
        } else {
          await client.getDocument(
            "healthCheck",
            "connectivityProbe",
            options.authenticatedIdToken
          );
        }
        firestoreState = "connected";
      } catch (error) {
        if (error instanceof FirestoreRestError && error.statusCode === 403) {
          firestoreState = "permission_denied";
        } else {
          firestoreState = "error";
        }
      }
    }
  }

  const overallStatus =
    firebaseConfigState === "ok" && firestoreState !== "error"
      ? "ok"
      : "degraded";

  return {
    status: overallStatus,
    service: "grip-backend",
    version: getBackendVersion(),
    timestamp: new Date().toISOString(),
    firebase: {
      configured: firebaseMeta.configured,
      projectId: firebaseMeta.projectId,
      databaseIdConfigured: firebaseMeta.databaseIdConfigured,
      authDomainConfigured: firebaseMeta.authDomainConfigured,
      accessMode: "user_scoped_rest_and_web_sdk",
    },
    environment: envSummary,
    checks: {
      firebaseConfig: firebaseConfigState,
      authVerifier: authVerifierState,
      firestore: firestoreState,
    },
  };
}
