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
import { AuditLogsRepository, GrievancesRepository } from "@/repositories";
import {
  FirestoreIdSchema,
  GrievanceDocSchema,
  GrievanceLanguageSchema,
  GrievanceStatusSchema,
  IsoTimestampSchema,
  type GrievanceDoc,
  type GrievanceLanguage,
} from "@/schemas";
import type { ApiSuccessResponse } from "@/types";

const ListGrievancesQuerySchema = z
  .object({
    department: z.string().trim().max(120).optional(),
    district: z.string().trim().max(80).optional(),
    category: z.string().trim().max(160).optional(),
    status: GrievanceStatusSchema.optional(),
    clusterId: FirestoreIdSchema.optional(),
    search: z.string().trim().max(200).optional(),
    from: z.string().trim().max(40).optional(),
    to: z.string().trim().max(40).optional(),
    limit: z.coerce.number().int().min(1).max(250).default(100),
  })
  .strict();

const CreateGrievanceBodySchema = z
  .object({
    grievanceId: FirestoreIdSchema.optional(),
    originalDescription: GrievanceDocSchema.shape.originalDescription,
    normalizedDescription: z.string().trim().min(1).max(4000).optional(),
    language: GrievanceLanguageSchema.optional(),
    department: GrievanceDocSchema.shape.department,
    category: GrievanceDocSchema.shape.category,
    district: GrievanceDocSchema.shape.district,
    ward: GrievanceDocSchema.shape.ward,
    submissionDate: IsoTimestampSchema.optional(),
    status: GrievanceStatusSchema.default("open"),
    resolutionRemarks: GrievanceDocSchema.shape.resolutionRemarks.optional(),
    citizenFeedback: GrievanceDocSchema.shape.citizenFeedback.optional(),
    reopened: z.number().int().min(0).max(100).default(0),
    clusterId: FirestoreIdSchema.nullable().optional(),
    isSynthetic: z.boolean().default(false),
  })
  .strict();

const AnalystUpdateGrievanceSchema = z
  .object({
    normalizedDescription: GrievanceDocSchema.shape.normalizedDescription.optional(),
    language: GrievanceLanguageSchema.optional(),
    department: GrievanceDocSchema.shape.department.optional(),
    category: GrievanceDocSchema.shape.category.optional(),
    status: GrievanceStatusSchema.optional(),
    resolutionRemarks: GrievanceDocSchema.shape.resolutionRemarks.optional(),
    citizenFeedback: GrievanceDocSchema.shape.citizenFeedback.optional(),
    reopened: z.number().int().min(0).max(100).optional(),
    clusterId: FirestoreIdSchema.nullable().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one updatable grievance field must be provided.",
  });

const OfficerUpdateGrievanceSchema = z
  .object({
    status: GrievanceStatusSchema.optional(),
    resolutionRemarks: GrievanceDocSchema.shape.resolutionRemarks.optional(),
    reopened: z.number().int().min(0).max(100).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one officer-permitted field (status, resolutionRemarks, reopened) must be provided.",
  });

export function detectGrievanceLanguage(text: string): GrievanceLanguage {
  if (/[\u0900-\u097F]/.test(text)) {
    return "hi";
  }
  const hinglishPattern =
    /\b(paani|pani|bijli|sadak|nahi|nhi|hai|hain|mein|me|pichle|dinon|dino|shikayat|kar|raha|rahi|rahe|jal|safai|kachra|nala|ganda|sewage|badbu|abhi|tak|kyu|kya)\b/i;
  if (hinglishPattern.test(text)) {
    return "hinglish";
  }
  return "en";
}

export function normalizeGrievanceText(
  originalDescription: string,
  language: GrievanceLanguage,
  providedNormalized?: string
): string {
  if (providedNormalized && providedNormalized.trim().length > 0) {
    return providedNormalized.trim();
  }
  const compact = originalDescription.replace(/\s+/g, " ").trim();
  if (language === "hi") {
    return `[Hindi Original] ${compact}`.slice(0, 4000);
  }
  if (language === "hinglish") {
    return `[Hinglish Original] ${compact}`.slice(0, 4000);
  }
  return compact.slice(0, 4000);
}

export function generateGrievanceId(prefix = "GRV"): string {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

export async function handleListGrievances(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    grievancesRepository?: GrievancesRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireActiveUser(req, {
      ...options.rbac,
      allowedRoles: ALL_STAFF_ROLES,
    });
    if (!authResult.ok) return authResult.response;

    const query = parseSearchParams(req.url, ListGrievancesQuerySchema);
    const repo = options.grievancesRepository ?? new GrievancesRepository();

    // Fetch up to 250 using Firestore Rules-compatible filter, then apply rich text/category/date filters
    const result = await repo.listFiltered(
      {
        department: query.department,
        district: query.district,
        status: query.status,
        clusterId: query.clusterId,
        limit: 250,
      },
      authResult.auth.idToken
    );

    let items = result.items.map((r) => r.data);

    if (query.category) {
      const catNeedle = query.category.toLowerCase();
      items = items.filter((g) => g.category.toLowerCase() === catNeedle);
    }

    if (query.from) {
      const fromMs = Date.parse(query.from);
      if (Number.isFinite(fromMs)) {
        items = items.filter((g) => Date.parse(g.submissionDate) >= fromMs);
      }
    }

    if (query.to) {
      const toMs = Date.parse(query.to);
      if (Number.isFinite(toMs)) {
        // Include entire day if date-only string
        const adjustedTo =
          query.to.length <= 10 ? toMs + 24 * 60 * 60 * 1000 - 1 : toMs;
        items = items.filter((g) => Date.parse(g.submissionDate) <= adjustedTo);
      }
    }

    if (query.search) {
      const needle = query.search.toLowerCase();
      items = items.filter((g) => {
        const hay = `${g.grievanceId} ${g.originalDescription} ${g.normalizedDescription} ${g.department} ${g.category} ${g.district} ${g.ward}`.toLowerCase();
        return hay.includes(needle);
      });
    }

    items.sort((a, b) => b.submissionDate.localeCompare(a.submissionDate));
    const sliced = items.slice(0, query.limit);

    const payload: ApiSuccessResponse<{ grievances: GrievanceDoc[]; totalMatched: number }> = {
      success: true,
      data: {
        grievances: sliced,
        totalMatched: items.length,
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

export async function handleCreateGrievance(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    grievancesRepository?: GrievancesRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const body = await parseJsonBody(req, CreateGrievanceBodySchema);
    const detectedLanguage =
      body.language && body.language !== "unknown"
        ? body.language
        : detectGrievanceLanguage(body.originalDescription);

    const normalized = normalizeGrievanceText(
      body.originalDescription,
      detectedLanguage,
      body.normalizedDescription
    );

    const grievanceId = body.grievanceId ?? generateGrievanceId("MP-GRV");
    const repo = options.grievancesRepository ?? new GrievancesRepository();

    const created = await repo.createGrievance(
      {
        grievanceId,
        originalDescription: body.originalDescription,
        normalizedDescription: normalized,
        language: detectedLanguage,
        department: body.department,
        category: body.category,
        district: body.district,
        ward: body.ward,
        submissionDate: body.submissionDate ?? new Date().toISOString(),
        status: body.status,
        resolutionRemarks: body.resolutionRemarks ?? null,
        citizenFeedback: body.citizenFeedback ?? null,
        reopened: body.reopened,
        clusterId: body.clusterId ?? null,
        isSynthetic: body.isSynthetic,
      },
      authResult.auth.idToken
    );

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "grievance.create",
          resourceType: "grievance",
          resourceId: created.data.grievanceId,
          metadata: {
            source: "api/grievances",
            department: created.data.department,
            district: created.data.district,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort caller-reported audit trail
    }

    const payload: ApiSuccessResponse<{ grievance: GrievanceDoc }> = {
      success: true,
      data: { grievance: created.data },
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

export async function handleGetGrievanceById(
  req: Request,
  grievanceId: string,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    grievancesRepository?: GrievancesRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireActiveUser(req, {
      ...options.rbac,
      allowedRoles: ALL_STAFF_ROLES,
    });
    if (!authResult.ok) return authResult.response;

    const idCheck = FirestoreIdSchema.safeParse(grievanceId);
    if (!idCheck.success) {
      throw new AppError(400, "INVALID_GRIEVANCE_ID", "Invalid grievance ID format.");
    }

    const repo = options.grievancesRepository ?? new GrievancesRepository();
    const doc = await repo.findById(idCheck.data, authResult.auth.idToken);
    if (!doc) {
      throw new AppError(404, "GRIEVANCE_NOT_FOUND", `Grievance '${idCheck.data}' was not found.`);
    }

    const payload: ApiSuccessResponse<{ grievance: GrievanceDoc }> = {
      success: true,
      data: { grievance: doc.data },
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

export async function handleUpdateGrievanceById(
  req: Request,
  grievanceId: string,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    grievancesRepository?: GrievancesRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst", "officer"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const idCheck = FirestoreIdSchema.safeParse(grievanceId);
    if (!idCheck.success) {
      throw new AppError(400, "INVALID_GRIEVANCE_ID", "Invalid grievance ID format.");
    }

    const role = authResult.auth.profile.role;
    const rawBody = await parseJsonBody(
      req,
      role === "officer" ? OfficerUpdateGrievanceSchema : AnalystUpdateGrievanceSchema
    );

    const repo = options.grievancesRepository ?? new GrievancesRepository();
    const existing = await repo.findById(idCheck.data, authResult.auth.idToken);
    if (!existing) {
      throw new AppError(404, "GRIEVANCE_NOT_FOUND", `Grievance '${idCheck.data}' was not found.`);
    }

    const updates = { ...rawBody };
    if (
      updates.status === "reopened" &&
      existing.data.status === "resolved" &&
      updates.reopened === undefined
    ) {
      updates.reopened = existing.data.reopened + 1;
    }

    const updated = await repo.updateGrievance(
      idCheck.data,
      updates,
      authResult.auth.idToken
    );

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: role === "officer" ? "grievance.officer_update" : "grievance.update",
          resourceType: "grievance",
          resourceId: idCheck.data,
          metadata: {
            source: "api/grievances/[id]",
            previousStatus: existing.data.status,
            nextStatus: updated.data.status,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort caller-reported audit trail
    }

    const payload: ApiSuccessResponse<{ grievance: GrievanceDoc }> = {
      success: true,
      data: { grievance: updated.data },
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

export async function handleDeleteGrievanceById(
  req: Request,
  grievanceId: string,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    grievancesRepository?: GrievancesRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const idCheck = FirestoreIdSchema.safeParse(grievanceId);
    if (!idCheck.success) {
      throw new AppError(400, "INVALID_GRIEVANCE_ID", "Invalid grievance ID format.");
    }

    const repo = options.grievancesRepository ?? new GrievancesRepository();
    const deleted = await repo.delete(idCheck.data, authResult.auth.idToken);

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "grievance.delete",
          resourceType: "grievance",
          resourceId: idCheck.data,
          metadata: { source: "api/grievances/[id]" },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort caller-reported audit trail
    }

    const payload: ApiSuccessResponse<{ deleted: true; path: string }> = {
      success: true,
      data: deleted,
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
