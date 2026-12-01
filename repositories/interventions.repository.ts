import { z } from "zod";
import { FirestoreRestClient } from "@/lib/firestore";
import { AppError, ValidationError } from "@/lib/validation";
import {
  INTERVENTION_STATUS_TRANSITIONS,
  InterventionDocSchema,
  type InterventionDoc,
  type InterventionStatus,
} from "@/schemas";
import type { FirestoreDocumentRecord } from "@/types";
import { BaseFirestoreRepository } from "./base.repository";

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
    const officerDoc = await this.client.getDocument<Record<string, unknown>>(
      "users",
      officerUid,
      idToken
    );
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

    if (parsed.data.status !== "proposed" || parsed.data.measurementSource !== "unmeasured") {
      throw new AppError(
        400,
        "INVALID_INITIAL_STATE",
        "New interventions must start in 'proposed' status with 'unmeasured' effectiveness."
      );
    }

    const [clusterExists, reportExists] = await Promise.all([
      this.client.getDocument("clusters", parsed.data.clusterId, idToken),
      this.client.getDocument("rootCauseReports", parsed.data.rootCauseReportId, idToken),
      this.assertActiveOfficer(parsed.data.assignedOfficer, idToken),
    ]);

    if (!clusterExists) {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Referenced cluster '${parsed.data.clusterId}' does not exist.`
      );
    }
    if (!reportExists) {
      throw new AppError(
        400,
        "INVALID_RELATIONSHIP",
        `Referenced rootCauseReport '${parsed.data.rootCauseReportId}' does not exist.`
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
          fieldFilter: {
            field: { fieldPath: "clusterId" },
            op: "EQUAL",
            value: { stringValue: clusterId },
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
    if (parsed.data.postInterventionRecurrence > existing.data.baselineRecurrence) {
      throw new AppError(
        400,
        "NOT_EFFECTIVE",
        "Cannot mark intervention verified_effective when post-intervention recurrence exceeds baseline."
      );
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      interventionId,
      {
        status: "verified_effective",
        postInterventionRecurrence: parsed.data.postInterventionRecurrence,
        measurementSource: "deterministic_grievance_query",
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
}
