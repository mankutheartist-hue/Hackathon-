import { FirestoreRestClient } from "@/lib/firestore";
import { AppError, ValidationError } from "@/lib/validation";
import { AuditLogDocSchema, type AuditLogDoc } from "@/schemas";
import type { FirestoreDocumentRecord } from "@/types";
import { BaseFirestoreRepository } from "./base.repository";

const AuditCreateInputSchema = AuditLogDocSchema.omit({
  timestamp: true,
}).strict();

export class AuditLogsRepository extends BaseFirestoreRepository<AuditLogDoc> {
  constructor(client?: FirestoreRestClient) {
    super({
      collectionPath: "auditLogs",
      schema: AuditLogDocSchema,
      client,
    });
  }

  async recordAction(
    input: Omit<AuditLogDoc, "timestamp" | "trustLevel"> & {
      trustLevel?: AuditLogDoc["trustLevel"];
    },
    idToken: string
  ): Promise<FirestoreDocumentRecord<AuditLogDoc>> {
    // Under Starter Tier (no Admin SDK), all token-forwarded audit logs are strictly caller_reported.
    if (input.trustLevel && input.trustLevel !== "caller_reported") {
      throw new AppError(
        403,
        "PRIVILEGED_TRUST_LEVEL_FORBIDDEN",
        "Starter Tier cannot emit 'system_verified' audit logs without server Admin credentials."
      );
    }

    const parsed = AuditCreateInputSchema.safeParse({
      ...input,
      trustLevel: "caller_reported",
    });
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid audit log payload");
    }

    const created = await this.client.createWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      parsed.data.logId,
      parsed.data,
      ["timestamp"],
      idToken
    );
    return this.parseRecord(created);
  }
}
