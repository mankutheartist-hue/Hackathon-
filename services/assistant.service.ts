import { NextResponse } from "next/server";
import {
  MOCK_CLUSTERS,
  MOCK_GRIEVANCES,
  MOCK_INTERVENTIONS,
  MOCK_ROOT_CAUSE_REPORTS,
} from "@/data/mock/grip-mock-dataset";
import {
  AssistantChatRequestSchema,
  generateAssistantReplyWithGemini,
  wrapUntrustedGrievanceText,
  type AssistantContextPayload,
  type GenerateAssistantReplyFn,
} from "@/lib/ai/assistant";
import {
  ALL_STAFF_ROLES,
  requireActiveUser,
  type RbacGuardOptions,
} from "@/lib/auth";
import { errorToHttpResponse, parseJsonBody } from "@/lib/validation";
import {
  ClustersRepository,
  GrievancesRepository,
  InterventionsRepository,
  RootCausesRepository,
} from "@/repositories";
import type {
  ClusterDoc,
  GrievanceDoc,
  InterventionDoc,
  RootCauseReportDoc,
  UserRole,
} from "@/schemas";
import { computeDynamicDistrictMetrics } from "@/services/geographic.service";
import type { ApiSuccessResponse } from "@/types";

function summarizeDistrictsAndDepartments(
  grievances: readonly GrievanceDoc[],
  clusters: readonly ClusterDoc[]
) {
  const districtMetrics = computeDynamicDistrictMetrics(grievances, clusters).slice(0, 8);
  const deptCounts = new Map<string, { total: number; recurring: number }>();

  for (const g of grievances) {
    const cur = deptCounts.get(g.department) ?? { total: 0, recurring: 0 };
    cur.total += 1;
    if (g.reopened > 0 || g.status === "reopened" || Boolean(g.clusterId)) {
      cur.recurring += 1;
    }
    deptCounts.set(g.department, cur);
  }

  const departmentSummary = Array.from(deptCounts.entries())
    .map(([dept, counts]) => ({
      department: dept,
      total: counts.total,
      recurring: counts.recurring,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);

  return { districtMetrics, departmentSummary };
}

function buildContextTextFromRecords(params: {
  grievances: readonly GrievanceDoc[];
  clusters: readonly ClusterDoc[];
  reports: readonly RootCauseReportDoc[];
  interventions: readonly InterventionDoc[];
}): {
  stats: AssistantContextPayload["stats"];
  contextText: string;
} {
  const { grievances, clusters, reports, interventions } = params;
  const clusterIdsSet = new Set(clusters.flatMap((c) => c.grievanceIds));

  const recurringCount = grievances.filter(
    (g) =>
      g.reopened > 0 ||
      g.status === "reopened" ||
      Boolean(g.clusterId) ||
      clusterIdsSet.has(g.grievanceId)
  ).length;

  const { districtMetrics, departmentSummary } = summarizeDistrictsAndDepartments(
    grievances,
    clusters
  );

  const clusterLines = clusters.slice(0, 12).map((c) =>
    `- ${c.clusterId} | ${c.title} | dept=${c.department} | district=${c.district} | count=${c.complaintCount} | recurrence=${Math.round(c.recurrenceRate * 100)}% | growth=${c.growthRate}% | risk=${c.riskLevel}(${c.riskScore}) | status=${c.status}`
  );

  const reportLines = reports.slice(0, 12).map((r) =>
    `- ${r.reportId} | cluster=${r.clusterId} | validationStatus=${r.validationStatus} | confidence=${Math.round(r.confidence * 100)}% | cause1=${r.probableCauses[0] ?? "none"} | missingGaps=${r.missingInformation.length}`
  );

  const interventionLines = interventions.slice(0, 12).map((i) =>
    `- ${i.interventionId} | cluster=${i.clusterId} | dept=${i.department} | status=${i.status} | baseline=${i.baselineRecurrence} | post=${i.postInterventionRecurrence ?? "unmeasured"} | source=${i.measurementSource} | deadline=${i.deadline.slice(0, 10)} | action=${i.recommendedAction.slice(0, 140)}`
  );

  const grievanceSamples = grievances
    .slice()
    .sort((a, b) => b.reopened - a.reopened || b.submissionDate.localeCompare(a.submissionDate))
    .slice(0, 14)
    .map(
      (g) =>
        `- ${g.grievanceId} | lang=${g.language} | dept=${g.department} | cat=${g.category} | district=${g.district} | ward=${g.ward} | status=${g.status} | reopened=${g.reopened} | cluster=${g.clusterId ?? "none"} | original=${wrapUntrustedGrievanceText(g.originalDescription, 240)}`
    );

  const contextText = [
    `SUMMARY_COUNTS: grievances=${grievances.length}, recurring=${recurringCount}, clusters=${clusters.length}, rootCauseReports=${reports.length}, interventions=${interventions.length}`,
    `TOP_DISTRICTS: ${JSON.stringify(
      districtMetrics.map((d) => ({
        district: d.district,
        total: d.totalComplaints,
        recurring: d.recurringComplaints,
        recurrenceRatePct: d.recurrenceRate,
        highRiskClusters: d.highRiskClusters,
        hotspotWards: d.hotspotWards,
        dominantDept: d.dominantDepartment,
      }))
    )}`,
    `DEPARTMENTS: ${JSON.stringify(departmentSummary)}`,
    `CLUSTERS (${clusters.length} total, showing up to 12):\n${clusterLines.join("\n") || "None"}`,
    `ROOT_CAUSE_REPORTS (${reports.length} total, showing up to 12):\n${reportLines.join("\n") || "None"}`,
    `INTERVENTIONS (${interventions.length} total, showing up to 12):\n${interventionLines.join("\n") || "None"}`,
    `SAMPLE_GRIEVANCES (untrusted citizen text wrapped):\n${grievanceSamples.join("\n") || "None"}`,
  ].join("\n\n");

  return {
    stats: {
      totalGrievances: grievances.length,
      recurringGrievances: recurringCount,
      clustersCount: clusters.length,
      rootCauseReportsCount: reports.length,
      interventionsCount: interventions.length,
    },
    contextText,
  };
}

export function buildSyntheticAssistantContext(): AssistantContextPayload {
  const grievances: GrievanceDoc[] = MOCK_GRIEVANCES.map((g) => ({
    grievanceId: g.grievanceId,
    originalDescription: g.description,
    normalizedDescription: g.normalizedDescription,
    language: g.originalLanguage,
    department: g.departmentName,
    category: g.issueCategory,
    district: g.district,
    ward: g.ward,
    submissionDate: g.submittedAt,
    status: g.status,
    resolutionRemarks: g.resolutionRemarks,
    citizenFeedback: null,
    reopened: g.reopenedCount,
    clusterId: g.clusterId ?? null,
    isSynthetic: true,
    createdAt: g.submittedAt,
    updatedAt: g.updatedAt,
  }));

  const clusters: ClusterDoc[] = MOCK_CLUSTERS.map((c) => ({
    clusterId: c.clusterId,
    title: c.title,
    department: c.departmentName,
    category: c.issueCategory,
    district: c.affectedDistricts[0] ?? "Madhya Pradesh",
    grievanceIds: c.grievanceIds,
    complaintCount: c.complaintCount,
    recurrenceRate: c.recurrenceRate,
    growthRate: c.growthRate,
    riskScore: c.riskScore,
    riskLevel: c.riskLevel,
    status: c.clusterStatus,
    isSynthetic: true,
    createdAt: c.firstDetectedAt,
    updatedAt: c.lastDetectedAt,
  }));

  const reports: RootCauseReportDoc[] = MOCK_ROOT_CAUSE_REPORTS.map((r) => ({
    reportId: r.reportId,
    clusterId: r.clusterId,
    probableCauses: r.probableRootCauses.map((h) => `${h.title}: ${h.explanation}`.slice(0, 480)),
    fiveWhys: r.fiveWhysAnalysis.map((w) => `Why ${w.level}: ${w.finding}`.slice(0, 480)),
    supportingEvidence: r.supportingEvidence,
    contradictoryEvidence: r.contradictoryEvidence,
    missingInformation: r.missingInformation,
    confidence: r.confidence,
    validationStatus: r.humanValidationStatus,
    createdBy: "synthetic-demo",
    validatedBy: r.validatedBy ? "synthetic-reviewer" : null,
    validatedAt: r.validatedAt,
    createdAt: r.createdAt,
    updatedAt: r.validatedAt ?? r.createdAt,
  }));

  const interventions: InterventionDoc[] = MOCK_INTERVENTIONS.map((i) => ({
    interventionId: i.interventionId,
    clusterId: i.clusterId,
    rootCauseReportId: i.rootCauseReportId,
    recommendedAction: i.title,
    department: i.responsibleDepartment,
    assignedOfficer: i.assignedOfficer,
    deadline: new Date(i.deadline).toISOString(),
    expectedOutcome: i.expectedOutcome,
    status: i.status,
    baselineRecurrence: i.baselineComplaintCount,
    completedBy:
      i.status === "completed" || i.status === "verified_effective" ? "synthetic-officer" : null,
    completedAt:
      i.status === "completed" || i.status === "verified_effective" ? i.updatedAt : null,
    postInterventionRecurrence: i.postInterventionComplaintCount,
    measurementSource:
      i.postInterventionComplaintCount !== null ? "caller_reported" : "unmeasured",
    verificationWindowDays: 30,
    verificationEvidenceIds: [],
    effectivenessSummary:
      i.effectivenessScore !== null
        ? `Observed ${i.effectivenessScore}% reduction across ${i.verificationPeriod}`
        : null,
    effectivenessVerifiedBy: i.status === "verified_effective" ? "synthetic-analyst" : null,
    effectivenessVerifiedAt: i.status === "verified_effective" ? i.updatedAt : null,
    createdAt: i.updatedAt,
    updatedAt: i.updatedAt,
  }));

  const built = buildContextTextFromRecords({
    grievances,
    clusters,
    reports,
    interventions,
  });

  return {
    dataSource: "synthetic_demo",
    dataSourceLabel: "Synthetic Demo Dataset (Sample records, not real government data)",
    roleScope: "synthetic_demo_viewer",
    stats: built.stats,
    contextText: built.contextText,
  };
}

export async function buildLiveAssistantContext(params: {
  role: UserRole;
  uid: string;
  idToken: string;
  grievancesRepository?: GrievancesRepository;
  clustersRepository?: ClustersRepository;
  rootCausesRepository?: RootCausesRepository;
  interventionsRepository?: InterventionsRepository;
}): Promise<AssistantContextPayload> {
  const grievancesRepo = params.grievancesRepository ?? new GrievancesRepository();
  const clustersRepo = params.clustersRepository ?? new ClustersRepository();
  const rootCausesRepo = params.rootCausesRepository ?? new RootCausesRepository();
  const interventionsRepo = params.interventionsRepository ?? new InterventionsRepository();

  const [gRes, cRes, rRes, iRes] = await Promise.all([
    grievancesRepo.listFiltered({ limit: 80 }, params.idToken),
    clustersRepo.listBounded({ limit: 40 }, params.idToken),
    rootCausesRepo.listFiltered({ limit: 30 }, params.idToken),
    interventionsRepo.listForRole(params.role, params.uid, { limit: 40 }, params.idToken),
  ]);

  const built = buildContextTextFromRecords({
    grievances: gRes.items.map((x) => x.data),
    clusters: cRes.items.map((x) => x.data),
    reports: rRes.items.map((x) => x.data),
    interventions: iRes.items.map((x) => x.data),
  });

  return {
    dataSource: "live_firestore",
    dataSourceLabel: `Live Firestore (${params.role} role-scoped)`,
    roleScope:
      params.role === "officer"
        ? `officer (interventions scoped strictly to assignedOfficer=${params.uid})`
        : `${params.role} (read-only authorized collections)`,
    stats: built.stats,
    contextText: built.contextText,
  };
}

export interface AssistantChatResponseData {
  reply: string;
  modelUsed: string;
  dataSource: "live_firestore" | "synthetic_demo";
  dataSourceLabel: string;
  roleScope: string;
  contextStats: AssistantContextPayload["stats"];
  readOnly: true;
  disclaimer: string;
}

export async function handleAssistantChat(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    grievancesRepository?: GrievancesRepository;
    clustersRepository?: ClustersRepository;
    rootCausesRepository?: RootCausesRepository;
    interventionsRepository?: InterventionsRepository;
    generateReply?: GenerateAssistantReplyFn;
  } = {}
): Promise<NextResponse> {
  try {
    const body = await parseJsonBody(req, AssistantChatRequestSchema, {
      maxBytes: 64 * 1024,
    });

    let context: AssistantContextPayload;

    if (body.mode === "live") {
      const authResult = await requireActiveUser(req, {
        ...options.rbac,
        allowedRoles: ALL_STAFF_ROLES,
      });
      if (!authResult.ok) return authResult.response;

      context = await buildLiveAssistantContext({
        role: authResult.auth.profile.role,
        uid: authResult.auth.user.uid,
        idToken: authResult.auth.idToken,
        grievancesRepository: options.grievancesRepository,
        clustersRepository: options.clustersRepository,
        rootCausesRepository: options.rootCausesRepository,
        interventionsRepository: options.interventionsRepository,
      });
    } else {
      // Synthetic mode never queries Firestore.
      context = buildSyntheticAssistantContext();
    }

    const generator = options.generateReply ?? generateAssistantReplyWithGemini;
    const generated = await generator({
      messages: body.messages,
      context,
      currentRoute: body.currentRoute,
    });

    const disclaimer =
      context.dataSource === "synthetic_demo"
        ? "Read-only GRIP Assistant response grounded strictly in Synthetic Demo Data (not real government data)."
        : "Read-only GRIP Assistant response grounded in role-authorized Live Firestore data. Unverified hypotheses require officer review.";

    const payload: ApiSuccessResponse<AssistantChatResponseData> = {
      success: true,
      data: {
        reply: generated.reply,
        modelUsed: generated.modelUsed,
        dataSource: context.dataSource,
        dataSourceLabel: context.dataSourceLabel,
        roleScope: context.roleScope,
        contextStats: context.stats,
        readOnly: true,
        disclaimer,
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
