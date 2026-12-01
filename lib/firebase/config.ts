import { z } from "zod";
import rawFirebaseConfig from "../../firebase-applet-config.json";

const FirebaseAppletConfigSchema = z.object({
  projectId: z
    .string()
    .min(1)
    .refine((val) => val !== "remixed-project-id", {
      message: "Firebase projectId still contains remix placeholder",
    }),
  appId: z.string().min(1),
  apiKey: z.string().min(1),
  authDomain: z.string().min(1),
  firestoreDatabaseId: z
    .string()
    .min(1)
    .refine((val) => val !== "remixed-firestore-database-id", {
      message: "Firebase firestoreDatabaseId still contains remix placeholder",
    }),
  storageBucket: z.string().optional(),
  messagingSenderId: z.string().optional(),
  measurementId: z.string().optional(),
  oAuthClientId: z.string().optional(),
  recaptchaSiteKey: z.string().optional(),
});

export type FirebaseAppletConfig = z.infer<typeof FirebaseAppletConfigSchema>;

export interface FirebasePublicMeta {
  configured: boolean;
  projectId: string | null;
  databaseIdConfigured: boolean;
  authDomainConfigured: boolean;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const parsed = FirebaseAppletConfigSchema.safeParse(rawFirebaseConfig);
  if (!parsed.success) {
    throw new Error(
      `Invalid firebase-applet-config.json: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  cachedConfig = parsed.data;
  return cachedConfig;
}

export function getFirebaseProjectId(): string {
  return getFirebaseConfig().projectId;
}

export function getFirestoreDatabaseId(): string {
  return getFirebaseConfig().firestoreDatabaseId;
}

export function getFirebasePublicMeta(): FirebasePublicMeta {
  try {
    const cfg = getFirebaseConfig();
    return {
      configured: true,
      projectId: cfg.projectId,
      databaseIdConfigured: Boolean(cfg.firestoreDatabaseId),
      authDomainConfigured: Boolean(cfg.authDomain),
    };
  } catch {
    return {
      configured: false,
      projectId: null,
      databaseIdConfigured: false,
      authDomainConfigured: false,
    };
  }
}
