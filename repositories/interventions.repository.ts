import { z } from "zod";
import { FirestoreRestClient, FirestoreRestError } from "@/lib/firestore";
import { AppError, ValidationError } from "@/lib/validation";
import {
  INTERVENTION_STATUS_TRANSITIONS,
  InterventionDocSchema,
  type InterventionDoc,
  type InterventionStatus,
} from "@/schemas";
import type { FirestoreDocumentRecord, PaginatedResult } from "@/types";
import type { UserRole } from "@/schemas";
import { BaseFirestoreRepository } from "./base.repository";

export interface InterventionListFilters {
  clusterId?: string;
  department?: string;
  status?: InterventionStatus;
  assignedOfficer?: string;
  limit?: number;
}

const InterventionCreateInputSchema = InterventionDocSchema.omit({
  createdAt: true,
  updatedAt: true,
}).strict();

const InterventionUpdateInputSchema = InterventionDocSchema.pick({
  recommendedAction: true,
  assignedOfficer: true,
  deadline: true,
  expectedOutcome: true,
  status: true,
})
  .partial()
  .strict();

const InterventionVerifyInputSchema = z
  .object({
    actorUid: InterventionDocSchema.shape.assignedOfficer,
    isAdmin: z.boolean().optional(),
    verificationWindowDays: InterventionDocSchema.shape.verificationWindowDays.unwrap(),
    verificationEvidenceIds: InterventionDocSchema.shape.verificationEvidenceIds,
    effectivenessSummary: InterventionDocSchema.shape.effectivenessSummary.unwrap(),
    postInterventionRecurrence: z.number().int().min(0).max(100000),
  })
  .strict();

export class InterventionsRepository extends BaseFirestoreRepository<InterventionDoc> {
  constructor(client?: FirestoreRestClient) {
    super({
      collectionPath: "interventions",
      schema: InterventionDocSchema,
      client,
    });
  }

  private async assertActiveOfficer(officerUid: string, idToken: string): Promise<void> {
    let officerDoc: FirestoreDocumentRecord<Record<string, unknown>> | null;
    try {
      officerDoc = await this.client.getDocument<Record<string, unknown>>(
        "users",
        officerUid,
        idToken
      );
    } catch (error) {
      // Non-admin analysts cannot read other users' PII under /users rules;
      // Firestore Rules' isValidActiveOfficer() still enforces role/status on write.
      if (error instanceof FirestoreRestError && error.statusCode === 403) {
        return;
      }
      throw error;
    }
    if (!officerDoc) {
      throw new AppError(
        400,
        "INVALID_ASSIGNED_OFFICER",
        `Assigned officer '${officerUid}' does not exist in /users.`
      );
    }
    if (officerDoc.data.role !== "officer" || officerDoc.data.status !== "active") {
      throw new AppError(
        400,
        "INVALID_ASSIGNED_OFFICER",
        `Assigned user '${officerUid}' must have role 'officer' and status 'active'.`
      );
    }
  }

  async createIntervention(
    input: Omit<InterventionDoc, "createdAt" | "updatedAt">,
    idToken: string
  ): Promise<FirestoreDocumentRecord<InterventionDoc>> {
    const parsed = InterventionCreateInputSchema.safeParse(input);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid intervention creation payload");
    }

    if (
      parsed.data.status !== "proposed" ||
      parsed.data.measurementSource !== "unmeasured" ||
      parsed.data.completedBy !== null ||
      parsed.data.completedAt !== null ||
      parsed.data.postInterventionRecurrence !== null ||
      parsed.data.verificationWindowDays !== null ||
      parsed.data.verificationEvidenceIds.length !== 0 ||
      parsed.data.effectivenessSummary !== null ||
      parsed.data.effectivenessVerifiedBy !== null ||
      parsed.data.effectivenessVerifiedAt !== null
    ) {
      throw new AppError(
        400,
        "INVALID_INITIAL_STATE",
        "New interventions must start in 'proposed' status with 'unmeasured' effectiveness and empty verification fields."
      );
    }

    const [clusterExists, reportExists] = await Promise.all([
      this.client.getDocument<Record<string, unknown>>("clusters", parsed.data.clusterId, idToken),
      this.client.getDocument<Record<string, unknown>>(
        "rootCauseReports",
        parsed.data.rootCauseReportId,
        idToken
      ),
      this.assertActiveOfficer(parsed.data.assignedOfficer, idToken),
    ]);

    if (!clusterExists) {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Referenced cluster '${parsed.data.clusterId}' does not exist.`
      );
    }
    if (clusterExists.data.status === "resolved") {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Referenced cluster '${parsed.data.clusterId}' is already resolved.`
      );
    }
    if (clusterExists.data.department !== parsed.data.department) {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Intervention department '${parsed.data.department}' does not match cluster department '${String(clusterExists.data.department ?? "")}'.`
      );
    }
    if (!reportExists) {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Referenced rootCauseReport '${parsed.data.rootCauseReportId}' does not exist.`
      );
    }
    if (reportExists.data.clusterId !== parsed.data.clusterId) {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Root-cause report '${parsed.data.rootCauseReportId}' belongs to cluster '${String(reportExists.data.clusterId ?? "")}', not '${parsed.data.clusterId}'.`
      );
    }
    if (reportExists.data.validationStatus !== "approved") {
      throw new AppError(
        400,
        "UNAPPROVED_ROOT_CAUSE_REPORT",
        `Root-cause report '${parsed.data.rootCauseReportId}' must be 'approved' before creating an intervention.`
      );
    }

    const created = await this.client.createWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      parsed.data.interventionId,
      {
        ...parsed.data,
        deadline: new Date(parsed.data.deadline),
        completedAt: parsed.data.completedAt ? new Date(parsed.data.completedAt) : null,
        effectivenessVerifiedAt: parsed.data.effectivenessVerifiedAt
          ? new Date(parsed.data.effectivenessVerifiedAt)
          : null,
      },
      ["createdAt", "updatedAt"],
      idToken
    );
    return this.parseRecord({
      ...created,
      data: {
        ...created.data,
        deadline: parsed.data.deadline,
        completedAt: parsed.data.completedAt,
        effectivenessVerifiedAt: parsed.data.effectivenessVerifiedAt,
      },
    });
  }

  async updateIntervention(
    interventionId: string,
    updates: Partial<
      Pick<
        InterventionDoc,
        "recommendedAction" | "assignedOfficer" | "deadline" | "expectedOutcome" | "status"
      >
    >,
    idToken: string,
    options: { isAdmin?: boolean } = {}
  ): Promise<FirestoreDocumentRecord<InterventionDoc>> {
    const parsed = InterventionUpdateInputSchema.safeParse(updates);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid intervention update payload");
    }

    const existing = await this.findById(interventionId, idToken);
    if (!existing) {
      throw new AppError(
        404,
        "INTERVENTION_NOT_FOUND",
        `Intervention '${interventionId}' was not found.`
      );
    }

    if (existing.data.status === "verified_effective" && !options.isAdmin) {
      throw new AppError(
        403,
        "TERMINAL_STATE_LOCKED",
        "Verified interventions are terminal and cannot be modified by non-administrators."
      );
    }

    if (parsed.data.status === "completed" || parsed.data.status === "verified_effective") {
      throw new AppError(
        400,
        "USE_DEDICATED_LIFECYCLE_METHOD",
        "Use markCompleted() for completion and verifyEffectiveness() for effectiveness verification."
      );
    }

    if (parsed.data.status) {
      const allowed: readonly InterventionStatus[] =
        INTERVENTION_STATUS_TRANSITIONS[existing.data.status];
      if (!allowed.includes(parsed.data.status)) {
        throw new AppError(
          400,
          "INVALID_STATUS_TRANSITION",
          `Cannot transition intervention from '${existing.data.status}' to '${parsed.data.status}'.`
        );
      }
    }

    if (
      parsed.data.assignedOfficer &&
      parsed.data.assignedOfficer !== existing.data.assignedOfficer
    ) {
      await this.assertActiveOfficer(parsed.data.assignedOfficer, idToken);
    }

    const payload: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.deadline) {
      payload.deadline = new Date(parsed.data.deadline);
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      interventionId,
      payload,
      ["updatedAt"],
      idToken
    );

    const updated = await this.findById(interventionId, idToken);
    if (!updated) {
      throw new AppError(404, "INTERVENTION_NOT_FOUND", "Intervention not found after update.");
    }
    return updated;
  }

  async markCompleted(
    interventionId: string,
    actorUid: string,
    idToken: string
  ): Promise<FirestoreDocumentRecord<InterventionDoc>> {
    const existing = await this.findById(interventionId, idToken);
    if (!existing) {
      throw new AppError(
        404,
        "INTERVENTION_NOT_FOUND",
        `Intervention '${interventionId}' was not found.`
      );
    }
    if (existing.data.status !== "in_progress") {
      throw new AppError(
        400,
        "INVALID_STATUS_TRANSITION",
        `Cannot mark intervention completed from '${existing.data.status}'; must be 'in_progress'.`
      );
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      interventionId,
      {
        status: "completed",
        completedBy: actorUid,
      },
      ["completedAt", "updatedAt"],
      idToken
    );

    const updated = await this.findById(interventionId, idToken);
    if (!updated) {
      throw new AppError(404, "INTERVENTION_NOT_FOUND", "Intervention not found after completion.");
    }
    return updated;
  }

  async computePostInterventionRecurrence(
    clusterId: string,
    completedAtIso: string,
    idToken: string
  ): Promise<{ count: number; evidenceGrievanceIds: string[] }> {
    const rows = await this.client.runQuery<Record<string, unknown>>(
      {
        from: [{ collectionId: "grievances" }],
        where: {
          compositeFilter: {
            op: "AND",
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: "clusterId" },
                  op: "EQUAL",
                  value: { stringValue: clusterId },
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: "status" },
                  op: "IN",
                  value: {
                    arrayValue: {
                      values: [
                        { stringValue: "open" },
                        { stringValue: "in_progress" },
                        { stringValue: "resolved" },
                        { stringValue: "reopened" },
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
        limit: 500,
      },
      idToken
    );

    const completedMs = Date.parse(completedAtIso);
    const postWindowRows = rows.filter((r) => {
      const subDate = typeof r.data.submissionDate === "string" ? Date.parse(r.data.submissionDate) : NaN;
      return Number.isFinite(subDate) && subDate > completedMs;
    });

    return {
      count: postWindowRows.length,
      evidenceGrievanceIds: rows.slice(0, 50).map((r) => r.id),
    };
  }

  async verifyEffectiveness(
    interventionId: string,
    input: {
      actorUid: string;
      isAdmin?: boolean;
      verificationWindowDays: number;
      verificationEvidenceIds: string[];
      effectivenessSummary: string;
      postInterventionRecurrence: number;
    },
    idToken: string
  ): Promise<FirestoreDocumentRecord<InterventionDoc>> {
    const parsed = InterventionVerifyInputSchema.safeParse(input);
    if (!parsed.success) {
      throw ValidationError.fromZodError(
        parsed.error,
        "Invalid intervention effectiveness verification payload"
      );
    }
    if (parsed.data.verificationEvidenceIds.length === 0) {
      throw new AppError(
        400,
        "EVIDENCE_REQUIRED",
        "At least one verificationEvidenceId is required before marking verified_effective."
      );
    }

    const existing = await this.findById(interventionId, idToken);
    if (!existing) {
      throw new AppError(
        404,
        "INTERVENTION_NOT_FOUND",
        `Intervention '${interventionId}' was not found.`
      );
    }
    if (existing.data.status !== "completed" || !existing.data.completedAt) {
      throw new AppError(
        400,
        "INVALID_STATUS_TRANSITION",
        "Intervention must be 'completed' with a recorded completedAt timestamp before verification."
      );
    }
    if (existing.data.assignedOfficer === parsed.data.actorUid && !parsed.data.isAdmin) {
      throw new AppError(
        403,
        "SELF_VERIFICATION_FORBIDDEN",
        "Assigned officer cannot self-verify intervention effectiveness."
      );
    }
    if (
      existing.data.baselineRecurrence <= 0 ||
      parsed.data.postInterventionRecurrence >= existing.data.baselineRecurrence
    ) {
      throw new AppError(
        400,
        "NOT_EFFECTIVE",
        "Cannot mark intervention verified_effective unless post-intervention recurrence strictly decreased below baselineRecurrence."
      );
    }

    const evidenceDocs = await Promise.all(
      parsed.data.verificationEvidenceIds.map(async (evidenceId) => ({
        evidenceId,
        doc: await this.client.getDocument<Record<string, unknown>>(
          "grievances",
          evidenceId,
          idToken
        ),
      }))
    );

    for (const item of evidenceDocs) {
      if (!item.doc) {
        throw new AppError(
          400,
          "INVALID_EVIDENCE_REFERENCE",
          `Verification evidence grievance '${item.evidenceId}' does not exist in /grievances.`
        );
      }
      if (item.doc.data.clusterId !== existing.data.clusterId) {
        throw new AppError(
          400,
          "INVALID_EVIDENCE_REFERENCE",
          `Verification evidence grievance '${item.evidenceId}' does not belong to cluster '${existing.data.clusterId}'.`
        );
      }
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      interventionId,
      {
        status: "verified_effective",
        postInterventionRecurrence: parsed.data.postInterventionRecurrence,
        measurementSource: "caller_reported",
        verificationWindowDays: parsed.data.verificationWindowDays,
        verificationEvidenceIds: parsed.data.verificationEvidenceIds,
        effectivenessSummary: parsed.data.effectivenessSummary,
        effectivenessVerifiedBy: parsed.data.actorUid,
      },
      ["effectivenessVerifiedAt", "updatedAt"],
      idToken
    );

    const updated = await this.findById(interventionId, idToken);
    if (!updated) {
      throw new AppError(404, "INTERVENTION_NOT_FOUND", "Intervention not found after verification.");
    }
    return updated;
  }

  async listForRole(
    role: UserRole,
    uid: string,
    filters: InterventionListFilters,
    idToken: string
  ): Promise<PaginatedResult<FirestoreDocumentRecord<InterventionDoc>>> {
    const limit = Math.min(Math.max(1, filters.limit ?? 50), 200);
    const whereFilters: Record<string, unknown>[] = [];

    if (role === "officer") {
      // Rules allow officer list only when assignedOfficer == request.auth.uid
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "assignedOfficer" },
          op: "EQUAL",
          value: { stringValue: uid },
        },
      });
      if (filters.status) {
        whereFilters.push({
          fieldFilter: {
            field: { fieldPath: "status" },
            op: "EQUAL",
            value: { stringValue: filters.status },
          },
        });
      }
    } else {
      if (filters.status) {
        whereFilters.push({
          fieldFilter: {
            field: { fieldPath: "status" },
            op: "EQUAL",
            value: { stringValue: filters.status },
          },
        });
      } else {
        whereFilters.push({
          fieldFilter: {
            field: { fieldPath: "status" },
            op: "IN",
            value: {
              arrayValue: {
                values: [
                  { stringValue: "proposed" },
                  { stringValue: "approved" },
                  { stringValue: "in_progress" },
                  { stringValue: "completed" },
                  { stringValue: "verified_effective" },
                ],
              },
            },
          },
        });
      }
      if (filters.assignedOfficer) {
        whereFilters.push({
          fieldFilter: {
            field: { fieldPath: "assignedOfficer" },
            op: "EQUAL",
            value: { stringValue: filters.assignedOfficer },
          },
        });
      }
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
    if (filters.department) {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "department" },
          op: "EQUAL",
          value: { stringValue: filters.department },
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
