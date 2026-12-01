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
  GrievancesRepository,
} from "@/repositories";
import {
  ClusterDocSchema,
  ClusterRiskLevelSchema,
  ClusterStatusSchema,
  FirestoreIdSchema,
  type ClusterDoc,
  type ClusterRiskLevel,
  type GrievanceDoc,
} from "@/schemas";
import type { ApiSuccessResponse } from "@/types";

export interface DuplicatePairSignal {
  grievanceIdA: string;
  grievanceIdB: string;
  department: string;
  district: string;
  category: string;
  similarityScore: number; // 0-1
  signals: string[];
}

export interface DetectedClusterCandidate {
  clusterId: string;
  title: string;
  department: string;
  category: string;
  district: string;
  grievanceIds: string[];
  complaintCount: number;
  recurrenceRate: number;
  growthRate: number;
  riskScore: number;
  riskLevel: ClusterRiskLevel;
  reopenRate: number;
  affectedWards: string[];
  duplicatePairsCount: number;
  isSynthetic: boolean;
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "have",
  "has",
  "are",
  "was",
  "were",
  "been",
  "not",
  "hai",
  "hain",
  "mein",
  "me",
  "se",
  "ko",
  "ka",
  "ki",
  "ke",
  "par",
  "aur",
  "bhi",
  "original",
  "hindi",
  "hinglish",
]);

export function tokenizeText(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return new Set(cleaned);
}

export function jaccardTokenSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function computePairwiseDuplicateSignals(
  grievances: readonly Pick<
    GrievanceDoc,
    | "grievanceId"
    | "department"
    | "category"
    | "district"
    | "ward"
    | "originalDescription"
    | "normalizedDescription"
    | "submissionDate"
  >[],
  options: { threshold?: number; maxWindowDays?: number } = {}
): DuplicatePairSignal[] {
  const threshold = options.threshold ?? 0.5;
  const maxWindowMs = (options.maxWindowDays ?? 45) * 24 * 60 * 60 * 1000;
  const tokensMap = new Map<string, Set<string>>();

  for (const g of grievances) {
    tokensMap.set(
      g.grievanceId,
      tokenizeText(`${g.originalDescription} ${g.normalizedDescription}`)
    );
  }

  const pairs: DuplicatePairSignal[] = [];

  for (let i = 0; i < grievances.length; i += 1) {
    const a = grievances[i];
    const tA = Date.parse(a.submissionDate);
    for (let j = i + 1; j < grievances.length; j += 1) {
      const b = grievances[j];
      if (a.department.toLowerCase() !== b.department.toLowerCase()) continue;
      if (a.district.toLowerCase() !== b.district.toLowerCase()) continue;

      const tB = Date.parse(b.submissionDate);
      const diffMs =
        Number.isFinite(tA) && Number.isFinite(tB) ? Math.abs(tA - tB) : 0;
      if (diffMs > maxWindowMs) continue;

      const signals: string[] = ["Same department & district"];
      let score = 0.15;

      if (a.category.toLowerCase() === b.category.toLowerCase()) {
        score += 0.25;
        signals.push("Same issue category");
      }

      if (a.ward.toLowerCase() === b.ward.toLowerCase()) {
        score += 0.25;
        signals.push(`Same ward (${a.ward})`);
      }

      if (diffMs <= 7 * 24 * 60 * 60 * 1000) {
        score += 0.12;
        signals.push("Submitted within 7 days");
      } else if (diffMs <= 14 * 24 * 60 * 60 * 1000) {
        score += 0.06;
        signals.push("Submitted within 14 days");
      }

      const sim = jaccardTokenSimilarity(
        tokensMap.get(a.grievanceId) ?? new Set(),
        tokensMap.get(b.grievanceId) ?? new Set()
      );
      if (sim > 0) {
        score += Math.min(0.35, sim * 0.65);
        if (sim >= 0.2) {
          signals.push(`Description token overlap (${Math.round(sim * 100)}%)`);
        }
      }

      const clamped = Math.min(1, Number(score.toFixed(2)));
      if (clamped >= threshold) {
        pairs.push({
          grievanceIdA: a.grievanceId,
          grievanceIdB: b.grievanceId,
          department: a.department,
          district: a.district,
          category: a.category,
          similarityScore: clamped,
          signals,
        });
      }
    }
  }

  return pairs.sort((x, y) => y.similarityScore - x.similarityScore);
}

function stableSlug(value: string, maxLen = 10): string {
  const s = value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, maxLen);
  return s || "GEN";
}

function shortHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase().slice(0, 5).padStart(5, "0");
}

export function riskLevelFromScore(score: number): ClusterRiskLevel {
  if (score >= 75) return "critical";
  if (score >= 55) return "high";
  if (score >= 35) return "medium";
  return "low";
}

export function detectClustersFromGrievances(
  grievances: readonly GrievanceDoc[],
  options: { minGroupSize?: number; referenceTimeMs?: number } = {}
): {
  clusters: DetectedClusterCandidate[];
  duplicatePairs: DuplicatePairSignal[];
} {
  const minGroupSize = options.minGroupSize ?? 2;
  const duplicatePairs = computePairwiseDuplicateSignals(grievances);
  const duplicateIds = new Set<string>();
  for (const p of duplicatePairs) {
    duplicateIds.add(p.grievanceIdA);
    duplicateIds.add(p.grievanceIdB);
  }

  const groups = new Map<string, GrievanceDoc[]>();
  for (const g of grievances) {
    const key = `${g.department.trim().toLowerCase()}||${g.category.trim().toLowerCase()}||${g.district.trim().toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(g);
    groups.set(key, list);
  }

  const maxDateMs =
    options.referenceTimeMs ??
    Math.max(
      ...grievances.map((g) => {
        const parsed = Date.parse(g.submissionDate);
        return Number.isFinite(parsed) ? parsed : 0;
      }),
      Date.now()
    );
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

  const clusters: DetectedClusterCandidate[] = [];

  for (const [key, group] of groups.entries()) {
    const hasReopened = group.some((g) => g.reopened > 0 || g.status === "reopened");
    if (group.length < minGroupSize && !hasReopened) {
      continue;
    }

    const head = group[0];
    const grievanceIds = group.slice(0, 200).map((g) => g.grievanceId);
    const complaintCount = group.length;
    const recurringMembers = group.filter(
      (g) =>
        g.reopened > 0 ||
        g.status === "reopened" ||
        duplicateIds.has(g.grievanceId) ||
        group.filter((other) => other.ward.toLowerCase() === g.ward.toLowerCase()).length >= 2
    );

    const recurrenceRate = Number(
      Math.min(1, recurringMembers.length / complaintCount).toFixed(2)
    );
    const reopenedMembers = group.filter((g) => g.reopened > 0 || g.status === "reopened");
    const reopenRate = Number(
      Math.min(1, reopenedMembers.length / complaintCount).toFixed(2)
    );

    const recentCount = group.filter((g) => {
      const ms = Date.parse(g.submissionDate);
      return Number.isFinite(ms) && maxDateMs - ms <= fourteenDaysMs;
    }).length;
    const priorCount = group.length - recentCount;

    let growthRate = 0;
    if (priorCount > 0) {
      growthRate = Math.round(((recentCount - priorCount) / priorCount) * 100);
    } else if (recentCount >= 2) {
      growthRate = recentCount * 15;
    }
    growthRate = Math.max(-100, Math.min(1000, growthRate));

    const pairCount = duplicatePairs.filter(
      (p) =>
        grievanceIds.includes(p.grievanceIdA) && grievanceIds.includes(p.grievanceIdB)
    ).length;

    const volumeComponent = Math.min(35, complaintCount * 7);
    const recurrenceComponent = recurrenceRate * 35;
    const reopenComponent = reopenRate * 20;
    const growthComponent = growthRate > 0 ? Math.min(10, growthRate / 10) : 0;
    const riskScore = Math.min(
      100,
      Math.round(volumeComponent + recurrenceComponent + reopenComponent + growthComponent)
    );
    const riskLevel = riskLevelFromScore(riskScore);

    const clusterId = `CLU-${stableSlug(head.district, 4)}-${stableSlug(head.department, 4)}-${shortHash(key)}`;
    const affectedWards = Array.from(new Set(group.map((g) => g.ward)));

    clusters.push({
      clusterId,
      title: `${head.category} — ${head.district} (${affectedWards.slice(0, 2).join(", ")})`.slice(0, 240),
      department: head.department,
      category: head.category,
      district: head.district,
      grievanceIds,
      complaintCount,
      recurrenceRate,
      growthRate,
      riskScore,
      riskLevel,
      reopenRate,
      affectedWards,
      duplicatePairsCount: pairCount,
      isSynthetic: group.every((g) => g.isSynthetic),
    });
  }

  clusters.sort((a, b) => b.riskScore - a.riskScore || b.complaintCount - a.complaintCount);
  return { clusters, duplicatePairs };
}

const ListClustersQuerySchema = z
  .object({
    department: z.string().trim().max(120).optional(),
    district: z.string().trim().max(80).optional(),
    riskLevel: ClusterRiskLevelSchema.optional(),
    status: ClusterStatusSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const CreateClusterBodySchema = ClusterDocSchema.omit({
  createdAt: true,
  updatedAt: true,
})
  .partial({ clusterId: true, status: true, isSynthetic: true })
  .strict();

const UpdateClusterBodySchema = ClusterDocSchema.pick({
  title: true,
  grievanceIds: true,
  complaintCount: true,
  recurrenceRate: true,
  growthRate: true,
  riskScore: true,
  riskLevel: true,
  status: true,
})
  .partial()
  .strict()
  .refine((d) => Object.keys(d).length > 0, {
    message: "At least one updatable cluster field must be provided.",
  });

const DetectPatternsBodySchema = z
  .object({
    persist: z.boolean().default(true),
    linkGrievances: z.boolean().default(true),
    minGroupSize: z.number().int().min(1).max(20).default(2),
  })
  .strict();

export async function handleListClusters(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    clustersRepository?: ClustersRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireActiveUser(req, {
      ...options.rbac,
      allowedRoles: ALL_STAFF_ROLES,
    });
    if (!authResult.ok) return authResult.response;

    const query = parseSearchParams(req.url, ListClustersQuerySchema);
    const repo = options.clustersRepository ?? new ClustersRepository();
    const res = await repo.listBounded(query, authResult.auth.idToken);

    const clusters = res.items
      .map((item) => item.data)
      .sort((a, b) => b.riskScore - a.riskScore || b.complaintCount - a.complaintCount);

    const payload: ApiSuccessResponse<{ clusters: ClusterDoc[] }> = {
      success: true,
      data: { clusters },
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

export async function handleCreateCluster(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    clustersRepository?: ClustersRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const body = await parseJsonBody(req, CreateClusterBodySchema);
    const clusterId =
      body.clusterId ??
      `CLU-${stableSlug(body.district, 4)}-${stableSlug(body.department, 4)}-${Date.now().toString(36).toUpperCase()}`;

    const repo = options.clustersRepository ?? new ClustersRepository();
    const created = await repo.createCluster(
      {
        clusterId,
        title: body.title,
        department: body.department,
        category: body.category,
        district: body.district,
        grievanceIds: body.grievanceIds,
        complaintCount: body.complaintCount,
        recurrenceRate: body.recurrenceRate,
        growthRate: body.growthRate,
        riskScore: body.riskScore,
        riskLevel: body.riskLevel,
        status: body.status ?? "active",
        isSynthetic: body.isSynthetic ?? false,
      },
      authResult.auth.idToken
    );

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "cluster.create",
          resourceType: "cluster",
          resourceId: created.data.clusterId,
          metadata: {
            source: "api/clusters",
            clusterId: created.data.clusterId,
            department: created.data.department,
            district: created.data.district,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort audit log
    }

    const payload: ApiSuccessResponse<{ cluster: ClusterDoc }> = {
      success: true,
      data: { cluster: created.data },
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

export async function handleUpdateClusterById(
  req: Request,
  clusterId: string,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    clustersRepository?: ClustersRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const idCheck = FirestoreIdSchema.safeParse(clusterId);
    if (!idCheck.success) {
      throw new AppError(400, "INVALID_CLUSTER_ID", "Invalid cluster ID format.");
    }

    const body = await parseJsonBody(req, UpdateClusterBodySchema);
    const repo = options.clustersRepository ?? new ClustersRepository();
    const updated = await repo.updateCluster(idCheck.data, body, authResult.auth.idToken);

    try {
      const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "cluster.update",
          resourceType: "cluster",
          resourceId: idCheck.data,
          metadata: {
            source: "api/clusters/[id]",
            clusterId: idCheck.data,
            nextStatus: updated.data.status,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort audit log
    }

    const payload: ApiSuccessResponse<{ cluster: ClusterDoc }> = {
      success: true,
      data: { cluster: updated.data },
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

export async function handleDetectPatternsAndDuplicates(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    grievancesRepository?: GrievancesRepository;
    clustersRepository?: ClustersRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    let body: z.infer<typeof DetectPatternsBodySchema> = {
      persist: true,
      linkGrievances: true,
      minGroupSize: 2,
    };
    const cloned = req.clone();
    if ((await cloned.text()).trim().length > 0) {
      body = await parseJsonBody(req, DetectPatternsBodySchema);
    }

    const grievancesRepo = options.grievancesRepository ?? new GrievancesRepository();
    const clustersRepo = options.clustersRepository ?? new ClustersRepository();
    const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();

    const grievancesRes = await grievancesRepo.listFiltered(
      { limit: 250 },
      authResult.auth.idToken
    );
    const grievances = grievancesRes.items.map((r) => r.data);

    const detection = detectClustersFromGrievances(grievances, {
      minGroupSize: body.minGroupSize,
    });

    const persistedClusters: ClusterDoc[] = [];
    const linkedGrievanceIds: string[] = [];

    if (body.persist) {
      for (const candidate of detection.clusters) {
        const existing = await clustersRepo.findById(
          candidate.clusterId,
          authResult.auth.idToken
        );

        let saved: ClusterDoc;
        if (existing) {
          if (existing.data.status === "resolved" && authResult.auth.profile.role !== "admin") {
            saved = existing.data;
          } else {
            const mergedIds = Array.from(
              new Set([...existing.data.grievanceIds, ...candidate.grievanceIds])
            ).slice(0, 200);
            const updated = await clustersRepo.updateCluster(
              candidate.clusterId,
              {
                title: candidate.title,
                grievanceIds: mergedIds,
                complaintCount: Math.max(mergedIds.length, candidate.complaintCount),
                recurrenceRate: candidate.recurrenceRate,
                growthRate: candidate.growthRate,
                riskScore: candidate.riskScore,
                riskLevel: candidate.riskLevel,
              },
              authResult.auth.idToken
            );
            saved = updated.data;
          }
        } else {
          const created = await clustersRepo.createCluster(
            {
              clusterId: candidate.clusterId,
              title: candidate.title,
              department: candidate.department,
              category: candidate.category,
              district: candidate.district,
              grievanceIds: candidate.grievanceIds,
              complaintCount: candidate.complaintCount,
              recurrenceRate: candidate.recurrenceRate,
              growthRate: candidate.growthRate,
              riskScore: candidate.riskScore,
              riskLevel: candidate.riskLevel,
              status: "active",
              isSynthetic: candidate.isSynthetic,
            },
            authResult.auth.idToken
          );
          saved = created.data;
        }
        persistedClusters.push(saved);

        try {
          await auditRepo.recordAction(
            {
              logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
              actorUid: authResult.auth.user.uid,
              action: existing ? "cluster.update" : "cluster.create",
              resourceType: "cluster",
              resourceId: saved.clusterId,
              metadata: {
                source: "api/intelligence/detect",
                clusterId: saved.clusterId,
                count: saved.complaintCount,
              },
            },
            authResult.auth.idToken
          );
        } catch {
          // Best-effort audit
        }

        if (body.linkGrievances) {
          for (const gId of candidate.grievanceIds) {
            const target = grievances.find((g) => g.grievanceId === gId);
            if (target && !target.clusterId) {
              try {
                await grievancesRepo.updateGrievance(
                  gId,
                  { clusterId: saved.clusterId },
                  authResult.auth.idToken
                );
                linkedGrievanceIds.push(gId);
              } catch {
                // Skip individual link failures gracefully
              }
            }
          }
        }
      }
    }

    const payload: ApiSuccessResponse<{
      analyzedGrievances: number;
      detectedClusters: DetectedClusterCandidate[];
      duplicatePairs: DuplicatePairSignal[];
      persistedClusters: ClusterDoc[];
      linkedGrievanceIds: string[];
      engine: "deterministic_multi_signal";
    }> = {
      success: true,
      data: {
        analyzedGrievances: grievances.length,
        detectedClusters: detection.clusters,
        duplicatePairs: detection.duplicatePairs,
        persistedClusters,
        linkedGrievanceIds,
        engine: "deterministic_multi_signal",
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
