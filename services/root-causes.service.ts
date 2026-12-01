import { NextResponse } from "next/server";
import { z } from "zod";
import { generateRootCauseAnalysis, type RootCauseGenerationMode } from "@/lib/ai/gemini";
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
  GrievancesRepository,
  RootCausesRepository,
} from "@/repositories";
import {
  FirestoreIdSchema,
  RootCauseReportDocSchema,
  RootCauseValidationStatusSchema,
  type GrievanceDoc,
  type RootCauseReportDoc,
} from "@/schemas";
import type { ApiSuccessResponse } from "@/types";

const ListRootCausesQuerySchema = z
  .object({
    clusterId: FirestoreIdSchema.optional(),
    validationStatus: RootCauseValidationStatusSchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

const CreateRootCauseBodySchema = RootCauseReportDocSchema.omit({
  createdAt: true,
  updatedAt: true,
  validationStatus: true,
  createdBy: true,
  validatedBy: true,
  validatedAt: true,
})
  .partial({ reportId: true })
  .strict();

const GenerateRootCauseBodySchema = z
  .object({
    clusterId: FirestoreIdSchema,
    persist: z.boolean().default(true),
    useFallbackOnly: z.boolean().default(false),
  })
  .strict();

const UpdateRootCauseBodySchema = z
  .object({
    validationStatus: RootCauseValidationStatusSchema.optional(),
    probableCauses: RootCauseReportDocSchema.shape.probableCauses.optional(),
    fiveWhys: RootCauseReportDocSchema.shape.fiveWhys.optional(),
    supportingEvidence: RootCauseReportDocSchema.shape.supportingEvidence.optional(),
    contradictoryEvidence: RootCauseReportDocSchema.shape.contradictoryEvidence.optional(),
    missingInformation: RootCauseReportDocSchema.shape.missingInformation.optional(),
    confidence: RootCauseReportDocSchema.shape.confidence.optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one updatable root-cause field or validationStatus must be provided.",
  });

export async function handleListRootCauses(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    rootCausesRepository?: RootCausesRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireActiveUser(req, {
      ...options.rbac,
      allowedRoles: ALL_STAFF_ROLES,
    });
    if (!authResult.ok) return authResult.response;

    const query = parseSearchParams(req.url, ListRootCausesQuerySchema);
    const repo = options.rootCausesRepository ?? new RootCausesRepository();
    const res = await repo.listFiltered(query, authResult.auth.idToken);

    const reports = res.items
      .map((item) => item.data)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const payload: ApiSuccessResponse<{ reports: RootCauseReportDoc[] }> = {
      success: true,
      data: { reports },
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

export async function handleCreateRootCause(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    rootCausesRepository?: RootCausesRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const body = await parseJsonBody(req, CreateRootCauseBodySchema);
    const reportId =
      body.reportId ??
      `RCR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const repo = options.rootCausesRepository ?? new RootCausesRepository();
    const created = await repo.createReport(
      {
        reportId,
        clusterId: body.clusterId,
        probableCauses: body.probableCauses,
        fiveWhys: body.fiveWhys,
        supportingEvidence: body.supportingEvidence,
        contradictoryEvidence: body.contradictoryEvidence,
        missingInformation: body.missingInformation,
        confidence: body.confidence,
        validationStatus: "pending_review",
        createdBy: authResult.auth.user.uid,
        validatedBy: null,
        validatedAt: null,
      },
      authResult.auth.idToken
    );

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "rootCauseReport.create",
          resourceType: "rootCauseReport",
          resourceId: created.data.reportId,
          metadata: {
            source: "api/root-causes",
            clusterId: created.data.clusterId,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort audit
    }

    const payload: ApiSuccessResponse<{ report: RootCauseReportDoc }> = {
      success: true,
      data: { report: created.data },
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

export async function handleGenerateRootCause(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    clustersRepository?: ClustersRepository;
    grievancesRepository?: GrievancesRepository;
    rootCausesRepository?: RootCausesRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const body = await parseJsonBody(req, GenerateRootCauseBodySchema);
    const clustersRepo = options.clustersRepository ?? new ClustersRepository();
    const grievancesRepo = options.grievancesRepository ?? new GrievancesRepository();
    const rootCausesRepo = options.rootCausesRepository ?? new RootCausesRepository();

    const clusterRec = await clustersRepo.findById(body.clusterId, authResult.auth.idToken);
    if (!clusterRec) {
      throw new AppError(
        404,
        "CLUSTER_NOT_FOUND",
        `Cluster '${body.clusterId}' was not found.`
      );
    }
    const cluster = clusterRec.data;

    let grievances: GrievanceDoc[] = (
      await grievancesRepo.listFiltered(
        { clusterId: cluster.clusterId, limit: 100 },
        authResult.auth.idToken
      )
    ).items.map((r) => r.data);

    // If grievances haven't been back-linked with clusterId yet, load by cluster.grievanceIds
    if (grievances.length === 0 && cluster.grievanceIds.length > 0) {
      const fetched = await Promise.all(
        cluster.grievanceIds
          .slice(0, 20)
          .map((gId) => grievancesRepo.findById(gId, authResult.auth.idToken))
      );
      grievances = fetched
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((item) => item.data);
    }

    const generated = await generateRootCauseAnalysis(cluster, grievances, {
      useFallbackOnly: body.useFallbackOnly,
    });

    const reportId = `RCR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    let report: RootCauseReportDoc;
    if (body.persist) {
      const created = await rootCausesRepo.createReport(
        {
          reportId,
          clusterId: cluster.clusterId,
          probableCauses: generated.probableCauses,
          fiveWhys: generated.fiveWhys,
          supportingEvidence: generated.supportingEvidence,
          contradictoryEvidence: generated.contradictoryEvidence,
          missingInformation: generated.missingInformation,
          confidence: generated.confidence,
          validationStatus: "pending_review",
          createdBy: authResult.auth.user.uid,
          validatedBy: null,
          validatedAt: null,
        },
        authResult.auth.idToken
      );
      report = created.data;

      try {
        const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
        await auditRepo.recordAction(
          {
            logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            actorUid: authResult.auth.user.uid,
            action: "rootCauseReport.create",
            resourceType: "rootCauseReport",
            resourceId: report.reportId,
            metadata: {
              source: `api/root-causes/generate (${generated.generationMode})`,
              clusterId: cluster.clusterId,
            },
          },
          authResult.auth.idToken
        );
      } catch {
        // Best-effort audit
      }
    } else {
      const now = new Date().toISOString();
      report = {
        reportId,
        clusterId: cluster.clusterId,
        probableCauses: generated.probableCauses,
        fiveWhys: generated.fiveWhys,
        supportingEvidence: generated.supportingEvidence,
        contradictoryEvidence: generated.contradictoryEvidence,
        missingInformation: generated.missingInformation,
        confidence: generated.confidence,
        validationStatus: "pending_review",
        createdBy: authResult.auth.user.uid,
        validatedBy: null,
        validatedAt: null,
        createdAt: now,
        updatedAt: now,
      };
    }

    const payload: ApiSuccessResponse<{
      report: RootCauseReportDoc;
      generationMode: RootCauseGenerationMode;
      modelUsed: string;
      disclaimer: string;
      evidenceGrievanceCount: number;
    }> = {
      success: true,
      data: {
        report,
        generationMode: generated.generationMode,
        modelUsed: generated.modelUsed,
        disclaimer: generated.disclaimer,
        evidenceGrievanceCount: grievances.length,
      },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: body.persist ? 201 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}

export async function handleUpdateRootCauseById(
  req: Request,
  reportId: string,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    rootCausesRepository?: RootCausesRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const idCheck = FirestoreIdSchema.safeParse(reportId);
    if (!idCheck.success) {
      throw new AppError(400, "INVALID_REPORT_ID", "Invalid root-cause report ID.");
    }

    const body = await parseJsonBody(req, UpdateRootCauseBodySchema);
    const repo = options.rootCausesRepository ?? new RootCausesRepository();
    const isAdmin = authResult.auth.profile.role === "admin";

    const hasContentEdits =
      body.probableCauses !== undefined ||
      body.fiveWhys !== undefined ||
      body.supportingEvidence !== undefined ||
      body.contradictoryEvidence !== undefined ||
      body.missingInformation !== undefined ||
      body.confidence !== undefined;

    if (hasContentEdits && body.validationStatus !== undefined) {
      throw new AppError(
        400,
        "SPLIT_CONTENT_AND_VALIDATION_UPDATES",
        "Submit content edits and validationStatus transitions in separate requests to satisfy Firestore security rules."
      );
    }

    let updated;
    if (body.validationStatus !== undefined) {
      updated = await repo.updateValidation(
        idCheck.data,
        {
          validationStatus: body.validationStatus,
          actorUid: authResult.auth.user.uid,
          isAdmin,
        },
        authResult.auth.idToken
      );
    } else {
      updated = await repo.updateContent(
        idCheck.data,
        {
          ...(body.probableCauses !== undefined ? { probableCauses: body.probableCauses } : {}),
          ...(body.fiveWhys !== undefined ? { fiveWhys: body.fiveWhys } : {}),
          ...(body.supportingEvidence !== undefined
            ? { supportingEvidence: body.supportingEvidence }
            : {}),
          ...(body.contradictoryEvidence !== undefined
            ? { contradictoryEvidence: body.contradictoryEvidence }
            : {}),
          ...(body.missingInformation !== undefined
            ? { missingInformation: body.missingInformation }
            : {}),
          ...(body.confidence !== undefined ? { confidence: body.confidence } : {}),
        },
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
            body.validationStatus !== undefined
              ? "rootCauseReport.validate"
              : "rootCauseReport.update",
          resourceType: "rootCauseReport",
          resourceId: idCheck.data,
          metadata: {
            source: "api/root-causes/[id]",
            clusterId: updated.data.clusterId,
            nextStatus: updated.data.validationStatus,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort audit
    }

    const payload: ApiSuccessResponse<{ report: RootCauseReportDoc }> = {
      success: true,
      data: { report: updated.data },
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
