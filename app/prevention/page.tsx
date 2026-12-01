"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SyntheticDataBanner,
} from "@/components/ui/DataStates";
import { MetricBlock } from "@/components/ui/MetricBlock";
import { SemanticStatus, type SemanticTone } from "@/components/ui/RiskIndicator";
import { RecurrenceComparisonBar } from "@/components/charts/AnalyticsCharts";
import { gripFrontendService } from "@/services/api/grip-client";
import type {
  InterventionRecord,
  InterventionStatus,
} from "@/types/frontend";

function interventionStatusMeta(status: InterventionStatus): {
  label: string;
  tone: SemanticTone;
} {
  switch (status) {
    case "verified_effective":
      return { label: "Verified Effective (Reviewed)", tone: "positive" };
    case "completed":
      return { label: "Completed (Officer Reported — Pending Review)", tone: "info" };
    case "in_progress":
      return { label: "In Progress", tone: "medium" };
    case "approved":
      return { label: "Approved", tone: "high" };
    case "proposed":
      return { label: "Proposed", tone: "neutral" };
  }
}

function PreventionContent() {
  const searchParams = useSearchParams();
  const clusterQuery = searchParams.get("cluster");

  const [interventions, setInterventions] = useState<InterventionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | InterventionStatus>(
    "all"
  );
  const [departmentFilter, setDepartmentFilter] = useState("all");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const items = await gripFrontendService.listInterventions();
        if (active) {
          setInterventions(items);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load preventive interventions."
          );
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const departments = useMemo(
    () =>
      Array.from(
        new Set(interventions.map((i) => i.responsibleDepartment))
      ).sort(),
    [interventions]
  );

  const filtered = useMemo(() => {
    return interventions.filter((item) => {
      if (clusterQuery && item.clusterId !== clusterQuery) {
        return false;
      }
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      if (
        departmentFilter !== "all" &&
        item.responsibleDepartment !== departmentFilter
      ) {
        return false;
      }
      return true;
    });
  }, [interventions, clusterQuery, statusFilter, departmentFilter]);

  const summary = useMemo(() => {
    const activeCount = interventions.filter(
      (i) => i.status === "approved" || i.status === "in_progress"
    ).length;
    const completedItems = interventions.filter(
      (i) => i.status === "completed" || i.status === "verified_effective"
    );
    const measured = completedItems.filter(
      (i) => typeof i.effectivenessScore === "number"
    );
    const avgReduction =
      measured.length > 0
        ? Math.round(
            measured.reduce((s, i) => s + (i.effectivenessScore ?? 0), 0) /
              measured.length
          )
        : 0;
    return {
      total: interventions.length,
      activeCount,
      completedCount: completedItems.length,
      avgReduction,
    };
  }, [interventions]);

  const handleAdvanceStatus = async (
    item: InterventionRecord,
    nextStatus: InterventionStatus
  ) => {
    setActionNotice(null);
    try {
      const updated = await gripFrontendService.updateInterventionStatus(
        item,
        nextStatus
      );
      setInterventions((prev) =>
        prev.map((row) =>
          row.interventionId === updated.interventionId ? updated : row
        )
      );
    } catch (err) {
      setActionNotice(
        err instanceof Error
          ? err.message
          : "Unable to advance intervention status."
      );
    }
  };

  return (
    <AppShell
      pageTitle="Prevention Tracker"
      pageSubtitle="Monitor recommended preventive actions, assigned officers, deadlines, and post-intervention reductions in recurring complaints."
    >
      <SyntheticDataBanner
        scopeLabel={
          clusterQuery
            ? `Filtered to Cluster ${clusterQuery} · Synthetic Intervention Records`
            : "6 Synthetic Preventive Interventions · Baseline vs Post-Intervention Tracking"
        }
      />

      {actionNotice ? (
        <div className="p-3 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-md">
          {actionNotice}
        </div>
      ) : null}

      {/* Summary KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricBlock
          label="Tracked Interventions"
          value={summary.total}
          dateRange="Q4 2026 Cycle"
          footnote="6 active clusters"
        />
        <MetricBlock
          label="Approved / In Progress"
          value={summary.activeCount}
          dateRange="As of 30 Nov 2026"
          footnote="Field execution"
          tone="info"
        />
        <MetricBlock
          label="Completed & Monitored"
          value={summary.completedCount}
          dateRange="Nov 2026"
          footnote="Completion vs Reviewed"
          tone="positive"
        />
        <MetricBlock
          label="Avg Recurrence Drop"
          value={`${summary.avgReduction}%`}
          dateRange="Measured sample only"
          footnote="Baseline vs Post-Fix"
          tone="positive"
        />
      </section>

      {/* Filters */}
      <section className="bg-white border border-slate-200 rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | InterventionStatus)
            }
            aria-label="Filter by intervention status"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="all">All Statuses</option>
            <option value="proposed">Proposed</option>
            <option value="approved">Approved</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed (Pending Review)</option>
            <option value="verified_effective">Verified Effective (Reviewed)</option>
          </select>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            aria-label="Filter by department"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {clusterQuery ? (
            <Link
              href="/prevention"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
            >
              Clear Cluster Filter
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setStatusFilter("all");
              setDepartmentFilter("all");
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
          >
            Reset
          </button>
        </div>
      </section>

      {error ? (
        <ErrorState message={error} />
      ) : loading ? (
        <LoadingSkeleton rows={5} columns={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No interventions match current filters"
          description="Clear the status, department, or cluster filter to inspect all tracked preventive actions."
          actionLabel="Reset Filters"
          onAction={() => {
            setStatusFilter("all");
            setDepartmentFilter("all");
          }}
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const st = interventionStatusMeta(item.status);
            const hasMeasuredEvidence =
              item.postInterventionComplaintCount !== null &&
              item.effectivenessStatus !== "pending_measurement";
            return (
              <article
                key={item.interventionId}
                className="bg-white border border-slate-200 rounded-md p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5 max-w-3xl">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-medium text-blue-700">
                        {item.interventionId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.actionCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.districtScope}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">
                        Priority: {item.priority}
                      </span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {item.title}
                    </h2>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="flex flex-col sm:items-end gap-2 shrink-0">
                    <SemanticStatus label={st.label} tone={st.tone} />
                    <div className="text-xs font-mono text-slate-500 tabular-nums">
                      Deadline: {item.deadline}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-3 border-t border-slate-100 items-center">
                  <div className="md:col-span-4 text-xs space-y-1">
                    <div>
                      <span className="text-slate-500">Department: </span>
                      <span className="font-medium text-slate-800">
                        {item.responsibleDepartment}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Assigned Officer: </span>
                      <span className="text-slate-800">
                        {item.assignedOfficer}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Cluster: </span>
                      <Link
                        href={`/intelligence?cluster=${encodeURIComponent(item.clusterId)}`}
                        className="font-mono text-blue-700 hover:underline"
                      >
                        {item.clusterId}
                      </Link>
                    </div>
                  </div>

                  <div className="md:col-span-4 text-xs space-y-1">
                    <div className="text-slate-500">Expected Outcome</div>
                    <p className="text-slate-800 leading-relaxed">
                      {item.expectedOutcome}
                    </p>
                    <div className="text-slate-500">
                      Verification Window: {item.verificationPeriod}
                    </div>
                  </div>

                  <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">
                        Recurrence Impact
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {item.effectivenessScore !== null
                          ? `-${item.effectivenessScore}% drop`
                          : "Awaiting completion"}
                      </span>
                    </div>
                    <RecurrenceComparisonBar
                      baseline={item.baselineComplaintCount}
                      postCount={item.postInterventionComplaintCount}
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Session action controls (Phase 3 simulation):
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === "proposed" ? (
                      <button
                        type="button"
                        onClick={() => void handleAdvanceStatus(item, "approved")}
                        className="px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                      >
                        Approve Action
                      </button>
                    ) : null}
                    {item.status === "approved" ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleAdvanceStatus(item, "in_progress")
                        }
                        className="px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                      >
                        Start Execution
                      </button>
                    ) : null}
                    {item.status === "in_progress" ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleAdvanceStatus(item, "completed")
                        }
                        className="px-3 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                      >
                        Mark Officer Completed
                      </button>
                    ) : null}
                    {item.status === "completed" ? (
                      <button
                        type="button"
                        disabled={!hasMeasuredEvidence}
                        title={
                          hasMeasuredEvidence
                            ? "Requires independent analyst review & deterministic grievance evidence"
                            : "Requires post-intervention window measurement & evidence before verification"
                        }
                        onClick={() =>
                          void handleAdvanceStatus(item, "verified_effective")
                        }
                        className="px-3 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 rounded-md whitespace-nowrap"
                      >
                        {hasMeasuredEvidence
                          ? "Verify Effectiveness"
                          : "Awaiting Window & Evidence"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}

export default function PreventionPage() {
  return (
    <Suspense
      fallback={
        <AppShell pageTitle="Prevention Tracker">
          <LoadingSkeleton rows={5} columns={5} />
        </AppShell>
      }
    >
      <PreventionContent />
    </Suspense>
  );
}
