"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  DataSourceBanner,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/DataStates";
import { MetricBlock } from "@/components/ui/MetricBlock";
import { AnimatedModal, ToastBanner } from "@/components/ui/MotionPrimitives";
import { SemanticStatus, type SemanticTone } from "@/components/ui/RiskIndicator";
import { RecurrenceComparisonBar } from "@/components/charts/AnalyticsCharts";
import type {
  ClusterDoc,
  InterventionDoc,
  InterventionStatus as LiveInterventionStatus,
  RootCauseReportDoc,
  UserDoc,
} from "@/schemas";
import { gripFrontendService, gripLiveApi } from "@/services/api/grip-client";
import type { InterventionRecord, InterventionStatus } from "@/types/frontend";

type QuickScope =
  | "all"
  | "active"
  | "overdue"
  | "completed"
  | "verified_effective";

function interventionStatusMeta(
  status: InterventionStatus | LiveInterventionStatus
): {
  label: string;
  tone: SemanticTone;
} {
  switch (status) {
    case "verified_effective":
      return { label: "Verified Effective (Reviewed)", tone: "positive" };
    case "completed":
      return { label: "Completed (Pending Verification)", tone: "info" };
    case "in_progress":
      return { label: "In Progress", tone: "medium" };
    case "approved":
      return { label: "Approved", tone: "high" };
    case "proposed":
      return { label: "Proposed", tone: "neutral" };
  }
}

function isPastDeadline(
  deadlineIso: string,
  status: InterventionStatus | LiveInterventionStatus
): boolean {
  if (status === "completed" || status === "verified_effective") return false;
  const ms = Date.parse(deadlineIso);
  return Number.isFinite(ms) && ms < Date.now();
}

function PreventionContent() {
  const searchParams = useSearchParams();
  const clusterQuery = searchParams.get("cluster");
  const { profile, permissions, authStatus, dataMode, getIdToken } = useAuth();
  const isLive = dataMode === "live" && authStatus === "active";
  const canCreate = Boolean(isLive && permissions?.canManageInterventions);
  const canVerify = Boolean(isLive && permissions?.canVerifyInterventions);

  // Live state
  const [liveInterventions, setLiveInterventions] = useState<InterventionDoc[]>([]);
  const [liveClusters, setLiveClusters] = useState<ClusterDoc[]>([]);
  const [liveReports, setLiveReports] = useState<RootCauseReportDoc[]>([]);
  const [activeOfficers, setActiveOfficers] = useState<UserDoc[]>([]);

  // Synthetic state
  const [syntheticInterventions, setSyntheticInterventions] = useState<
    InterventionRecord[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [quickScope, setQuickScope] = useState<QuickScope>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | InterventionStatus>(
    "all"
  );
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Create modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState("");
  const [assignedOfficerUid, setAssignedOfficerUid] = useState("");
  const [recommendedAction, setRecommendedAction] = useState("");
  const [expectedOutcome, setExpectedOutcome] = useState("");
  const [deadlineDate, setDeadlineDate] = useState(() => {
    const d = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [baselineInput, setBaselineInput] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Verify effectiveness modal state
  const [verifyingTarget, setVerifyingTarget] = useState<InterventionDoc | null>(
    null
  );
  const [verificationWindowDays, setVerificationWindowDays] = useState("30");
  const [autoMeasureFromCluster, setAutoMeasureFromCluster] = useState(true);
  const [postRecurrenceInput, setPostRecurrenceInput] = useState("");
  const [evidenceIdsInput, setEvidenceIdsInput] = useState("");
  const [effectivenessSummary, setEffectivenessSummary] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!isLive) {
        const items = await gripFrontendService.listInterventions();
        setSyntheticInterventions(items);
        setLoading(false);
        return;
      }

      const token = await getIdToken();
      if (!token) {
        setError("Missing authentication token.");
        setLoading(false);
        return;
      }

      const [intRes, clusterRes, reportRes] = await Promise.all([
        gripLiveApi.listInterventions(token, clusterQuery ?? undefined),
        gripLiveApi.listClusters(token, 100),
        gripLiveApi.listRootCauses(token),
      ]);

      if (!intRes.ok || !intRes.data) {
        setError(intRes.error ?? "Failed to load interventions from Firestore.");
      } else {
        setLiveInterventions(intRes.data.interventions);
      }

      if (clusterRes.ok && clusterRes.data) {
        setLiveClusters(clusterRes.data.clusters);
      }

      if (reportRes.ok && reportRes.data) {
        setLiveReports(reportRes.data.reports);
      }

      if (permissions?.canManageUsers) {
        const usersRes = await gripLiveApi.listUsers(token);
        if (usersRes.ok && usersRes.data) {
          setActiveOfficers(
            usersRes.data.users.filter(
              (u) => u.role === "officer" && u.status === "active"
            )
          );
        }
      } else {
        setActiveOfficers([]);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load preventive interventions."
      );
    } finally {
      setLoading(false);
    }
  }, [clusterQuery, getIdToken, isLive, permissions]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const approvedReports = useMemo(() => {
    return liveReports.filter((r) => r.validationStatus === "approved");
  }, [liveReports]);

  const effectiveReportId = useMemo(() => {
    if (
      selectedReportId &&
      approvedReports.some((r) => r.reportId === selectedReportId)
    ) {
      return selectedReportId;
    }
    const preferred = clusterQuery
      ? approvedReports.find((r) => r.clusterId === clusterQuery)
      : undefined;
    return preferred?.reportId ?? approvedReports[0]?.reportId ?? "";
  }, [approvedReports, clusterQuery, selectedReportId]);

  const clusterMap = useMemo(() => {
    const map = new Map<string, ClusterDoc>();
    for (const c of liveClusters) {
      map.set(c.clusterId, c);
    }
    return map;
  }, [liveClusters]);

  const selectedApprovedReport = useMemo(
    () => approvedReports.find((r) => r.reportId === effectiveReportId) ?? null,
    [approvedReports, effectiveReportId]
  );

  const selectedCreateCluster = selectedApprovedReport
    ? clusterMap.get(selectedApprovedReport.clusterId) ?? null
    : null;

  const departments = useMemo(() => {
    if (isLive) {
      return Array.from(new Set(liveInterventions.map((i) => i.department))).sort();
    }
    return Array.from(
      new Set(syntheticInterventions.map((i) => i.responsibleDepartment))
    ).sort();
  }, [isLive, liveInterventions, syntheticInterventions]);

  const filteredLive = useMemo(() => {
    return liveInterventions.filter((item) => {
      if (clusterQuery && item.clusterId !== clusterQuery) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (departmentFilter !== "all" && item.department !== departmentFilter) {
        return false;
      }
      if (
        quickScope === "active" &&
        item.status !== "approved" &&
        item.status !== "in_progress"
      ) {
        return false;
      }
      if (quickScope === "overdue" && !isPastDeadline(item.deadline, item.status)) {
        return false;
      }
      if (quickScope === "completed" && item.status !== "completed") return false;
      if (
        quickScope === "verified_effective" &&
        item.status !== "verified_effective"
      ) {
        return false;
      }
      return true;
    });
  }, [
    clusterQuery,
    departmentFilter,
    liveInterventions,
    quickScope,
    statusFilter,
  ]);

  const filteredSynthetic = useMemo(() => {
    return syntheticInterventions.filter((item) => {
      if (clusterQuery && item.clusterId !== clusterQuery) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (
        departmentFilter !== "all" &&
        item.responsibleDepartment !== departmentFilter
      ) {
        return false;
      }
      if (
        quickScope === "active" &&
        item.status !== "approved" &&
        item.status !== "in_progress"
      ) {
        return false;
      }
      if (quickScope === "overdue" && !isPastDeadline(item.deadline, item.status)) {
        return false;
      }
      if (quickScope === "completed" && item.status !== "completed") return false;
      if (
        quickScope === "verified_effective" &&
        item.status !== "verified_effective"
      ) {
        return false;
      }
      return true;
    });
  }, [
    clusterQuery,
    departmentFilter,
    quickScope,
    statusFilter,
    syntheticInterventions,
  ]);

  const summary = useMemo(() => {
    if (isLive) {
      const activeCount = liveInterventions.filter(
        (i) => i.status === "approved" || i.status === "in_progress"
      ).length;
      const completedItems = liveInterventions.filter(
        (i) => i.status === "completed" || i.status === "verified_effective"
      );
      const verified = liveInterventions.filter(
        (i) =>
          i.status === "verified_effective" &&
          i.baselineRecurrence > 0 &&
          typeof i.postInterventionRecurrence === "number"
      );
      const avgReduction =
        verified.length > 0
          ? Math.round(
              verified.reduce((sum, i) => {
                const post = i.postInterventionRecurrence ?? i.baselineRecurrence;
                return (
                  sum +
                  ((i.baselineRecurrence - post) / i.baselineRecurrence) * 100
                );
              }, 0) / verified.length
            )
          : 0;
      return {
        total: liveInterventions.length,
        activeCount,
        completedCount: completedItems.length,
        avgReduction,
      };
    }

    const activeCount = syntheticInterventions.filter(
      (i) => i.status === "approved" || i.status === "in_progress"
    ).length;
    const completedItems = syntheticInterventions.filter(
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
      total: syntheticInterventions.length,
      activeCount,
      completedCount: completedItems.length,
      avgReduction,
    };
  }, [isLive, liveInterventions, syntheticInterventions]);

  const handleCreateIntervention = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApprovedReport || !selectedCreateCluster) {
      setCreateError("Select an approved root-cause report with a valid cluster.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    setActionNotice(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");

      const parsedBaseline = baselineInput.trim()
        ? Number(baselineInput.trim())
        : undefined;

      const res = await gripLiveApi.createIntervention(token, {
        clusterId: selectedCreateCluster.clusterId,
        rootCauseReportId: selectedApprovedReport.reportId,
        department: selectedCreateCluster.department,
        assignedOfficer: assignedOfficerUid.trim(),
        recommendedAction: recommendedAction.trim(),
        expectedOutcome: expectedOutcome.trim(),
        deadline: new Date(`${deadlineDate}T18:00:00.000Z`).toISOString(),
        ...(parsedBaseline !== undefined && Number.isFinite(parsedBaseline)
          ? { baselineRecurrence: Math.max(0, Math.round(parsedBaseline)) }
          : {}),
      });

      if (!res.ok || !res.data) {
        setCreateError(res.error ?? "Failed to create intervention.");
      } else {
        setLiveInterventions((prev) => [res.data!.intervention, ...prev]);
        setActionNotice(
          `Created intervention ${res.data.intervention.interventionId} assigned to ${res.data.intervention.assignedOfficer}.`
        );
        setShowCreateModal(false);
        setRecommendedAction("");
        setExpectedOutcome("");
        setBaselineInput("");
      }
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Failed to create intervention."
      );
    } finally {
      setCreating(false);
    }
  };

  const handleLiveAdvanceStatus = async (
    item: InterventionDoc,
    nextStatus: "approved" | "in_progress" | "completed"
  ) => {
    setUpdatingId(item.interventionId);
    setError(null);
    setActionNotice(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.updateIntervention(token, item.interventionId, {
        status: nextStatus,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Failed to advance intervention status.");
      } else {
        setLiveInterventions((prev) =>
          prev.map((row) =>
            row.interventionId === res.data!.intervention.interventionId
              ? res.data!.intervention
              : row
          )
        );
        setActionNotice(
          `Intervention ${item.interventionId} transitioned to '${res.data.intervention.status}'.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to advance intervention status."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenVerifyModal = (item: InterventionDoc) => {
    setVerifyingTarget(item);
    setVerificationWindowDays("30");
    setAutoMeasureFromCluster(true);
    setPostRecurrenceInput("");
    setEvidenceIdsInput("");
    setEffectivenessSummary("");
    setVerifyError(null);
    setActionNotice(null);
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyingTarget) return;
    setVerifying(true);
    setVerifyError(null);
    setActionNotice(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");

      const evidenceIds = evidenceIdsInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const postVal = postRecurrenceInput.trim()
        ? Number(postRecurrenceInput.trim())
        : undefined;

      const res = await gripLiveApi.verifyIntervention(
        token,
        verifyingTarget.interventionId,
        {
          verificationWindowDays: Number(verificationWindowDays) || 30,
          effectivenessSummary: effectivenessSummary.trim(),
          autoMeasureFromCluster,
          ...(postVal !== undefined && Number.isFinite(postVal)
            ? { postInterventionRecurrence: Math.max(0, Math.round(postVal)) }
            : {}),
          ...(evidenceIds.length > 0
            ? { verificationEvidenceIds: evidenceIds }
            : {}),
        }
      );

      if (!res.ok || !res.data) {
        setVerifyError(res.error ?? "Failed to verify intervention effectiveness.");
      } else {
        setLiveInterventions((prev) =>
          prev.map((row) =>
            row.interventionId === res.data!.intervention.interventionId
              ? res.data!.intervention
              : row
          )
        );
        setActionNotice(
          `Verified ${res.data.intervention.interventionId} (measurementSource: ${res.data.measurementSource}, post-fix recurrence: ${res.data.intervention.postInterventionRecurrence ?? 0} vs baseline ${res.data.intervention.baselineRecurrence}).`
        );
        setVerifyingTarget(null);
      }
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : "Failed to verify intervention effectiveness."
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleSyntheticAdvanceStatus = async (
    item: InterventionRecord,
    nextStatus: InterventionStatus
  ) => {
    setActionNotice(null);
    try {
      const updated = await gripFrontendService.updateInterventionStatus(
        item,
        nextStatus
      );
      setSyntheticInterventions((prev) =>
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

  const resetFilters = () => {
    setQuickScope("all");
    setStatusFilter("all");
    setDepartmentFilter("all");
  };

  return (
    <AppShell
      pageTitle="Prevention Tracker"
      pageSubtitle="Create preventive interventions from approved root-cause reports, track officer execution, and verify post-intervention recurrence reductions."
      headerActions={
        canCreate ? (
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setActionNotice(null);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Intervention
          </button>
        ) : undefined
      }
    >
      <DataSourceBanner
        scopeLabel={
          isLive
            ? `${liveInterventions.length} Live Firestore Intervention(s)${clusterQuery ? ` · Cluster ${clusterQuery}` : ""}`
            : clusterQuery
              ? `Filtered to Cluster ${clusterQuery} · Synthetic Intervention Records`
              : "6 Synthetic Preventive Interventions · Baseline vs Post-Intervention Tracking"
        }
      />

      <ToastBanner message={actionNotice} onDismiss={() => setActionNotice(null)} />

      {/* Summary KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricBlock
          label="Tracked Interventions"
          value={summary.total}
          dateRange={isLive ? "Live Firestore" : "Synthetic Demo"}
          footnote={isLive ? "Role-scoped view" : "6 active clusters"}
        />
        <MetricBlock
          label="Approved / In Progress"
          value={summary.activeCount}
          dateRange="Active execution"
          footnote="Field execution"
          tone="info"
        />
        <MetricBlock
          label="Completed & Monitored"
          value={summary.completedCount}
          dateRange="Post-fix stage"
          footnote="Completion vs Reviewed"
          tone="positive"
        />
        <MetricBlock
          label="Avg Recurrence Drop"
          value={`${summary.avgReduction}%`}
          dateRange="Verified sample only"
          footnote="Baseline vs Post-Fix"
          tone="positive"
        />
      </section>

      {/* View Scope Tabs & Filters */}
      <section className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-md border border-slate-200">
            {(
              [
                ["all", "All"],
                ["active", "Active"],
                ["overdue", "Overdue"],
                ["completed", "Completed"],
                ["verified_effective", "Verified Effective"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setQuickScope(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                  quickScope === key
                    ? "bg-white text-blue-800 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {isLive ? (
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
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
              <option value="completed">Completed (Pending Verification)</option>
              <option value="verified_effective">
                Verified Effective (Reviewed)
              </option>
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
              onClick={resetFilters}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
            >
              Reset
            </button>
          </div>
        </div>
      </section>

      {error ? <ErrorState message={error} onRetry={() => void loadData()} /> : null}

      {loading ? (
        <LoadingSkeleton rows={5} columns={5} />
      ) : isLive ? (
        filteredLive.length === 0 ? (
          <EmptyState
            title="No live interventions match current filters"
            description={
              liveInterventions.length === 0
                ? profile?.role === "officer"
                  ? "No interventions are currently assigned to your officer account."
                  : "Approve a root-cause report first, then click 'Create Intervention' to assign preventive actions to an active officer."
                : "Adjust status, department, or quick scope filters to inspect other interventions."
            }
            actionLabel={
              liveInterventions.length > 0
                ? "Reset Filters"
                : canCreate
                  ? "Create Intervention"
                  : undefined
            }
            onAction={
              liveInterventions.length > 0
                ? resetFilters
                : canCreate
                  ? () => setShowCreateModal(true)
                  : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            {filteredLive.map((item) => {
              const st = interventionStatusMeta(item.status);
              const cluster = clusterMap.get(item.clusterId);
              const overdue = isPastDeadline(item.deadline, item.status);
              const isAssignedOfficer = item.assignedOfficer === profile?.uid;
              const canAdvanceProposed =
                canCreate && item.status === "proposed";
              const canStartExecution =
                item.status === "approved" &&
                (canCreate || (profile?.role === "officer" && isAssignedOfficer));
              const canCompleteExecution =
                item.status === "in_progress" &&
                (canCreate || (profile?.role === "officer" && isAssignedOfficer));
              const selfVerificationBlocked =
                profile?.role !== "admin" && isAssignedOfficer;
              const reductionPct =
                item.baselineRecurrence > 0 &&
                typeof item.postInterventionRecurrence === "number"
                  ? Math.round(
                      ((item.baselineRecurrence -
                        item.postInterventionRecurrence) /
                        item.baselineRecurrence) *
                        100
                    )
                  : null;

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
                        <span>{item.department}</span>
                        {cluster ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{cluster.district}</span>
                          </>
                        ) : null}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          Report {item.rootCauseReportId}
                        </span>
                      </div>
                      <h2 className="text-base font-semibold text-slate-900">
                        {item.recommendedAction}
                      </h2>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {item.expectedOutcome}
                      </p>
                    </div>

                    <div className="flex flex-col sm:items-end gap-2 shrink-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SemanticStatus label={st.label} tone={st.tone} />
                        {overdue ? (
                          <SemanticStatus label="Overdue" tone="critical" />
                        ) : null}
                      </div>
                      <div className="text-xs font-mono text-slate-500 tabular-nums">
                        Deadline: {item.deadline.slice(0, 10)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-3 border-t border-slate-100 items-center">
                    <div className="md:col-span-4 text-xs space-y-1">
                      <div>
                        <span className="text-slate-500">Assigned Officer UID: </span>
                        <span className="font-mono text-slate-800">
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
                        {cluster ? ` (${cluster.title})` : ""}
                      </div>
                      <div>
                        <span className="text-slate-500">Measurement Source: </span>
                        <span className="font-mono text-slate-700">
                          {item.measurementSource}
                        </span>
                      </div>
                    </div>

                    <div className="md:col-span-4 text-xs space-y-1">
                      {item.effectivenessSummary ? (
                        <>
                          <div className="text-slate-500">
                            Verification Summary ({item.verificationWindowDays}d window)
                          </div>
                          <p className="text-slate-800 leading-relaxed">
                            {item.effectivenessSummary}
                          </p>
                          <div className="font-mono text-[11px] text-slate-500">
                            Evidence IDs: {item.verificationEvidenceIds.join(", ")}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-slate-500">Execution Metadata</div>
                          <div className="text-slate-700">
                            {item.completedAt
                              ? `Completed ${item.completedAt.slice(0, 10)} by ${item.completedBy}`
                              : "Awaiting completion and post-intervention measurement window."}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">
                          Recurrence Impact
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {reductionPct !== null
                            ? `-${reductionPct}% drop`
                            : "Awaiting verification"}
                        </span>
                      </div>
                      <RecurrenceComparisonBar
                        baseline={item.baselineRecurrence}
                        postCount={item.postInterventionRecurrence}
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">
                      Role-enforced lifecycle actions:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {canAdvanceProposed ? (
                        <button
                          type="button"
                          disabled={updatingId === item.interventionId}
                          onClick={() =>
                            void handleLiveAdvanceStatus(item, "approved")
                          }
                          className="px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                        >
                          Approve Action
                        </button>
                      ) : null}

                      {canStartExecution ? (
                        <button
                          type="button"
                          disabled={updatingId === item.interventionId}
                          onClick={() =>
                            void handleLiveAdvanceStatus(item, "in_progress")
                          }
                          className="px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                        >
                          Start Execution
                        </button>
                      ) : null}

                      {canCompleteExecution ? (
                        <button
                          type="button"
                          disabled={updatingId === item.interventionId}
                          onClick={() =>
                            void handleLiveAdvanceStatus(item, "completed")
                          }
                          className="px-3 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                        >
                          Mark Officer Completed
                        </button>
                      ) : null}

                      {canVerify && item.status === "completed" ? (
                        <button
                          type="button"
                          disabled={selfVerificationBlocked}
                          title={
                            selfVerificationBlocked
                              ? "Assigned officer cannot self-verify intervention effectiveness."
                              : "Measure post-intervention recurrence and submit evidence"
                          }
                          onClick={() => handleOpenVerifyModal(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 rounded-md whitespace-nowrap"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {selfVerificationBlocked
                            ? "Self-Verification Blocked"
                            : "Verify Effectiveness"}
                        </button>
                      ) : null}

                      {item.status === "verified_effective" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verified by {item.effectivenessVerifiedBy}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : filteredSynthetic.length === 0 ? (
        <EmptyState
          title="No interventions match current filters"
          description="Clear the status, department, or cluster filter to inspect all tracked preventive actions."
          actionLabel="Reset Filters"
          onAction={resetFilters}
        />
      ) : (
        /* Synthetic Demo Mode View */
        <div className="space-y-4">
          {filteredSynthetic.map((item) => {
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
                    Synthetic Demo Session controls:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === "proposed" ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleSyntheticAdvanceStatus(item, "approved")
                        }
                        className="px-3 py-1.5 font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                      >
                        Approve Action
                      </button>
                    ) : null}
                    {item.status === "approved" ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleSyntheticAdvanceStatus(item, "in_progress")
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
                          void handleSyntheticAdvanceStatus(item, "completed")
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
                        onClick={() =>
                          void handleSyntheticAdvanceStatus(
                            item,
                            "verified_effective"
                          )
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

      {/* Create Intervention Modal */}
      <AnimatedModal
        open={showCreateModal && canCreate}
        onClose={() => setShowCreateModal(false)}
        ariaLabel="Create Preventive Intervention"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Create Preventive Intervention
            </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {approvedReports.length === 0 ? (
              <div className="space-y-3 text-xs text-slate-700">
                <p>
                  No approved root-cause reports are available yet. Firestore Security Rules require an <span className="font-mono">approved</span> root-cause report before creating an intervention.
                </p>
                <Link
                  href="/root-causes"
                  className="inline-flex items-center px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md"
                >
                  Open Root-Cause Investigation Lab →
                </Link>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleCreateIntervention(e)}
                className="space-y-3"
              >
                {createError ? (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                    {createError}
                  </div>
                ) : null}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Approved Root-Cause Report
                  </label>
                  <select
                    required
                    value={effectiveReportId}
                    onChange={(e) => setSelectedReportId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    {approvedReports.map((r) => {
                      const c = clusterMap.get(r.clusterId);
                      return (
                        <option key={r.reportId} value={r.reportId}>
                          {r.reportId} · {r.clusterId} ({c?.department ?? "Unknown dept"})
                        </option>
                      );
                    })}
                  </select>
                  {selectedCreateCluster ? (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Cluster: {selectedCreateCluster.title} ·{" "}
                      {selectedCreateCluster.department} ({selectedCreateCluster.district})
                    </p>
                  ) : null}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Active Officer UID
                  </label>
                  {activeOfficers.length > 0 ? (
                    <select
                      value={assignedOfficerUid}
                      onChange={(e) => setAssignedOfficerUid(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md mb-1.5"
                    >
                      <option value="">Select active officer...</option>
                      {activeOfficers.map((o) => (
                        <option key={o.uid} value={o.uid}>
                          {o.displayName} ({o.email}) — {o.uid}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <input
                    required
                    type="text"
                    value={assignedOfficerUid}
                    onChange={(e) => setAssignedOfficerUid(e.target.value)}
                    placeholder="Firebase UID of active officer (role == 'officer')"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Firestore Rules enforce that the target user exists with role &apos;officer&apos; and status &apos;active&apos;.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Recommended Preventive Action
                  </label>
                  <textarea
                    required
                    minLength={5}
                    rows={2}
                    value={recommendedAction}
                    onChange={(e) => setRecommendedAction(e.target.value)}
                    placeholder="Specific engineering, operational, or audit action to stop recurrence..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expected Measurable Outcome
                  </label>
                  <textarea
                    required
                    minLength={5}
                    rows={2}
                    value={expectedOutcome}
                    onChange={(e) => setExpectedOutcome(e.target.value)}
                    placeholder="Target reduction in repeat ward complaints within verification window..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Target Deadline
                    </label>
                    <input
                      required
                      type="date"
                      value={deadlineDate}
                      onChange={(e) => setDeadlineDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Baseline Recurrence (optional)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={baselineInput}
                      onChange={(e) => setBaselineInput(e.target.value)}
                      placeholder="Auto from cluster if blank"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md"
                  >
                    {creating ? "Creating..." : "Create Intervention"}
                  </button>
                </div>
              </form>
            )}
        </div>
      </AnimatedModal>

      {/* Verify Effectiveness Modal */}
      <AnimatedModal
        open={Boolean(verifyingTarget && canVerify)}
        onClose={() => setVerifyingTarget(null)}
        ariaLabel={
          verifyingTarget
            ? `Verify Effectiveness ${verifyingTarget.interventionId}`
            : "Verify Effectiveness"
        }
      >
        {verifyingTarget ? (
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                Verify Effectiveness · {verifyingTarget.interventionId}
              </h2>
              <button
                type="button"
                onClick={() => setVerifyingTarget(null)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSubmitVerification(e)}
              className="space-y-3"
            >
              {verifyError ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                  {verifyError}
                </div>
              ) : null}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 space-y-1">
                <div>
                  Baseline Recurrence:{" "}
                  <span className="font-mono font-semibold">
                    {verifyingTarget.baselineRecurrence}
                  </span>
                </div>
                <div>
                  Verification writes{" "}
                  <span className="font-mono">
                    measurementSource: &apos;caller_reported&apos;
                  </span>{" "}
                  under Starter Tier rules and requires post-fix recurrence strictly
                  below baseline plus valid cluster grievance evidence IDs.
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoMeasureFromCluster}
                  onChange={(e) => setAutoMeasureFromCluster(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  Auto-measure post-intervention recurrence &amp; cluster grievance
                  evidence IDs from stored Firestore records after{" "}
                  {verifyingTarget.completedAt?.slice(0, 10) ?? "completion"}
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Verification Window (Days, 7–365)
                  </label>
                  <input
                    required
                    type="number"
                    min={7}
                    max={365}
                    value={verificationWindowDays}
                    onChange={(e) => setVerificationWindowDays(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Post-Intervention Recurrence{" "}
                    {autoMeasureFromCluster ? "(optional override)" : "(required)"}
                  </label>
                  <input
                    required={!autoMeasureFromCluster}
                    type="number"
                    min={0}
                    max={Math.max(0, verifyingTarget.baselineRecurrence - 1)}
                    value={postRecurrenceInput}
                    onChange={(e) => setPostRecurrenceInput(e.target.value)}
                    placeholder={`< ${verifyingTarget.baselineRecurrence}`}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Verification Evidence Grievance IDs (comma-separated)
                </label>
                <input
                  type="text"
                  value={evidenceIdsInput}
                  onChange={(e) => setEvidenceIdsInput(e.target.value)}
                  placeholder={
                    autoMeasureFromCluster
                      ? "Optional — auto-populated from cluster grievances"
                      : "GRV-..., GRV-..."
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Effectiveness Summary (min 10 chars)
                </label>
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  value={effectivenessSummary}
                  onChange={(e) => setEffectivenessSummary(e.target.value)}
                  placeholder="Summarize observed recurrence drop and field verification findings..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyingTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={verifying}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-md"
                >
                  {verifying ? "Verifying..." : "Confirm Verified Effective"}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </AnimatedModal>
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
