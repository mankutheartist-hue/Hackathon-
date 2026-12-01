import { FirestoreRestClient } from "@/lib/firestore";
import { AppError, ValidationError } from "@/lib/validation";
import {
  IMPORT_JOB_STATUS_TRANSITIONS,
  ImportJobDocSchema,
  type ImportJobDoc,
  type ImportJobStatus,
} from "@/schemas";
import type { FirestoreDocumentRecord, PaginatedResult } from "@/types";
import { BaseFirestoreRepository } from "./base.repository";

export interface ImportListFilters {
  status?: ImportJobStatus;
  limit?: number;
}

const ImportCreateInputSchema = ImportJobDocSchema.omit({
  createdAt: true,
}).strict();

const ImportUpdateInputSchema = ImportJobDocSchema.pick({
  status: true,
  sampleGrievanceId: true,
  validRecords: true,
  rejectedRecords: true,
  errors: true,
})
  .partial({
    sampleGrievanceId: true,
    validRecords: true,
    rejectedRecords: true,
    errors: true,
  })
  .strict();

export class ImportsRepository extends BaseFirestoreRepository<ImportJobDoc> {
  constructor(client?: FirestoreRestClient) {
    super({
      collectionPath: "importJobs",
      schema: ImportJobDocSchema,
      client,
    });
  }

  async createImportJob(
    input: Omit<ImportJobDoc, "createdAt">,
    idToken: string
  ): Promise<FirestoreDocumentRecord<ImportJobDoc>> {
    // Validates every element of errors[] before write
    const parsed = ImportCreateInputSchema.safeParse(input);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid import job creation payload");
    }

    if (parsed.data.status !== "previewed" && parsed.data.status !== "failed") {
      throw new AppError(
        400,
        "INVALID_INITIAL_STATUS",
        "Import jobs must start in 'previewed' or 'failed' status."
      );
    }

    if (parsed.data.validRecords + parsed.data.rejectedRecords !== parsed.data.totalRecords) {
      throw new AppError(
        400,
        "INVALID_IMPORT_COUNTS",
        "validRecords + rejectedRecords must equal totalRecords."
      );
    }

    const created = await this.client.createWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      parsed.data.importId,
      parsed.data,
      ["createdAt"],
      idToken
    );
    return this.parseRecord(created);
  }

  async updateImportStatus(
    importId: string,
    updates: {
      status: ImportJobStatus;
      sampleGrievanceId?: string | null;
      validRecords?: number;
      rejectedRecords?: number;
      errors?: string[];
    },
    idToken: string
  ): Promise<FirestoreDocumentRecord<ImportJobDoc>> {
    // Validates every element of errors[] before write
    const parsed = ImportUpdateInputSchema.safeParse(updates);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid import job update payload");
    }

    const existing = await this.findById(importId, idToken);
    if (!existing) {
      throw new AppError(404, "IMPORT_JOB_NOT_FOUND", `Import job '${importId}' was not found.`);
    }
    if (existing.data.status === "commit_reported") {
      throw new AppError(
        400,
        "INVALID_STATUS_TRANSITION",
        "Import jobs marked 'commit_reported' are terminal and cannot be modified."
      );
    }
    const allowedNext = IMPORT_JOB_STATUS_TRANSITIONS[existing.data.status];
    if (!allowedNext.includes(parsed.data.status)) {
      throw new AppError(
        400,
        "INVALID_STATUS_TRANSITION",
        `Cannot transition import job from '${existing.data.status}' to '${parsed.data.status}'.`
      );
    }

    const nextValid = parsed.data.validRecords ?? existing.data.validRecords;
    const nextRejected = parsed.data.rejectedRecords ?? existing.data.rejectedRecords;
    if (nextValid + nextRejected !== existing.data.totalRecords) {
      throw new AppError(
        400,
        "INVALID_IMPORT_COUNTS",
        "validRecords + rejectedRecords must equal totalRecords."
      );
    }
    if (nextValid > existing.data.validRecords || nextRejected < existing.data.rejectedRecords) {
      throw new AppError(
        400,
        "INVALID_IMPORT_COUNTS",
        "Import commit report cannot increase validRecords or decrease rejectedRecords beyond previewed totals."
      );
    }

    if (parsed.data.status === "commit_reported") {
      if (nextValid <= 0) {
        throw new AppError(
          400,
          "INVALID_IMPORT_COUNTS",
          "Cannot report commit when validRecords is zero."
        );
      }
      const sampleId = parsed.data.sampleGrievanceId ?? existing.data.sampleGrievanceId;
      if (!sampleId) {
        throw new AppError(
          400,
          "SAMPLE_GRIEVANCE_REQUIRED",
          "Reporting commit requires a sampleGrievanceId referencing an existing grievance document."
        );
      }
      const sampleDoc = await this.client.getDocument("grievances", sampleId, idToken);
      if (!sampleDoc) {
        throw new AppError(
          400,
          "INVALID_RELATIONSHIP",
          `Referenced sampleGrievanceId '${sampleId}' does not exist in /grievances.`
        );
      }
    }

    return this.update(importId, parsed.data, idToken);
  }

  async listFiltered(
    filters: ImportListFilters,
    idToken: string
  ): Promise<PaginatedResult<FirestoreDocumentRecord<ImportJobDoc>>> {
    const limit = Math.min(Math.max(1, filters.limit ?? 30), 100);
    const statusFilter = filters.status
      ? {
          fieldFilter: {
            field: { fieldPath: "status" },
            op: "EQUAL",
            value: { stringValue: filters.status },
          },
        }
      : {
          fieldFilter: {
            field: { fieldPath: "status" },
            op: "IN",
            value: {
              arrayValue: {
                values: [
                  { stringValue: "previewed" },
                  { stringValue: "commit_reported" },
                  { stringValue: "partial_failure_reported" },
                  { stringValue: "failed" },
                ],
              },
            },
          },
        };

    const rows = await this.client.runQuery<Record<string, unknown>>(
      {
        from: [{ collectionId: this.collectionPath }],
        where: statusFilter,
        limit,
      },
      idToken
    );

    return { items: rows.map((r) => this.parseRecord(r)) };
  }
}
