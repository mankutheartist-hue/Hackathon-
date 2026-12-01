import {
  DISTRICT_REGION_META,
  MOCK_CLUSTERS,
  MOCK_GRIEVANCES,
  MOCK_INTERVENTIONS,
  MOCK_ROOT_CAUSE_REPORTS,
  MOCK_TREND_SERIES,
} from "@/data/mock/grip-mock-dataset";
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
      highRiskClusters,
      pendingInterventions,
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
    // Phase 3 client simulation — will connect to PATCH /api/root-causes/:id/validation in Phase 7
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
