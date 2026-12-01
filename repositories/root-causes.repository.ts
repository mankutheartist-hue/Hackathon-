import { FirestoreRestClient } from "@/lib/firestore";
import { AppError, ValidationError } from "@/lib/validation";
import {
  ROOT_CAUSE_STATUS_TRANSITIONS,
  RootCauseReportDocSchema,
  type RootCauseReportDoc,
  type RootCauseValidationStatus,
} from "@/schemas";
import type { FirestoreDocumentRecord, PaginatedResult } from "@/types";
import { BaseFirestoreRepository } from "./base.repository";

export interface RootCauseListFilters {
  clusterId?: string;
  validationStatus?: RootCauseValidationStatus;
  limit?: number;
}

const RootCauseCreateInputSchema = RootCauseReportDocSchema.omit({
  createdAt: true,
  updatedAt: true,
}).strict();

const RootCauseContentUpdateSchema = RootCauseReportDocSchema.pick({
  probableCauses: true,
  fiveWhys: true,
  supportingEvidence: true,
  contradictoryEvidence: true,
  missingInformation: true,
  confidence: true,
})
  .partial()
  .strict();

export class RootCausesRepository extends BaseFirestoreRepository<RootCauseReportDoc> {
  constructor(client?: FirestoreRestClient) {
    super({
      collectionPath: "rootCauseReports",
      schema: RootCauseReportDocSchema,
      client,
    });
  }

  async createReport(
    input: Omit<RootCauseReportDoc, "createdAt" | "updatedAt">,
    idToken: string
  ): Promise<FirestoreDocumentRecord<RootCauseReportDoc>> {
    // Validates every element in probableCauses, fiveWhys, supportingEvidence, contradictoryEvidence, missingInformation
    const parsed = RootCauseCreateInputSchema.safeParse(input);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid root-cause report payload");
    }

    const cluster = await this.client.getDocument("clusters", parsed.data.clusterId, idToken);
    if (!cluster) {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Referenced cluster '${parsed.data.clusterId}' does not exist.`
      );
    }

    const payload: Record<string, unknown> = {
      ...parsed.data,
      validatedAt: parsed.data.validatedAt ? new Date(parsed.data.validatedAt) : null,
    };

    const created = await this.client.createWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      parsed.data.reportId,
      payload,
      ["createdAt", "updatedAt"],
      idToken
    );
    return this.parseRecord({
      ...created,
      data: {
        ...created.data,
        validatedAt: parsed.data.validatedAt,
      },
    });
  }

  async updateContent(
    reportId: string,
    updates: Partial<
      Pick<
        RootCauseReportDoc,
        | "probableCauses"
        | "fiveWhys"
        | "supportingEvidence"
        | "contradictoryEvidence"
        | "missingInformation"
        | "confidence"
      >
    >,
    idToken: string,
    options: { isAdmin?: boolean } = {}
  ): Promise<FirestoreDocumentRecord<RootCauseReportDoc>> {
    // Validates every element of updated string arrays before writing
    const parsed = RootCauseContentUpdateSchema.safeParse(updates);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid root-cause report update payload");
    }

    const existing = await this.findById(reportId, idToken);
    if (!existing) {
      throw new AppError(404, "REPORT_NOT_FOUND", `Root-cause report '${reportId}' was not found.`);
    }
    if (existing.data.validationStatus === "approved" && !options.isAdmin) {
      throw new AppError(
        403,
        "TERMINAL_STATE_LOCKED",
        "Approved root-cause reports cannot be modified by non-administrators."
      );
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      reportId,
      parsed.data,
      ["updatedAt"],
      idToken
    );

    const updated = await this.findById(reportId, idToken);
    if (!updated) {
      throw new AppError(404, "REPORT_NOT_FOUND", "Root-cause report not found after update.");
    }
    return updated;
  }

  async updateValidation(
    reportId: string,
    input: {
      validationStatus: RootCauseValidationStatus;
      actorUid: string;
      isAdmin?: boolean;
    },
    idToken: string
  ): Promise<FirestoreDocumentRecord<RootCauseReportDoc>> {
    const existing = await this.findById(reportId, idToken);
    if (!existing) {
      throw new AppError(
        404,
        "REPORT_NOT_FOUND",
        `Root-cause report '${reportId}' was not found.`
      );
    }

    if (existing.data.validationStatus === "approved" && !input.isAdmin) {
      throw new AppError(
        403,
        "TERMINAL_STATE_LOCKED",
        "Approved root-cause reports cannot be modified by non-administrators."
      );
    }

    const allowedNext = ROOT_CAUSE_STATUS_TRANSITIONS[existing.data.validationStatus];
    if (!input.isAdmin && !allowedNext.includes(input.validationStatus)) {
      throw new AppError(
        400,
        "INVALID_STATUS_TRANSITION",
        `Cannot transition root-cause report from '${existing.data.validationStatus}' to '${input.validationStatus}'.`
      );
    }

    if (
      input.validationStatus === "approved" &&
      existing.data.createdBy === input.actorUid &&
      !input.isAdmin
    ) {
      throw new AppError(
        403,
        "SELF_APPROVAL_FORBIDDEN",
        "Report authors cannot self-approve their own root-cause report."
      );
    }

    if (input.validationStatus === "pending_review") {
      await this.client.patchWithServerTimestamps<Record<string, unknown>>(
        this.collectionPath,
        reportId,
        {
          validationStatus: input.validationStatus,
          validatedBy: null,
          validatedAt: null,
        },
        ["updatedAt"],
        idToken
      );
    } else {
      await this.client.patchWithServerTimestamps<Record<string, unknown>>(
        this.collectionPath,
        reportId,
        {
          validationStatus: input.validationStatus,
          validatedBy: input.actorUid,
        },
        ["validatedAt", "updatedAt"],
        idToken
      );
    }

    const updated = await this.findById(reportId, idToken);
    if (!updated) {
      throw new AppError(404, "REPORT_NOT_FOUND", "Root-cause report not found after update.");
    }
    return updated;
  }

  async listFiltered(
    filters: RootCauseListFilters,
    idToken: string
  ): Promise<PaginatedResult<FirestoreDocumentRecord<RootCauseReportDoc>>> {
    const limit = Math.min(Math.max(1, filters.limit ?? 50), 200);
    const whereFilters: Record<string, unknown>[] = [];

    if (filters.validationStatus) {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "validationStatus" },
          op: "EQUAL",
          value: { stringValue: filters.validationStatus },
        },
      });
    } else {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "validationStatus" },
          op: "IN",
          value: {
            arrayValue: {
              values: [
                { stringValue: "pending_review" },
                { stringValue: "approved" },
                { stringValue: "needs_investigation" },
                { stringValue: "rejected" },
              ],
            },
          },
        },
      });
    }

    if (filters.clusterId) {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "clusterId" },
          op: "EQUAL",
          value: { stringValue: filters.clusterId },
        },
      });
    }

    const rows = await this.client.runQuery<Record<string, unknown>>(
      {
        from: [{ collectionId: this.collectionPath }],
        where:
          whereFilters.length === 1
            ? whereFilters[0]
            : { compositeFilter: { op: "AND", filters: whereFilters } },
        limit,
      },
      idToken
    );

    return { items: rows.map((r) => this.parseRecord(r)) };
  }
}
