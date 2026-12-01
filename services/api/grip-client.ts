import {
  DISTRICT_REGION_META,
  MOCK_CLUSTERS,
  MOCK_GRIEVANCES,
  MOCK_INTERVENTIONS,
  MOCK_ROOT_CAUSE_REPORTS,
  MOCK_TREND_SERIES,
} from "@/data/mock/grip-mock-dataset";
import type {
  ClusterDoc,
  GrievanceDoc,
  ImportJobDoc,
  InterventionDoc,
  RootCauseReportDoc,
  RootCauseValidationStatus,
  UserDoc,
  UserRole,
  UserStatus,
} from "@/schemas";
import type {
  ClusterRecord,
  DashboardSummaryData,
  DepartmentStat,
  DistrictMetric,
  GrievanceRecord,
  HumanValidationStatus,
  InterventionRecord,
  InterventionStatus,
  RootCauseReport,
  TrendDataPoint,
} from "@/types/frontend";

export interface BackendHealthPayload {
  status: "ok" | "degraded";
  service: string;
  version: string;
  timestamp: string;
  firebase: {
    configured: boolean;
    projectId: string | null;
    databaseIdConfigured: boolean;
    authDomainConfigured: boolean;
    accessMode: string;
  };
  environment: {
    nodeEnv: string;
    geminiConfigured: boolean;
    appUrlConfigured: boolean;
  };
  checks: {
    firebaseConfig: string;
    authVerifier: string;
    firestore: string;
  };
}

export interface ApiCallResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  code?: string;
}

async function apiRequest<T>(
  url: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    idToken: string;
    body?: unknown;
  }
): Promise<ApiCallResult<T>> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.idToken}`,
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });

  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: T;
    error?: { message?: string; code?: string };
  };

  if (!res.ok || !json.success) {
    return {
      ok: false,
      status: res.status,
      error: json.error?.message ?? `Request failed (${res.status})`,
      code: json.error?.code,
    };
  }

  return {
    ok: true,
    status: res.status,
    data: json.data,
  };
}

export function grievanceRecordToDoc(g: GrievanceRecord): GrievanceDoc {
  return {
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
    isSynthetic: g.isSynthetic,
    createdAt: g.submittedAt,
    updatedAt: g.updatedAt,
  };
}

export function clusterRecordToDoc(c: ClusterRecord): ClusterDoc {
  return {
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
    isSynthetic: c.isSynthetic,
    createdAt: c.firstDetectedAt,
    updatedAt: c.lastDetectedAt,
  };
}

export function computeLiveDistrictMetrics(
  grievances: readonly GrievanceDoc[],
  clusters: readonly ClusterDoc[]
): Array<
  Omit<DistrictMetric, "isSynthetic"> & {
    isSynthetic: boolean;
    departmentBreakdown: Array<{ department: string; count: number }>;
    linkedClusterIds: string[];
  }
> {
  const districtNames = Array.from(
    new Set([
      ...grievances.map((g) => g.district),
      ...clusters.map((c) => c.district),
    ])
  );

  return districtNames
    .map((district) => {
      const rows = grievances.filter(
        (g) => g.district.toLowerCase() === district.toLowerCase()
      );
      const relatedClusters = clusters.filter(
        (c) => c.district.toLowerCase() === district.toLowerCase()
      );
      const clusterIds = new Set(relatedClusters.flatMap((c) => c.grievanceIds));

      const wardCounts = new Map<string, number>();
      const deptCounts = new Map<string, number>();
      const catCounts = new Map<string, number>();

      for (const r of rows) {
        wardCounts.set(r.ward, (wardCounts.get(r.ward) ?? 0) + 1);
        deptCounts.set(r.department, (deptCounts.get(r.department) ?? 0) + 1);
        catCounts.set(r.category, (catCounts.get(r.category) ?? 0) + 1);
      }

      const recurringRows = rows.filter(
        (r) =>
          r.reopened > 0 ||
          r.status === "reopened" ||
          Boolean(r.clusterId) ||
          clusterIds.has(r.grievanceId) ||
          (wardCounts.get(r.ward) ?? 0) >= 2
      );

      const highRiskClusters = relatedClusters.filter(
        (c) => c.riskLevel === "critical" || c.riskLevel === "high"
      ).length;

      const departmentBreakdown = Array.from(deptCounts.entries())
        .map(([department, count]) => ({ department, count }))
        .sort((a, b) => b.count - a.count);

      const regionMeta = DISTRICT_REGION_META[district] ?? {
        division: district,
        regionZone: "Central" as const,
      };

      const clusterGrowthAvg =
        relatedClusters.length > 0
          ? Math.round(
              relatedClusters.reduce((sum, c) => sum + c.growthRate, 0) /
                relatedClusters.length
            )
          : 0;

      const recurringWards = new Set(recurringRows.map((r) => r.ward));

      return {
        district,
        division: regionMeta.division,
        regionZone: regionMeta.regionZone,
        totalComplaints: rows.length,
        recurringComplaints: recurringRows.length,
        recurrenceRate:
          rows.length > 0
            ? Math.round((recurringRows.length / rows.length) * 100)
            : 0,
        highRiskClusters,
        dominantDepartment:
          departmentBreakdown[0]?.department ??
          relatedClusters[0]?.department ??
          "Multiple Departments",
        dominantCategory:
          Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
          relatedClusters[0]?.category ??
          "General Public Service",
        departmentBreakdown,
        hotspotWards: Array.from(wardCounts.entries())
          .filter(([ward, count]) => count >= 2 || recurringWards.has(ward))
          .sort((a, b) => b[1] - a[1])
          .map(([w]) => w)
          .slice(0, 6),
        monthOverMonthDelta: clusterGrowthAvg,
        linkedClusterIds: relatedClusters.map((c) => c.clusterId),
        isSynthetic: rows.length > 0 && rows.every((r) => r.isSynthetic),
      };
    })
    .sort(
      (a, b) =>
        b.recurringComplaints - a.recurringComplaints ||
        b.totalComplaints - a.totalComplaints
    );
}

function isInterventionOverdue(deadlineIso: string, status: string): boolean {
  if (status === "completed" || status === "verified_effective") return false;
  const ms = Date.parse(deadlineIso);
  return Number.isFinite(ms) && ms < Date.now();
}

export function computeLiveDashboardMetrics(
  grievances: readonly GrievanceDoc[],
  clusters: readonly ClusterDoc[],
  interventions: readonly InterventionDoc[]
): {
  totalGrievances: number;
  recurringGrievances: number;
  recurrenceSharePercent: number;
  clusterComplaintTotal: number;
  highRiskClusters: number;
  pendingInterventions: number;
  overdueInterventions: number;
  verifiedEffectiveCount: number;
  departmentStats: DepartmentStat[];
  trends: TrendDataPoint[];
  topDistricts: ReturnType<typeof computeLiveDistrictMetrics>;
  recentClusters: ClusterDoc[];
} {
  const clusterIds = new Set(clusters.flatMap((c) => c.grievanceIds));
  const recurringGrievances = grievances.filter(
    (g) =>
      g.reopened > 0 ||
      g.status === "reopened" ||
      Boolean(g.clusterId) ||
      clusterIds.has(g.grievanceId)
  ).length;

  const deptMap = new Map<string, DepartmentStat>();
  for (const g of grievances) {
    const key = g.department;
    const entry = deptMap.get(key) ?? {
      departmentId: key,
      departmentName: key,
      totalComplaints: 0,
      recurringComplaints: 0,
      recurrenceRate: 0,
      activeClusters: 0,
    };
    entry.totalComplaints += 1;
    if (
      g.reopened > 0 ||
      g.status === "reopened" ||
      Boolean(g.clusterId) ||
      clusterIds.has(g.grievanceId)
    ) {
      entry.recurringComplaints += 1;
    }
    deptMap.set(key, entry);
  }
  for (const c of clusters) {
    const entry = deptMap.get(c.department);
    if (entry && c.status !== "resolved") {
      entry.activeClusters += 1;
    }
  }
  const departmentStats = Array.from(deptMap.values())
    .map((d) => ({
      ...d,
      recurrenceRate:
        d.totalComplaints > 0
          ? Math.round((d.recurringComplaints / d.totalComplaints) * 100)
          : 0,
    }))
    .sort((a, b) => b.totalComplaints - a.totalComplaints);

  // Build chronological date-bucket trends from actual grievance submission dates
  const periodMap = new Map<string, TrendDataPoint>();
  const sortedByDate = [...grievances].sort((a, b) =>
    a.submissionDate.localeCompare(b.submissionDate)
  );
  for (const g of sortedByDate) {
    const period = g.submissionDate.slice(0, 10);
    const point = periodMap.get(period) ?? {
      period,
      totalComplaints: 0,
      recurringComplaints: 0,
      resolvedComplaints: 0,
    };
    point.totalComplaints += 1;
    if (
      g.reopened > 0 ||
      g.status === "reopened" ||
      Boolean(g.clusterId) ||
      clusterIds.has(g.grievanceId)
    ) {
      point.recurringComplaints += 1;
    }
    if (g.status === "resolved") {
      point.resolvedComplaints += 1;
    }
    periodMap.set(period, point);
  }

  return {
    totalGrievances: grievances.length,
    recurringGrievances,
    recurrenceSharePercent:
      grievances.length > 0
        ? Math.round((recurringGrievances / grievances.length) * 100)
        : 0,
    clusterComplaintTotal: clusters.reduce((s, c) => s + c.complaintCount, 0),
    highRiskClusters: clusters.filter(
      (c) => c.riskLevel === "critical" || c.riskLevel === "high"
    ).length,
    pendingInterventions: interventions.filter(
      (i) =>
        i.status === "proposed" ||
        i.status === "approved" ||
        i.status === "in_progress"
    ).length,
    overdueInterventions: interventions.filter((i) =>
      isInterventionOverdue(i.deadline, i.status)
    ).length,
    verifiedEffectiveCount: interventions.filter(
      (i) => i.status === "verified_effective"
    ).length,
    departmentStats,
    trends: Array.from(periodMap.values()).slice(-12),
    topDistricts: computeLiveDistrictMetrics(grievances, clusters).slice(0, 6),
    recentClusters: [...clusters].sort((a, b) => b.riskScore - a.riskScore),
  };
}

function computeDepartmentStats(
  grievances: GrievanceRecord[],
  clusters: ClusterRecord[]
): DepartmentStat[] {
  const map = new Map<
    string,
    {
      departmentId: string;
      departmentName: string;
      totalComplaints: number;
      recurringComplaints: number;
      activeClusters: number;
    }
  >();

  for (const g of grievances) {
    const entry = map.get(g.departmentId) ?? {
      departmentId: g.departmentId,
      departmentName: g.departmentName,
      totalComplaints: 0,
      recurringComplaints: 0,
      activeClusters: 0,
    };
    entry.totalComplaints += 1;
    if (g.isRepeated) entry.recurringComplaints += 1;
    map.set(g.departmentId, entry);
  }

  for (const c of clusters) {
    const entry = map.get(c.departmentId);
    if (entry && c.clusterStatus !== "resolved") {
      entry.activeClusters += 1;
    }
  }

  return Array.from(map.values())
    .map((entry) => ({
      ...entry,
      recurrenceRate:
        entry.totalComplaints > 0
          ? Math.round((entry.recurringComplaints / entry.totalComplaints) * 100)
          : 0,
    }))
    .sort((a, b) => b.totalComplaints - a.totalComplaints);
}

export function computeDistrictMetrics(
  grievances: GrievanceRecord[] = MOCK_GRIEVANCES,
  clusters: ClusterRecord[] = MOCK_CLUSTERS
): DistrictMetric[] {
  const districtNames = Array.from(
    new Set([
      ...Object.keys(DISTRICT_REGION_META),
      ...grievances.map((g) => g.district),
    ])
  );

  return districtNames
    .map((district) => {
      const rows = grievances.filter((g) => g.district === district);
      const recurringRows = rows.filter((g) => g.isRepeated);
      const relatedClusters = clusters.filter((c) =>
        c.affectedDistricts.includes(district)
      );
      const highRiskClusters = relatedClusters.filter(
        (c) => c.riskLevel === "critical" || c.riskLevel === "high"
      ).length;

      const deptCounts = new Map<string, number>();
      const catCounts = new Map<string, number>();
      const wardSet = new Set<string>();

      for (const r of rows) {
        deptCounts.set(r.departmentName, (deptCounts.get(r.departmentName) ?? 0) + 1);
        catCounts.set(r.issueCategory, (catCounts.get(r.issueCategory) ?? 0) + 1);
        if (r.isRepeated) wardSet.add(r.ward);
      }

      const dominantDepartment =
        Array.from(deptCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
        "Multiple Departments";
      const dominantCategory =
        Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
        "General Public Service";

      const clusterGrowthAvg =
        relatedClusters.length > 0
          ? Math.round(
              relatedClusters.reduce((sum, c) => sum + c.growthRate, 0) /
                relatedClusters.length
            )
          : 0;

      const regionMeta = DISTRICT_REGION_META[district] ?? {
        division: district,
        regionZone: "Central" as const,
      };

      return {
        district,
        division: regionMeta.division,
        regionZone: regionMeta.regionZone,
        totalComplaints: rows.length,
        recurringComplaints: recurringRows.length,
        recurrenceRate:
          rows.length > 0
            ? Math.round((recurringRows.length / rows.length) * 100)
            : 0,
        highRiskClusters,
        dominantDepartment,
        dominantCategory,
        hotspotWards: Array.from(wardSet),
        monthOverMonthDelta: clusterGrowthAvg,
        isSynthetic: true as const,
      };
    })
    .sort((a, b) => b.recurringComplaints - a.recurringComplaints || b.totalComplaints - a.totalComplaints);
}

export const gripLiveApi = {
  listUsers: (idToken: string) =>
    apiRequest<{ users: UserDoc[] }>("/api/users", { idToken }),

  updateUser: (
    idToken: string,
    body: {
      uid: string;
      role?: UserRole;
      status?: UserStatus;
      department?: string;
      displayName?: string;
    }
  ) =>
    apiRequest<{ profile: UserDoc }>("/api/users", {
      method: "PATCH",
      idToken,
      body,
    }),

  listGrievances: (
    idToken: string,
    params?: Record<string, string | number | undefined>
  ) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v !== undefined && v !== "" && v !== "all") {
        qs.set(k, String(v));
      }
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<{ grievances: GrievanceDoc[]; totalMatched: number }>(
      `/api/grievances${suffix}`,
      { idToken }
    );
  },

  createGrievance: (
    idToken: string,
    body: {
      grievanceId?: string;
      originalDescription: string;
      normalizedDescription?: string;
      language?: "hi" | "en" | "hinglish" | "unknown";
      department: string;
      category: string;
      district: string;
      ward: string;
      submissionDate?: string;
      status?: "open" | "in_progress" | "resolved" | "reopened";
      resolutionRemarks?: string | null;
      isSynthetic?: boolean;
    }
  ) =>
    apiRequest<{ grievance: GrievanceDoc }>("/api/grievances", {
      method: "POST",
      idToken,
      body,
    }),

  updateGrievance: (
    idToken: string,
    grievanceId: string,
    body: Record<string, unknown>
  ) =>
    apiRequest<{ grievance: GrievanceDoc }>(
      `/api/grievances/${encodeURIComponent(grievanceId)}`,
      {
        method: "PATCH",
        idToken,
        body,
      }
    ),

  deleteGrievance: (idToken: string, grievanceId: string) =>
    apiRequest<{ deleted: true; path: string }>(
      `/api/grievances/${encodeURIComponent(grievanceId)}`,
      {
        method: "DELETE",
        idToken,
      }
    ),

  listImportJobs: (idToken: string) =>
    apiRequest<{ importJobs: ImportJobDoc[] }>("/api/imports", { idToken }),

  runCsvImport: (
    idToken: string,
    body: {
      action: "preview" | "commit";
      fileName: string;
      csvText: string;
      importId?: string;
      defaultIsSynthetic?: boolean;
    }
  ) =>
    apiRequest<{
      importJob: ImportJobDoc;
      previewRows?: Array<Omit<GrievanceDoc, "createdAt" | "updatedAt">>;
      committedCount?: number;
      createdGrievanceIds?: string[];
      errors: string[];
    }>("/api/imports", {
      method: "POST",
      idToken,
      body,
    }),

  listClusters: (idToken: string, limit = 50) =>
    apiRequest<{ clusters: ClusterDoc[] }>(`/api/clusters?limit=${limit}`, {
      idToken,
    }),

  updateCluster: (
    idToken: string,
    clusterId: string,
    body: Record<string, unknown>
  ) =>
    apiRequest<{ cluster: ClusterDoc }>(
      `/api/clusters/${encodeURIComponent(clusterId)}`,
      {
        method: "PATCH",
        idToken,
        body,
      }
    ),

  detectPatterns: (
    idToken: string,
    body: { persist?: boolean; linkGrievances?: boolean; minGroupSize?: number } = {}
  ) =>
    apiRequest<{
      analyzedGrievances: number;
      detectedClusters: Array<ClusterDoc & { reopenRate: number; affectedWards: string[]; duplicatePairsCount: number }>;
      duplicatePairs: Array<{
        grievanceIdA: string;
        grievanceIdB: string;
        department: string;
        district: string;
        category: string;
        similarityScore: number;
        signals: string[];
      }>;
      persistedClusters: ClusterDoc[];
      linkedGrievanceIds: string[];
      engine: string;
    }>("/api/intelligence/detect", {
      method: "POST",
      idToken,
      body,
    }),

  listRootCauses: (idToken: string, clusterId?: string) =>
    apiRequest<{ reports: RootCauseReportDoc[] }>(
      `/api/root-causes${clusterId ? `?clusterId=${encodeURIComponent(clusterId)}` : ""}`,
      { idToken }
    ),

  generateRootCause: (
    idToken: string,
    body: { clusterId: string; persist?: boolean; useFallbackOnly?: boolean }
  ) =>
    apiRequest<{
      report: RootCauseReportDoc;
      generationMode: "gemini_3_1_flash_lite" | "deterministic_baseline_fallback";
      modelUsed: string;
      disclaimer: string;
      evidenceGrievanceCount: number;
    }>("/api/root-causes/generate", {
      method: "POST",
      idToken,
      body,
    }),

  updateRootCause: (
    idToken: string,
    reportId: string,
    body: { validationStatus?: RootCauseValidationStatus } & Record<string, unknown>
  ) =>
    apiRequest<{ report: RootCauseReportDoc }>(
      `/api/root-causes/${encodeURIComponent(reportId)}`,
      {
        method: "PATCH",
        idToken,
        body,
      }
    ),

  listInterventions: (idToken: string, clusterId?: string) =>
    apiRequest<{ interventions: InterventionDoc[] }>(
      `/api/interventions${clusterId ? `?clusterId=${encodeURIComponent(clusterId)}` : ""}`,
      { idToken }
    ),

  createIntervention: (
    idToken: string,
    body: {
      clusterId: string;
      rootCauseReportId: string;
      recommendedAction: string;
      department: string;
      assignedOfficer: string;
      deadline: string;
      expectedOutcome: string;
      baselineRecurrence?: number;
    }
  ) =>
    apiRequest<{ intervention: InterventionDoc }>("/api/interventions", {
      method: "POST",
      idToken,
      body,
    }),

  updateIntervention: (
    idToken: string,
    interventionId: string,
    body: Record<string, unknown>
  ) =>
    apiRequest<{ intervention: InterventionDoc }>(
      `/api/interventions/${encodeURIComponent(interventionId)}`,
      {
        method: "PATCH",
        idToken,
        body,
      }
    ),

  verifyIntervention: (
    idToken: string,
    interventionId: string,
    body: {
      verificationWindowDays: number;
      verificationEvidenceIds?: string[];
      effectivenessSummary: string;
      postInterventionRecurrence?: number;
      autoMeasureFromCluster?: boolean;
    }
  ) =>
    apiRequest<{
      intervention: InterventionDoc;
      measurementSource: "caller_reported";
    }>(`/api/interventions/${encodeURIComponent(interventionId)}/verify`, {
      method: "POST",
      idToken,
      body,
    }),

  chatWithAssistant: async (
    body: {
      messages: Array<{ role: "user" | "assistant"; content: string }>;
      mode: "live" | "synthetic";
      currentRoute?: string;
    },
    idToken?: string | null
  ): Promise<
    ApiCallResult<{
      reply: string;
      modelUsed: string;
      dataSource: "live_firestore" | "synthetic_demo";
      dataSourceLabel: string;
      roleScope: string;
      contextStats: {
        totalGrievances: number;
        recurringGrievances: number;
        clustersCount: number;
        rootCauseReportsCount: number;
        interventionsCount: number;
      };
      readOnly: true;
      disclaimer: string;
    }>
  > => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (body.mode === "live" && idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }

    const res = await fetch("/api/assistant/chat", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: {
        reply: string;
        modelUsed: string;
        dataSource: "live_firestore" | "synthetic_demo";
        dataSourceLabel: string;
        roleScope: string;
        contextStats: {
          totalGrievances: number;
          recurringGrievances: number;
          clustersCount: number;
          rootCauseReportsCount: number;
          interventionsCount: number;
        };
        readOnly: true;
        disclaimer: string;
      };
      error?: { message?: string; code?: string };
    };

    if (!res.ok || !json.success) {
      return {
        ok: false,
        status: res.status,
        error: json.error?.message ?? `Request failed (${res.status})`,
        code: json.error?.code,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: json.data,
    };
  },
};

export const gripFrontendService = {
  async getDashboardSummary(
    range: "30d" | "90d" | "all" = "90d"
  ): Promise<DashboardSummaryData> {
    const grievances = MOCK_GRIEVANCES;
    const clusters = MOCK_CLUSTERS;
    const interventions = MOCK_INTERVENTIONS;

    const totalGrievances = grievances.length;
    const recurringGrievances = grievances.filter((g) => g.isRepeated).length;
    const highRiskClusters = clusters.filter(
      (c) => c.riskLevel === "critical" || c.riskLevel === "high"
    ).length;
    const pendingInterventions = interventions.filter(
      (i) =>
        i.status === "proposed" ||
        i.status === "approved" ||
        i.status === "in_progress"
    ).length;

    const reports = MOCK_ROOT_CAUSE_REPORTS;
    const trendBucket = MOCK_TREND_SERIES[range];

    return {
      dataSource: "synthetic_mock",
      dateRangeLabel: trendBucket.label,
      totalGrievances,
      recurringGrievances,
      recurrenceSharePercent:
        totalGrievances > 0
          ? Math.round((recurringGrievances / totalGrievances) * 100)
          : 0,
      clusterComplaintTotal: clusters.reduce((s, c) => s + c.complaintCount, 0),
      highRiskClusters,
      pendingInterventions,
      overdueInterventions: interventions.filter((i) =>
        isInterventionOverdue(i.deadline, i.status)
      ).length,
      verifiedEffectiveCount: interventions.filter(
        (i) => i.status === "verified_effective"
      ).length,
      approvedRootCausesCount: reports.filter(
        (r) => r.humanValidationStatus === "approved"
      ).length,
      pendingRootCausesCount: reports.filter(
        (r) =>
          r.humanValidationStatus === "pending_review" ||
          r.humanValidationStatus === "needs_investigation"
      ).length,
      departmentStats: computeDepartmentStats(grievances, clusters),
      trends: trendBucket.points,
      topDistricts: computeDistrictMetrics(grievances, clusters).slice(0, 6),
      recentClusters: [...clusters].sort(
        (a, b) => b.riskScore - a.riskScore
      ),
    };
  },

  async listGrievances(): Promise<GrievanceRecord[]> {
    return [...MOCK_GRIEVANCES];
  },

  async listClusters(): Promise<ClusterRecord[]> {
    return [...MOCK_CLUSTERS];
  },

  async listDistrictMetrics(): Promise<DistrictMetric[]> {
    return computeDistrictMetrics(MOCK_GRIEVANCES, MOCK_CLUSTERS);
  },

  async listRootCauseReports(): Promise<RootCauseReport[]> {
    return MOCK_ROOT_CAUSE_REPORTS.map((r) => ({
      ...r,
      probableRootCauses: r.probableRootCauses.map((h) => ({ ...h })),
    }));
  },

  async updateRootCauseValidation(
    report: RootCauseReport,
    status: HumanValidationStatus,
    notes: string,
    validatorName: string
  ): Promise<RootCauseReport> {
    return {
      ...report,
      humanValidationStatus: status,
      validatedBy: validatorName,
      validatedAt: new Date().toISOString(),
      validationNotes: notes || null,
      probableRootCauses: report.probableRootCauses.map((h) => ({
        ...h,
        verificationState:
          status === "approved"
            ? "officer_verified"
            : status === "rejected"
              ? "disputed"
              : "ai_hypothesis",
      })),
    };
  },

  async listInterventions(): Promise<InterventionRecord[]> {
    return [...MOCK_INTERVENTIONS];
  },

  async updateInterventionStatus(
    item: InterventionRecord,
    nextStatus: InterventionStatus
  ): Promise<InterventionRecord> {
    if (
      nextStatus === "verified_effective" &&
      (item.postInterventionComplaintCount === null ||
        item.effectivenessStatus === "pending_measurement")
    ) {
      throw new Error(
        "Cannot mark intervention verified_effective without post-intervention recurrence measurement and review evidence."
      );
    }
    return {
      ...item,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
  },

  async fetchLiveHealth(options?: {
    idToken?: string;
    checkFirestore?: boolean;
  }): Promise<{ ok: boolean; status: number; data?: BackendHealthPayload; error?: string }> {
    const query = options?.checkFirestore ? "?checkFirestore=true" : "";
    const headers: Record<string, string> = {};
    if (options?.idToken) {
      headers.Authorization = `Bearer ${options.idToken}`;
    }

    const res = await fetch(`/api/health${query}`, {
      method: "GET",
      headers,
      cache: "no-store",
    });

    const json = (await res.json()) as {
      success: boolean;
      data?: BackendHealthPayload;
      error?: { message?: string; code?: string };
    };

    if (!res.ok || !json.success) {
      return {
        ok: false,
        status: res.status,
        error: json.error?.message ?? `Health request failed (${res.status})`,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: json.data,
    };
  },
};
