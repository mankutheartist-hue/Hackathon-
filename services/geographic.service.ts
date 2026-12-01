import { DISTRICT_REGION_META } from "@/data/mock/grip-mock-dataset";
import type { ClusterDoc, GrievanceDoc } from "@/schemas";

export type RegionZone = "North" | "Central" | "West" | "East" | "South";

export interface DynamicDistrictBreakdown {
  district: string;
  division: string;
  regionZone: RegionZone;
  totalComplaints: number;
  recurringComplaints: number;
  recurrenceRate: number;
  highRiskClusters: number;
  dominantDepartment: string;
  dominantCategory: string;
  departmentBreakdown: Array<{ department: string; count: number }>;
  hotspotWards: string[];
  monthOverMonthDelta: number;
  linkedClusterIds: string[];
}

const EXTRA_MP_DISTRICTS: Record<string, { division: string; regionZone: RegionZone }> = {
  Bhopal: { division: "Bhopal", regionZone: "Central" },
  Indore: { division: "Indore", regionZone: "West" },
  Gwalior: { division: "Gwalior", regionZone: "North" },
  Jabalpur: { division: "Jabalpur", regionZone: "East" },
  Ujjain: { division: "Ujjain", regionZone: "West" },
  Rewa: { division: "Rewa", regionZone: "East" },
  Sagar: { division: "Sagar", regionZone: "North" },
  Satna: { division: "Rewa", regionZone: "East" },
  Sehore: { division: "Bhopal", regionZone: "Central" },
  Dewas: { division: "Ujjain", regionZone: "West" },
  Chhindwara: { division: "Jabalpur", regionZone: "South" },
  Betul: { division: "Narmadapuram", regionZone: "South" },
  Morena: { division: "Chambal", regionZone: "North" },
  Vidisha: { division: "Bhopal", regionZone: "Central" },
};

export function computeDynamicDistrictMetrics(
  grievances: readonly GrievanceDoc[],
  clusters: readonly ClusterDoc[]
): DynamicDistrictBreakdown[] {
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
      const clusterGrievanceIds = new Set(
        relatedClusters.flatMap((c) => c.grievanceIds)
      );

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
          clusterGrievanceIds.has(r.grievanceId) ||
          (wardCounts.get(r.ward) ?? 0) >= 2
      );

      const recurringWards = new Set(recurringRows.map((r) => r.ward));

      const hotspotWards = Array.from(wardCounts.entries())
        .filter(([ward, count]) => count >= 2 || recurringWards.has(ward))
        .sort((a, b) => b[1] - a[1])
        .map(([ward]) => ward)
        .slice(0, 6);

      const departmentBreakdown = Array.from(deptCounts.entries())
        .map(([department, count]) => ({ department, count }))
        .sort((a, b) => b.count - a.count);

      const dominantDepartment =
        departmentBreakdown[0]?.department ??
        relatedClusters[0]?.department ??
        "Multiple Departments";

      const dominantCategory =
        Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
        relatedClusters[0]?.category ??
        "General Public Service";

      const highRiskClusters = relatedClusters.filter(
        (c) => c.riskLevel === "critical" || c.riskLevel === "high"
      ).length;

      const clusterGrowthAvg =
        relatedClusters.length > 0
          ? Math.round(
              relatedClusters.reduce((sum, c) => sum + c.growthRate, 0) /
                relatedClusters.length
            )
          : 0;

      const meta =
        DISTRICT_REGION_META[district] ??
        EXTRA_MP_DISTRICTS[district] ?? {
          division: district,
          regionZone: "Central" as const,
        };

      return {
        district,
        division: meta.division,
        regionZone: meta.regionZone,
        totalComplaints: rows.length,
        recurringComplaints: recurringRows.length,
        recurrenceRate:
          rows.length > 0
            ? Math.round((recurringRows.length / rows.length) * 100)
            : 0,
        highRiskClusters,
        dominantDepartment,
        dominantCategory,
        departmentBreakdown,
        hotspotWards,
        monthOverMonthDelta: clusterGrowthAvg,
        linkedClusterIds: relatedClusters.map((c) => c.clusterId),
      };
    })
    .sort(
      (a, b) =>
        b.recurringComplaints - a.recurringComplaints ||
        b.totalComplaints - a.totalComplaints
    );
}
