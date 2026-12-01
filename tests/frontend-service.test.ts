import { describe, expect, it } from "vitest";
import {
  computeDistrictMetrics,
  gripFrontendService,
} from "@/services/api/grip-client";

describe("GRIP frontend synthetic service consistency", () => {
  it("computes deterministic dashboard totals matching underlying grievances and clusters", async () => {
    const [summary, grievances, clusters, interventions] = await Promise.all([
      gripFrontendService.getDashboardSummary("90d"),
      gripFrontendService.listGrievances(),
      gripFrontendService.listClusters(),
      gripFrontendService.listInterventions(),
    ]);

    expect(summary.dataSource).toBe("synthetic_mock");
    expect(summary.totalGrievances).toBe(grievances.length);
    expect(summary.recurringGrievances).toBe(
      grievances.filter((g) => g.isRepeated).length
    );
    expect(summary.highRiskClusters).toBe(
      clusters.filter((c) => c.riskLevel === "critical" || c.riskLevel === "high")
        .length
    );
    expect(summary.pendingInterventions).toBe(
      interventions.filter(
        (i) =>
          i.status === "proposed" ||
          i.status === "approved" ||
          i.status === "in_progress"
      ).length
    );
  });

  it("computes Madhya Pradesh district metrics without negative or NaN counts", () => {
    const districts = computeDistrictMetrics();
    expect(districts.length).toBeGreaterThanOrEqual(8);
    for (const d of districts) {
      expect(d.totalComplaints).toBeGreaterThanOrEqual(d.recurringComplaints);
      expect(d.recurrenceRate).toBeGreaterThanOrEqual(0);
      expect(d.recurrenceRate).toBeLessThanOrEqual(100);
      expect(d.isSynthetic).toBe(true);
    }
  });

  it("updates root-cause validation status cleanly from AI hypothesis to officer verified", async () => {
    const reports = await gripFrontendService.listRootCauseReports();
    const pending = reports.find(
      (r) => r.humanValidationStatus === "pending_review"
    );
    expect(pending).toBeDefined();
    if (!pending) return;

    const updated = await gripFrontendService.updateRootCauseValidation(
      pending,
      "approved",
      "Confirmed via pressure test",
      "Collector Bhopal"
    );
    expect(updated.humanValidationStatus).toBe("approved");
    expect(updated.validatedBy).toBe("Collector Bhopal");
    expect(
      updated.probableRootCauses.every(
        (h) => h.verificationState === "officer_verified"
      )
    ).toBe(true);
  });

  it("blocks marking an intervention verified_effective without post-intervention measurement", async () => {
    const interventions = await gripFrontendService.listInterventions();
    const unmeasured = interventions.find(
      (i) => i.postInterventionComplaintCount === null
    );
    expect(unmeasured).toBeDefined();
    if (!unmeasured) return;

    await expect(
      gripFrontendService.updateInterventionStatus(
        unmeasured,
        "verified_effective"
      )
    ).rejects.toThrow("post-intervention recurrence measurement");
  });
});
