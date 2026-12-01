"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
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
import { AnimatedModal, ToastBanner } from "@/components/ui/MotionPrimitives";
import { SemanticStatus, type SemanticTone } from "@/components/ui/RiskIndicator";
import type {
  ClusterDoc,
  RootCauseReportDoc,
  RootCauseValidationStatus,
} from "@/schemas";
import { gripFrontendService, gripLiveApi } from "@/services/api/grip-client";
import type { HumanValidationStatus, RootCauseReport } from "@/types/frontend";

function validationLabel(status: HumanValidationStatus | RootCauseValidationStatus): {
  label: string;
  tone: SemanticTone;
} {
  switch (status) {
    case "approved":
      return { label: "Verified Cause (Approved)", tone: "positive" };
    case "needs_investigation":
      return { label: "Further Investigation Requested", tone: "high" };
    case "rejected":
      return { label: "Hypothesis Rejected", tone: "critical" };
    default:
      return { label: "AI Hypothesis (Unverified)", tone: "medium" };
  }
}

function isFallbackReport(report: RootCauseReportDoc): boolean {
  return report.probableCauses.some((c) => c.includes("[Deterministic Baseline]"));
}

function RootCausesContent() {
  const searchParams = useSearchParams();
  const clusterQuery = searchParams.get("cluster");
  const { user, profile, permissions, authStatus, dataMode, getIdToken } = useAuth();
  const isLive = dataMode === "live" && authStatus === "active";
  const canValidate = Boolean(isLive && permissions?.canValidateRootCauses);

  // Live state
  const [liveReports, setLiveReports] = useState<RootCauseReportDoc[]>([]);
  const [liveClusters, setLiveClusters] = useState<ClusterDoc[]>([]);
  const [selectedLiveId, setSelectedLiveId] = useState<string | null>(null);

  // Synthetic state
  const [syntheticReports, setSyntheticReports] = useState<RootCauseReport[]>([]);
  const [selectedSyntheticId, setSelectedSyntheticId] = useState<string | null>(null);
  const [validationNotes, setValidationNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [generationMeta, setGenerationMeta] = useState<{
    generationMode: "gemini_3_1_flash_lite" | "deterministic_baseline_fallback";
    modelUsed: string;
    disclaimer: string;
    evidenceGrievanceCount: number;
  } | null>(null);
  const [savingValidation, setSavingValidation] = useState(false);

  // Generate AI report modal state
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [genClusterId, setGenClusterId] = useState(clusterQuery ?? "");
  const [genFallbackOnly, setGenFallbackOnly] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!isLive) {
        const items = await gripFrontendService.listRootCauseReports();
        setSyntheticReports(items);
        const matching = clusterQuery
          ? items.find((r) => r.clusterId === clusterQuery)
          : undefined;
        setSelectedSyntheticId(matching?.reportId ?? items[0]?.reportId ?? null);
        setLoading(false);
        return;
      }

      const token = await getIdToken();
      if (!token) {
        setError("Missing authentication token.");
        setLoading(false);
        return;
      }

      const [reportsRes, clustersRes] = await Promise.all([
        gripLiveApi.listRootCauses(token, clusterQuery ?? undefined),
        gripLiveApi.listClusters(token, 100),
      ]);

      if (!reportsRes.ok || !reportsRes.data) {
        setError(reportsRes.error ?? "Failed to load root-cause reports.");
      } else {
        setLiveReports(reportsRes.data.reports);
        const matching = clusterQuery
          ? reportsRes.data.reports.find((r) => r.clusterId === clusterQuery)
          : undefined;
        setSelectedLiveId(
          (prev) =>
            matching?.reportId ??
            (prev && reportsRes.data!.reports.some((r) => r.reportId === prev)
              ? prev
              : reportsRes.data!.reports[0]?.reportId ?? null)
        );
      }

      if (clustersRes.ok && clustersRes.data) {
        setLiveClusters(clustersRes.data.clusters);
        setGenClusterId((prev) => {
          if (clusterQuery) return clusterQuery;
          if (prev && clustersRes.data!.clusters.some((c) => c.clusterId === prev)) {
            return prev;
          }
          return clustersRes.data!.clusters[0]?.clusterId ?? "";
        });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load root-cause reports."
      );
    } finally {
      setLoading(false);
    }
  }, [clusterQuery, getIdToken, isLive]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const clusterMap = useMemo(() => {
    const map = new Map<string, ClusterDoc>();
    for (const c of liveClusters) {
      map.set(c.clusterId, c);
    }
    return map;
  }, [liveClusters]);

  const activeLiveReport = useMemo(() => {
    return (
      liveReports.find((r) => r.reportId === selectedLiveId) ??
      liveReports[0] ??
      null
    );
  }, [liveReports, selectedLiveId]);

  const activeSyntheticReport = useMemo(() => {
    return (
      syntheticReports.find((r) => r.reportId === selectedSyntheticId) ??
      syntheticReports[0] ??
      null
    );
  }, [syntheticReports, selectedSyntheticId]);

  const handleGenerateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genClusterId) {
      setGenerateError("Select a cluster before generating a root-cause report.");
      return;
    }
    setGenerating(true);
    setGenerateError(null);
    setActionNotice(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.generateRootCause(token, {
        clusterId: genClusterId,
        persist: true,
        useFallbackOnly: genFallbackOnly,
      });
      if (!res.ok || !res.data) {
        setGenerateError(res.error ?? "Failed to generate root-cause report.");
      } else {
        setLiveReports((prev) => [res.data!.report, ...prev]);
        setSelectedLiveId(res.data.report.reportId);
        setGenerationMeta({
          generationMode: res.data.generationMode,
          modelUsed: res.data.modelUsed,
          disclaimer: res.data.disclaimer,
          evidenceGrievanceCount: res.data.evidenceGrievanceCount,
        });
        setActionNotice(
          `Saved report ${res.data.report.reportId} (${res.data.generationMode === "gemini_3_1_flash_lite" ? "Gemini 3.1 Flash Lite" : "Deterministic Baseline Fallback"}) from ${res.data.evidenceGrievanceCount} linked grievance(s).`
        );
        setShowGenerateModal(false);
      }
    } catch (err) {
      setGenerateError(
        err instanceof Error ? err.message : "Failed to generate root-cause report."
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleLiveValidation = async (nextStatus: RootCauseValidationStatus) => {
    if (!activeLiveReport) return;
    setSavingValidation(true);
    setError(null);
    setActionNotice(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.updateRootCause(
        token,
        activeLiveReport.reportId,
        { validationStatus: nextStatus }
      );
      if (!res.ok || !res.data) {
        setError(res.error ?? "Failed to update validation status.");
      } else {
        setLiveReports((prev) =>
          prev.map((r) =>
            r.reportId === res.data!.report.reportId ? res.data!.report : r
          )
        );
        setActionNotice(
          `Updated ${res.data.report.reportId} validation status to '${res.data.report.validationStatus}'.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update validation status."
      );
    } finally {
      setSavingValidation(false);
    }
  };

  const handleSyntheticValidation = async (status: HumanValidationStatus) => {
    if (!activeSyntheticReport) return;
    setSavingValidation(true);
    try {
      const validator =
        user?.displayName || user?.email || "Reviewer (Demo Session)";
      const updated = await gripFrontendService.updateRootCauseValidation(
        activeSyntheticReport,
        status,
        validationNotes,
        validator
      );
      setSyntheticReports((prev) =>
        prev.map((r) => (r.reportId === updated.reportId ? updated : r))
      );
      setValidationNotes("");
    } finally {
      setSavingValidation(false);
    }
  };

  const isSelfAuthoredLive = Boolean(
    activeLiveReport &&
      profile &&
      profile.role !== "admin" &&
      activeLiveReport.createdBy === profile.uid
  );
  const isApprovedLockedForNonAdmin = Boolean(
    activeLiveReport &&
      activeLiveReport.validationStatus === "approved" &&
      profile?.role !== "admin"
  );

  return (
    <AppShell
      pageTitle="Root-Cause Investigation Lab"
      pageSubtitle="Generate and review Gemini 3.1 Flash Lite causal hypotheses, Five Whys chains, supporting/contradictory evidence, and human verification status."
      headerActions={
        canValidate ? (
          <button
            type="button"
            onClick={() => {
              setActionNotice(null);
              setGenerateError(null);
              setShowGenerateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Generate AI Root-Cause Report
          </button>
        ) : undefined
      }
    >
      <DataSourceBanner
        scopeLabel={
          isLive
            ? `${liveReports.length} Live Firestore Report(s)${clusterQuery ? ` · Cluster ${clusterQuery}` : ""}`
            : "AI-Generated Hypotheses Clearly Separated From Verified Causes (Synthetic Demo)"
        }
      />

      {clusterQuery ? (
        <div className="flex items-center justify-between gap-3 px-4 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700">
          <span>
            Filtered to cluster{" "}
            <span className="font-mono font-semibold text-blue-700">
              {clusterQuery}
            </span>
          </span>
          <Link
            href="/root-causes"
            className="text-blue-700 font-medium hover:underline"
          >
            Show All Clusters
          </Link>
        </div>
      ) : null}

      <ToastBanner message={actionNotice} onDismiss={() => setActionNotice(null)} />

      {generationMeta ? (
        <div
          className={`p-3.5 rounded-md border text-xs flex flex-wrap items-start justify-between gap-2 ${
            generationMeta.generationMode === "gemini_3_1_flash_lite"
              ? "bg-blue-50/70 border-blue-200 text-blue-950"
              : "bg-amber-50/80 border-amber-200 text-amber-950"
          }`}
        >
          <div className="space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" />
              <span>
                {generationMeta.generationMode === "gemini_3_1_flash_lite"
                  ? "AI Hypothesis (Unverified) · Gemini 3.1 Flash Lite"
                  : "Deterministic Baseline Fallback (Not AI-Generated)"}
              </span>
            </div>
            <p>{generationMeta.disclaimer}</p>
          </div>
          <span className="font-mono text-[11px] px-2 py-0.5 bg-white/80 border border-slate-200 rounded">
            {generationMeta.modelUsed} · {generationMeta.evidenceGrievanceCount} grievances
          </span>
        </div>
      ) : null}

      {error ? <ErrorState message={error} onRetry={() => void loadData()} /> : null}

      {loading ? (
        <LoadingSkeleton rows={6} columns={4} />
      ) : isLive ? (
        liveReports.length === 0 ? (
          <EmptyState
            title="No live root-cause reports found"
            description={
              liveClusters.length === 0
                ? "Run Pattern & Duplicate Detection in Pattern Intelligence first to create grievance clusters, then generate a root-cause investigation."
                : "Select a detected cluster to generate an AI-assisted or deterministic baseline root-cause investigation."
            }
            actionLabel={canValidate && liveClusters.length > 0 ? "Generate Root-Cause Report" : undefined}
            onAction={
              canValidate && liveClusters.length > 0
                ? () => setShowGenerateModal(true)
                : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Live Investigation Selector */}
            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-700">
                  Investigation Reports ({liveReports.length})
                </h2>
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {liveReports.map((report) => {
                  const isSelected = activeLiveReport?.reportId === report.reportId;
                  const valState = validationLabel(report.validationStatus);
                  const cluster = clusterMap.get(report.clusterId);
                  const fallbackFlag = isFallbackReport(report);
                  return (
                    <button
                      key={report.reportId}
                      type="button"
                      onClick={() => setSelectedLiveId(report.reportId)}
                      className={`w-full text-left p-4 transition-colors ${
                        isSelected ? "bg-blue-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-blue-700 font-medium">
                          {report.reportId}
                        </span>
                        <span className="font-mono text-slate-500">
                          {report.clusterId}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900">
                        {cluster?.title ?? `Cluster ${report.clusterId}`}
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {cluster
                          ? `${cluster.district} · ${cluster.department}`
                          : "Live Cluster"}{" "}
                        · Confidence{" "}
                        <span className="font-mono tabular-nums">
                          {Math.round(report.confidence * 100)}%
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <SemanticStatus label={valState.label} tone={valState.tone} />
                        {fallbackFlag ? (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            Deterministic Baseline
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Live Investigation Workspace */}
            {activeLiveReport ? (
              <div className="lg:col-span-8 space-y-6">
                {(() => {
                  const cluster = clusterMap.get(activeLiveReport.clusterId);
                  const fallbackFlag = isFallbackReport(activeLiveReport);
                  const valMeta = validationLabel(activeLiveReport.validationStatus);
                  return (
                    <>
                      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono text-blue-700 font-medium">
                                {activeLiveReport.reportId}
                              </span>
                              <span aria-hidden="true">·</span>
                              <Link
                                href={`/intelligence?cluster=${encodeURIComponent(activeLiveReport.clusterId)}`}
                                className="font-mono text-blue-700 hover:underline"
                              >
                                {activeLiveReport.clusterId}
                              </Link>
                              {cluster ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{cluster.department}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{cluster.district}</span>
                                </>
                              ) : null}
                            </div>
                            <h2 className="mt-1.5 text-lg font-semibold text-slate-900">
                              {cluster?.title ?? `Root-Cause Report for ${activeLiveReport.clusterId}`}
                            </h2>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <SemanticStatus label={valMeta.label} tone={valMeta.tone} />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs">
                          <div>
                            <span className="text-slate-500 block">Analysis Source</span>
                            <span className="font-semibold text-slate-900 mt-0.5 block">
                              {activeLiveReport.validationStatus === "approved"
                                ? "Verified Cause (Human Approved)"
                                : fallbackFlag
                                  ? "Deterministic Baseline Fallback (Not AI-Generated)"
                                  : "AI Hypothesis (Unverified)"}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Confidence</span>
                            <span className="font-mono font-semibold text-blue-700 mt-0.5 block tabular-nums">
                              {Math.round(activeLiveReport.confidence * 100)}%
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Author UID</span>
                            <span className="font-mono text-slate-800 mt-0.5 block truncate">
                              {activeLiveReport.createdBy}
                            </span>
                          </div>
                        </div>
                      </section>

                      {/* Probable Root Causes */}
                      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-base font-semibold text-slate-900">
                            Probable Root Causes
                          </h3>
                          <span className="text-xs text-slate-500">
                            {activeLiveReport.validationStatus === "approved"
                              ? "Approved for preventive intervention planning"
                              : "Remains an unverified hypothesis until human sign-off"}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {activeLiveReport.probableCauses.map((cause, idx) => (
                            <div
                              key={idx}
                              className="border border-slate-200 rounded-md p-4 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs text-slate-500">
                                  Hypothesis {idx + 1}
                                </span>
                                <SemanticStatus
                                  label={
                                    activeLiveReport.validationStatus === "approved"
                                      ? "Verified Cause"
                                      : activeLiveReport.validationStatus === "rejected"
                                        ? "Disputed"
                                        : fallbackFlag
                                          ? "Deterministic Baseline"
                                          : "AI Hypothesis (Unverified)"
                                  }
                                  tone={
                                    activeLiveReport.validationStatus === "approved"
                                      ? "positive"
                                      : activeLiveReport.validationStatus === "rejected"
                                        ? "critical"
                                        : "high"
                                  }
                                />
                              </div>
                              <p className="text-sm text-slate-800 leading-relaxed">
                                {cause}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* Five Whys */}
                      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                        <h3 className="text-base font-semibold text-slate-900">
                          Five Whys Causal Investigation
                        </h3>
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                          {activeLiveReport.fiveWhys.map((item, idx) => (
                            <div key={idx} className="p-4 space-y-1">
                              <div className="text-xs font-mono font-semibold text-blue-700">
                                Step {idx + 1}
                              </div>
                              <p className="text-sm text-slate-800 leading-relaxed">
                                {item}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* Supporting, Contradictory & Missing Info */}
                      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                            <span>Supporting & Contradictory Evidence</span>
                          </div>
                          <div>
                            <div className="text-xs font-medium text-slate-600 mb-1.5">
                              Supporting Signals ({activeLiveReport.supportingEvidence.length})
                            </div>
                            {activeLiveReport.supportingEvidence.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                No supporting citations recorded.
                              </p>
                            ) : (
                              <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                                {activeLiveReport.supportingEvidence.map((item, i) => (
                                  <li key={i}>{item}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div className="pt-3 border-t border-slate-100">
                            <div className="text-xs font-medium text-slate-600 mb-1.5">
                              Contradictory / Qualifying Evidence (
                              {activeLiveReport.contradictoryEvidence.length})
                            </div>
                            {activeLiveReport.contradictoryEvidence.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                No contradictory signals recorded.
                              </p>
                            ) : (
                              <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                                {activeLiveReport.contradictoryEvidence.map((item, i) => (
                                  <li key={i}>{item}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <HelpCircle className="w-4 h-4 text-amber-700" />
                            <span>Missing Information & Evidence Gaps</span>
                          </div>
                          {activeLiveReport.missingInformation.length === 0 ? (
                            <p className="text-xs text-slate-500">
                              No explicit information gaps logged.
                            </p>
                          ) : (
                            <ul className="space-y-2 text-xs text-slate-700 list-disc pl-4">
                              {activeLiveReport.missingInformation.map((gap, i) => (
                                <li key={i}>{gap}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </section>

                      {/* Human Validation Controls */}
                      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <ShieldAlert className="w-4 h-4 text-blue-700" />
                            <h3 className="text-base font-semibold text-slate-900">
                              Human Officer / Analyst Validation
                            </h3>
                          </div>
                          {activeLiveReport.validatedBy ? (
                            <span className="text-xs text-slate-500 font-mono">
                              Reviewed by {activeLiveReport.validatedBy}
                              {activeLiveReport.validatedAt
                                ? ` · ${activeLiveReport.validatedAt.slice(0, 10)}`
                                : ""}
                            </span>
                          ) : null}
                        </div>

                        {isSelfAuthoredLive ? (
                          <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
                            You authored this report ({profile?.uid}). Under GRIP Firestore Security Rules, non-admin analysts cannot self-approve their own root-cause report; another analyst or administrator must approve it before creating interventions.
                          </div>
                        ) : null}

                        {isApprovedLockedForNonAdmin ? (
                          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700">
                            This report is approved and locked against modification by non-administrators.
                          </div>
                        ) : null}

                        {canValidate ? (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={
                                  savingValidation ||
                                  isSelfAuthoredLive ||
                                  isApprovedLockedForNonAdmin ||
                                  activeLiveReport.validationStatus === "approved" ||
                                  activeLiveReport.validationStatus === "rejected"
                                }
                                onClick={() => void handleLiveValidation("approved")}
                                className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                              >
                                Approve as Verified Cause
                              </button>
                              <button
                                type="button"
                                disabled={
                                  savingValidation ||
                                  isApprovedLockedForNonAdmin ||
                                  activeLiveReport.validationStatus === "needs_investigation" ||
                                  activeLiveReport.validationStatus === "rejected"
                                }
                                onClick={() =>
                                  void handleLiveValidation("needs_investigation")
                                }
                                className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                              >
                                Request Further Investigation
                              </button>
                              <button
                                type="button"
                                disabled={
                                  savingValidation ||
                                  isApprovedLockedForNonAdmin ||
                                  activeLiveReport.validationStatus === "rejected"
                                }
                                onClick={() => void handleLiveValidation("rejected")}
                                className="px-4 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                              >
                                Reject Hypothesis
                              </button>
                              {(activeLiveReport.validationStatus === "rejected" ||
                                activeLiveReport.validationStatus ===
                                  "needs_investigation") ? (
                                <button
                                  type="button"
                                  disabled={savingValidation}
                                  onClick={() =>
                                    void handleLiveValidation("pending_review")
                                  }
                                  className="px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-md whitespace-nowrap"
                                >
                                  Return to Pending Review
                                </button>
                              ) : null}
                            </div>

                            <Link
                              href={`/prevention?cluster=${encodeURIComponent(activeLiveReport.clusterId)}`}
                              className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                            >
                              Open Linked Interventions →
                            </Link>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
                            <span>
                              Validation actions require an active Analyst or Administrator role.
                            </span>
                            <Link
                              href={`/prevention?cluster=${encodeURIComponent(activeLiveReport.clusterId)}`}
                              className="font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                            >
                              Open Linked Interventions →
                            </Link>
                          </div>
                        )}
                      </section>
                    </>
                  );
                })()}
              </div>
            ) : null}
          </div>
        )
      ) : syntheticReports.length === 0 ? (
        <EmptyState
          title="No root-cause investigations available"
          description="Select a detected recurring cluster in Pattern Intelligence to generate an investigation report."
        />
      ) : (
        /* Synthetic Demo Mode View */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xs font-semibold text-slate-700">
                Investigation Reports ({syntheticReports.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {syntheticReports.map((report) => {
                const isSelected =
                  activeSyntheticReport?.reportId === report.reportId;
                const valState = validationLabel(report.humanValidationStatus);
                return (
                  <button
                    key={report.reportId}
                    type="button"
                    onClick={() => setSelectedSyntheticId(report.reportId)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected ? "bg-blue-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-blue-700 font-medium">
                        {report.reportId}
                      </span>
                      <span className="font-mono text-slate-500">
                        {report.clusterId}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900">
                      {report.clusterTitle}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {report.districtSummary} · Confidence{" "}
                      <span className="font-mono tabular-nums">
                        {Math.round(report.confidence * 100)}%
                      </span>
                    </div>
                    <div className="mt-2">
                      <SemanticStatus
                        label={valState.label}
                        tone={valState.tone}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {activeSyntheticReport ? (
            <div className="lg:col-span-8 space-y-6">
              <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono text-blue-700 font-medium">
                        {activeSyntheticReport.reportId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        {activeSyntheticReport.clusterId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeSyntheticReport.departmentName}</span>
                    </div>
                    <h2 className="mt-1.5 text-lg font-semibold text-slate-900">
                      {activeSyntheticReport.clusterTitle}
                    </h2>
                  </div>
                  <SemanticStatus
                    label={
                      validationLabel(activeSyntheticReport.humanValidationStatus)
                        .label
                    }
                    tone={
                      validationLabel(activeSyntheticReport.humanValidationStatus)
                        .tone
                    }
                  />
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-700">
                    Identified Pattern Summary
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-800 leading-relaxed">
                    {activeSyntheticReport.problemSummary}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-700 mb-2">
                      Observed Operational Patterns
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {activeSyntheticReport.observedPatterns.map((pat, i) => (
                        <li key={i}>{pat}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">
                        AI Confidence Assessment
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-blue-700">
                        {Math.round(activeSyntheticReport.confidence * 100)}% (
                        {activeSyntheticReport.confidenceLabel})
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {activeSyntheticReport.confidenceExplanation}
                    </p>
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900">
                    Probable Root Causes
                  </h3>
                  <span className="text-xs text-slate-500">
                    Unverified items remain hypotheses until officer sign-off
                  </span>
                </div>

                <div className="space-y-3">
                  {activeSyntheticReport.probableRootCauses.map((cause) => {
                    const tone: SemanticTone =
                      cause.verificationState === "officer_verified"
                        ? "positive"
                        : cause.verificationState === "disputed"
                          ? "critical"
                          : "high";
                    const stateText =
                      cause.verificationState === "officer_verified"
                        ? "Verified Cause (Officer Confirmed)"
                        : cause.verificationState === "disputed"
                          ? "Disputed Hypothesis"
                          : "AI Hypothesis (Unverified)";
                    return (
                      <div
                        key={cause.hypothesisId}
                        className="border border-slate-200 rounded-md p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs text-slate-500">
                            {cause.hypothesisId}
                          </span>
                          <SemanticStatus label={stateText} tone={tone} />
                        </div>
                        <h4 className="text-sm font-semibold text-slate-900">
                          {cause.title}
                        </h4>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          {cause.explanation}
                        </p>
                        <div className="text-xs text-slate-500 font-mono">
                          Evidence Refs: {cause.evidenceRefs.join(", ")}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Five Whys Causal Investigation
                </h3>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {activeSyntheticReport.fiveWhysAnalysis.map((step) => (
                    <div key={step.level} className="p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-blue-700">
                          Why {step.level}
                        </span>
                        <span className="text-slate-500 font-mono">
                          {step.evidenceNote}
                        </span>
                      </div>
                      <div className="text-sm font-medium text-slate-900">
                        {step.question}
                      </div>
                      <p className="text-sm text-slate-700">{step.finding}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    <span>Supporting & Contradictory Evidence</span>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-600 mb-1.5">
                      Supporting Signals
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {activeSyntheticReport.supportingEvidence.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-600 mb-1.5">
                      Contradictory / Qualifying Evidence
                    </div>
                    {activeSyntheticReport.contradictoryEvidence.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No contradictory field records logged.
                      </p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                        {activeSyntheticReport.contradictoryEvidence.map(
                          (item, i) => (
                            <li key={i}>{item}</li>
                          )
                        )}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <HelpCircle className="w-4 h-4 text-amber-700" />
                    <span>Missing Information & Field Gaps</span>
                  </div>
                  <ul className="space-y-2 text-xs text-slate-700 list-disc pl-4">
                    {activeSyntheticReport.missingInformation.map((gap, i) => (
                      <li key={i}>{gap}</li>
                    ))}
                  </ul>
                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-600 mb-1.5">
                      Recommended Field Checks
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {activeSyntheticReport.recommendedInvestigations.map(
                        (rec, i) => (
                          <li key={i}>{rec}</li>
                        )
                      )}
                    </ul>
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-blue-700" />
                    <h3 className="text-base font-semibold text-slate-900">
                      Human Officer Validation (Demo Session)
                    </h3>
                  </div>
                  {activeSyntheticReport.validatedBy ? (
                    <span className="text-xs text-slate-500 font-mono">
                      Last reviewed by {activeSyntheticReport.validatedBy}
                    </span>
                  ) : null}
                </div>

                {activeSyntheticReport.validationNotes ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700">
                    <span className="font-medium text-slate-900">
                      Officer Note:{" "}
                    </span>
                    {activeSyntheticReport.validationNotes}
                  </div>
                ) : null}

                <div>
                  <label
                    htmlFor="validation-notes"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Verification Remarks (optional, demo session only)
                  </label>
                  <textarea
                    id="validation-notes"
                    rows={2}
                    value={validationNotes}
                    onChange={(e) => setValidationNotes(e.target.value)}
                    placeholder="Record field test confirmation, missing audit references, or reason for rejection..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingValidation}
                      onClick={() => void handleSyntheticValidation("approved")}
                      className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      Approve as Verified Cause
                    </button>
                    <button
                      type="button"
                      disabled={savingValidation}
                      onClick={() =>
                        void handleSyntheticValidation("needs_investigation")
                      }
                      className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      Request Further Investigation
                    </button>
                    <button
                      type="button"
                      disabled={savingValidation}
                      onClick={() => void handleSyntheticValidation("rejected")}
                      className="px-4 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      Reject Hypothesis
                    </button>
                  </div>

                  <Link
                    href={`/prevention?cluster=${encodeURIComponent(activeSyntheticReport.clusterId)}`}
                    className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                  >
                    Open Linked Interventions →
                  </Link>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Synthetic Demo Mode updates apply only in local browser session. Switch to Live Firestore Data for persistent investigations.
                  </span>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      )}

      {/* Generate AI Root-Cause Modal */}
      <AnimatedModal
        open={showGenerateModal && canValidate}
        onClose={() => setShowGenerateModal(false)}
        ariaLabel="Generate Root-Cause Investigation"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Generate Root-Cause Investigation
              </h2>
            </div>
              <button
                type="button"
                onClick={() => setShowGenerateModal(false)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {liveClusters.length === 0 ? (
              <div className="text-xs text-slate-700 space-y-3">
                <p>
                  No clusters exist in Live Firestore yet. Run pattern detection in Pattern Intelligence first.
                </p>
                <Link
                  href="/intelligence"
                  className="inline-flex items-center px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md"
                >
                  Go to Pattern Intelligence →
                </Link>
              </div>
            ) : (
              <form onSubmit={(e) => void handleGenerateReport(e)} className="space-y-4">
                {generateError ? (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                    {generateError}
                  </div>
                ) : null}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Live Cluster
                  </label>
                  <select
                    required
                    value={genClusterId}
                    onChange={(e) => setGenClusterId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    {liveClusters.map((c) => (
                      <option key={c.clusterId} value={c.clusterId}>
                        {c.clusterId} — {c.title} ({c.district} · {c.complaintCount} grievances)
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={genFallbackOnly}
                    onChange={(e) => setGenFallbackOnly(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    Use Deterministic Baseline Fallback Only (skip Gemini 3.1 Flash Lite; clearly labeled as non-AI baseline).
                  </span>
                </label>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-[11px] text-slate-600">
                  Generated reports are saved in <span className="font-mono">pending_review</span> status and strictly cite only stored cluster grievances.
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowGenerateModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={generating}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md"
                  >
                    {generating ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {generating ? "Analyzing Cluster..." : "Generate & Save Report"}
                  </button>
                </div>
              </form>
            )}
        </div>
      </AnimatedModal>
    </AppShell>
  );
}

export default function RootCausesPage() {
  return (
    <Suspense
      fallback={
        <AppShell pageTitle="Root-Cause Investigation Lab">
          <LoadingSkeleton rows={6} columns={4} />
        </AppShell>
      }
    >
      <RootCausesContent />
    </Suspense>
  );
}
