import { z } from "zod";

export const HealthCheckStateSchema = z.enum([
  "ok",
  "not_configured",
  "not_checked_requires_user_token",
  "connected",
  "permission_denied",
  "error",
]);

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.literal("grip-backend"),
  version: z.string(),
  timestamp: z.string(),
  firebase: z.object({
    configured: z.boolean(),
    projectId: z.string().nullable(),
    databaseIdConfigured: z.boolean(),
    authDomainConfigured: z.boolean(),
    accessMode: z.literal("user_scoped_rest_and_web_sdk"),
  }),
  environment: z.object({
    nodeEnv: z.string(),
    geminiConfigured: z.boolean(),
    appUrlConfigured: z.boolean(),
  }),
  checks: z.object({
    firebaseConfig: HealthCheckStateSchema,
    authVerifier: HealthCheckStateSchema,
    firestore: HealthCheckStateSchema,
  }),
});

export type HealthCheckState = z.infer<typeof HealthCheckStateSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
