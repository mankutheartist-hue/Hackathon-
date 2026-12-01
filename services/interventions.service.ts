import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ALL_STAFF_ROLES,
  requireActiveUser,
  requireRole,
  type RbacGuardOptions,
} from "@/lib/auth";
import {
  AppError,
  errorToHttpResponse,
  parseJsonBody,
  parseSearchParams,
} from "@/lib/validation";
import {
  AuditLogsRepository,
  ClustersRepository,
  InterventionsRepository,
} from "@/repositories";
import {
  FirestoreIdSchema,
  InterventionDocSchema,
  InterventionStatusSchema,
  IsoTimestampSchema,
  type InterventionDoc,
} from "@/schemas";
import type { ApiSuccessResponse } from "@/types";

const ListInterventionsQuerySchema = z
  .object({
    clusterId: FirestoreIdSchema.optional(),
    department: z.string().trim().max(120).optional(),
    status: InterventionStatusSchema.optional(),
    assignedOfficer: FirestoreIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

const CreateInterventionBodySchema = z
  .object({
    interventionId: FirestoreIdSchema.optional(),
    clusterId: FirestoreIdSchema,
    rootCauseReportId: FirestoreIdSchema,
    recommendedAction: InterventionDocSchema.shape.recommendedAction,
    department: InterventionDocSchema.shape.department,
    assignedOfficer: FirestoreIdSchema,
    deadline: IsoTimestampSchema,
    expectedOutcome: InterventionDocSchema.shape.expectedOutcome,
    baselineRecurrence: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

const UpdateInterventionBodySchema = z
  .object({
    recommendedAction: InterventionDocSchema.shape.recommendedAction.optional(),
    assignedOfficer: FirestoreIdSchema.optional(),
    deadline: IsoTimestampSchema.optional(),
    expectedOutcome: InterventionDocSchema.shape.expectedOutcome.optional(),
    status: z.enum(["proposed", "approved", "in_progress", "completed"]).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one updatable intervention field must be provided.",
  });

const VerifyInterventionBodySchema = z
  .object({
    verificationWindowDays: z.number().int().min(7).max(365).default(30),
    verificationEvidenceIds: z.array(FirestoreIdSchema).max(50).optional(),
    effectivenessSummary: InterventionDocSchema.shape.effectivenessSummary.unwrap(),
    postInterventionRecurrence: z.number().int().min(0).max(100000).optional(),
    autoMeasureFromCluster: z.boolean().default(false),
  })
  .strict();

export async function handleListInterventions(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    interventionsRepository?: InterventionsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireActiveUser(req, {
      ...options.rbac,
      allowedRoles: ALL_STAFF_ROLES,
    });
    if (!authResult.ok) return authResult.response;

    const query = parseSearchParams(req.url, ListInterventionsQuerySchema);
    const repo = options.interventionsRepository ?? new InterventionsRepository();

    const res = await repo.listForRole(
      authResult.auth.profile.role,
      authResult.auth.user.uid,
      query,
      authResult.auth.idToken
    );

    const interventions = res.items
      .map((item) => item.data)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const payload: ApiSuccessResponse<{ interventions: InterventionDoc[] }> = {
      success: true,
      data: { interventions },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}

export async function handleCreateIntervention(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    interventionsRepository?: InterventionsRepository;
    clustersRepository?: ClustersRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const body = await parseJsonBody(req, CreateInterventionBodySchema);
    const interventionsRepo =
      options.interventionsRepository ?? new InterventionsRepository();
    const clustersRepo = options.clustersRepository ?? new ClustersRepository();

    let baselineRecurrence = body.baselineRecurrence;
    if (baselineRecurrence === undefined) {
      const cluster = await clustersRepo.findById(body.clusterId, authResult.auth.idToken);
      if (!cluster) {
        throw new AppError(
          400,
          "INVALID_RELATIONSHIP",
          `Referenced cluster '${body.clusterId}' does not exist.`
        );
      }
      baselineRecurrence = Math.max(
        1,
        Math.round(cluster.data.complaintCount * Math.max(0.2, cluster.data.recurrenceRate))
      );
    }

    const interventionId =
      body.interventionId ??
      `INT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const created = await interventionsRepo.createIntervention(
      {
        interventionId,
        clusterId: body.clusterId,
        rootCauseReportId: body.rootCauseReportId,
        recommendedAction: body.recommendedAction,
        department: body.department,
        assignedOfficer: body.assignedOfficer,
        deadline: body.deadline,
        expectedOutcome: body.expectedOutcome,
        status: "proposed",
        baselineRecurrence,
        completedBy: null,
        completedAt: null,
        postInterventionRecurrence: null,
        measurementSource: "unmeasured",
        verificationWindowDays: null,
        verificationEvidenceIds: [],
        effectivenessSummary: null,
        effectivenessVerifiedBy: null,
        effectivenessVerifiedAt: null,
      },
      authResult.auth.idToken
    );

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "intervention.create",
          resourceType: "intervention",
          resourceId: created.data.interventionId,
          metadata: {
            source: "api/interventions",
            clusterId: created.data.clusterId,
            department: created.data.department,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort audit
    }

    const payload: ApiSuccessResponse<{ intervention: InterventionDoc }> = {
      success: true,
      data: { intervention: created.data },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}

export async function handleUpdateInterventionById(
  req: Request,
  interventionId: string,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    interventionsRepository?: InterventionsRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst", "officer"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const idCheck = FirestoreIdSchema.safeParse(interventionId);
    if (!idCheck.success) {
      throw new AppError(400, "INVALID_INTERVENTION_ID", "Invalid intervention ID format.");
    }

    const body = await parseJsonBody(req, UpdateInterventionBodySchema);
    const repo = options.interventionsRepository ?? new InterventionsRepository();
    const role = authResult.auth.profile.role;
    const isAdmin = role === "admin";

    if (role === "officer") {
      if (
        body.recommendedAction !== undefined ||
        body.assignedOfficer !== undefined ||
        body.deadline !== undefined ||
        body.expectedOutcome !== undefined
      ) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Field officers can only advance execution status (approved -> in_progress -> completed)."
        );
      }
      const existing = await repo.findById(idCheck.data, authResult.auth.idToken);
      if (!existing) {
        throw new AppError(
          404,
          "INTERVENTION_NOT_FOUND",
          `Intervention '${idCheck.data}' was not found.`
        );
      }
      if (existing.data.assignedOfficer !== authResult.auth.user.uid) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Officers may only update interventions assigned to their own UID."
        );
      }
    }

    let updated;
    if (body.status === "completed") {
      updated = await repo.markCompleted(
        idCheck.data,
        authResult.auth.user.uid,
        authResult.auth.idToken
      );
    } else {
      updated = await repo.updateIntervention(
        idCheck.data,
        body,
        authResult.auth.idToken,
        { isAdmin }
      );
    }

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action:
            role === "officer" ? "intervention.officer_progress" : "intervention.update",
          resourceType: "intervention",
          resourceId: idCheck.data,
          metadata: {
            source: "api/interventions/[id]",
            clusterId: updated.data.clusterId,
            nextStatus: updated.data.status,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort audit
    }

    const payload: ApiSuccessResponse<{ intervention: InterventionDoc }> = {
      success: true,
      data: { intervention: updated.data },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}

export async function handleVerifyInterventionEffectiveness(
  req: Request,
  interventionId: string,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    interventionsRepository?: InterventionsRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const idCheck = FirestoreIdSchema.safeParse(interventionId);
    if (!idCheck.success) {
      throw new AppError(400, "INVALID_INTERVENTION_ID", "Invalid intervention ID format.");
    }

    const body = await parseJsonBody(req, VerifyInterventionBodySchema);
    const repo = options.interventionsRepository ?? new InterventionsRepository();

    const existing = await repo.findById(idCheck.data, authResult.auth.idToken);
    if (!existing) {
      throw new AppError(
        404,
        "INTERVENTION_NOT_FOUND",
        `Intervention '${idCheck.data}' was not found.`
      );
    }

    let postRecurrence = body.postInterventionRecurrence;
    let evidenceIds = body.verificationEvidenceIds ?? [];

    if (body.autoMeasureFromCluster || postRecurrence === undefined || evidenceIds.length === 0) {
      if (!existing.data.completedAt) {
        throw new AppError(
          400,
          "INVALID_STATUS_TRANSITION",
          "Intervention must be completed with a recorded completedAt timestamp before measuring post-intervention recurrence."
        );
      }
      const measured = await repo.computePostInterventionRecurrence(
        existing.data.clusterId,
        existing.data.completedAt,
        authResult.auth.idToken
      );
      if (postRecurrence === undefined) {
        postRecurrence = measured.count;
      }
      if (evidenceIds.length === 0) {
        evidenceIds = measured.evidenceGrievanceIds;
      }
    }

    const updated = await repo.verifyEffectiveness(
      idCheck.data,
      {
        actorUid: authResult.auth.user.uid,
        isAdmin: authResult.auth.profile.role === "admin",
        verificationWindowDays: body.verificationWindowDays,
        verificationEvidenceIds: evidenceIds,
        effectivenessSummary: body.effectivenessSummary,
        postInterventionRecurrence: postRecurrence,
      },
      authResult.auth.idToken
    );

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "intervention.verify",
          resourceType: "intervention",
          resourceId: idCheck.data,
          metadata: {
            source: "api/interventions/[id]/verify",
            clusterId: updated.data.clusterId,
            nextStatus: updated.data.status,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort audit
    }

    const payload: ApiSuccessResponse<{
      intervention: InterventionDoc;
      measurementSource: "caller_reported";
    }> = {
      success: true,
      data: {
        intervention: updated.data,
        measurementSource: "caller_reported",
      },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}
