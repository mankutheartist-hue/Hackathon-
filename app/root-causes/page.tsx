"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SyntheticDataBanner,
} from "@/components/ui/DataStates";
import { SemanticStatus, type SemanticTone } from "@/components/ui/RiskIndicator";
import { gripFrontendService } from "@/services/api/grip-client";
import type {
  HumanValidationStatus,
  RootCauseReport,
} from "@/types/frontend";

function validationLabel(status: HumanValidationStatus): {
  label: string;
  tone: SemanticTone;
} {
  switch (status) {
    case "approved":
      return { label: "Verified by Officer", tone: "positive" };
    case "needs_investigation":
      return { label: "Further Investigation Requested", tone: "high" };
    case "rejected":
      return { label: "Hypothesis Rejected", tone: "critical" };
    default:
      return { label: "Pending Officer Review (AI Hypothesis)", tone: "medium" };
  }
}

function RootCausesContent() {
  const searchParams = useSearchParams();
  const clusterQuery = searchParams.get("cluster");
  const { user } = useAuth();

  const [reports, setReports] = useState<RootCauseReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [validationNotes, setValidationNotes] = useState("");
  const [savingValidation, setSavingValidation] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const items = await gripFrontendService.listRootCauseReports();
        if (active) {
          setReports(items);
          const matching = clusterQuery
            ? items.find((r) => r.clusterId === clusterQuery)
            : undefined;
          setSelectedReportId(matching?.reportId ?? items[0]?.reportId ?? null);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load root-cause reports."
          );
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [clusterQuery]);

  const activeReport = useMemo(() => {
    return (
      reports.find((r) => r.reportId === selectedReportId) ??
      reports[0] ??
      null
    );
  }, [reports, selectedReportId]);

  const handleValidationAction = async (status: HumanValidationStatus) => {
    if (!activeReport) return;
    setSavingValidation(true);
    try {
      const validator =
        user?.displayName || user?.email || "Reviewer (Phase 3 Session)";
      const updated = await gripFrontendService.updateRootCauseValidation(
        activeReport,
        status,
        validationNotes,
        validator
      );
      setReports((prev) =>
        prev.map((r) => (r.reportId === updated.reportId ? updated : r))
      );
      setValidationNotes("");
    } finally {
      setSavingValidation(false);
    }
  };

  return (
    <AppShell
      pageTitle="Root-Cause Investigation Lab"
      pageSubtitle="Inspect AI-synthesized root-cause hypotheses, Five Whys causal chains, supporting and contradictory evidence, and officer verification status."
    >
      <SyntheticDataBanner
        scopeLabel="AI-Generated Hypotheses Clearly Separated From Officer-Verified Causes"
        detail="Validation actions update Phase 3 session state only until Phase 7 backend persistence is enabled."
      />

      {error ? (
        <ErrorState message={error} />
      ) : loading ? (
        <LoadingSkeleton rows={6} columns={4} />
      ) : reports.length === 0 ? (
        <EmptyState
          title="No root-cause investigations available"
          description="Select a detected recurring cluster in Pattern Intelligence to generate an investigation report."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Investigation Selector */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xs font-semibold text-slate-700">
                Investigation Reports ({reports.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {reports.map((report) => {
                const isSelected = activeReport?.reportId === report.reportId;
                const valState = validationLabel(report.humanValidationStatus);
                return (
                  <button
                    key={report.reportId}
                    type="button"
                    onClick={() => setSelectedReportId(report.reportId)}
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

          {/* Investigation Workspace */}
          {activeReport ? (
            <div className="lg:col-span-8 space-y-6">
              {/* Pattern Summary & Verification Header */}
              <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono text-blue-700 font-medium">
                        {activeReport.reportId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{activeReport.clusterId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeReport.departmentName}</span>
                    </div>
                    <h2 className="mt-1.5 text-lg font-semibold text-slate-900">
                      {activeReport.clusterTitle}
                    </h2>
                  </div>
                  <SemanticStatus
                    label={validationLabel(activeReport.humanValidationStatus).label}
                    tone={validationLabel(activeReport.humanValidationStatus).tone}
                  />
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-700">
                    Identified Pattern Summary
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-800 leading-relaxed">
                    {activeReport.problemSummary}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-700 mb-2">
                      Observed Operational Patterns
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {activeReport.observedPatterns.map((pat, i) => (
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
                        {Math.round(activeReport.confidence * 100)}% ({activeReport.confidenceLabel})
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {activeReport.confidenceExplanation}
                    </p>
                  </div>
                </div>
              </section>

              {/* Probable Root Causes (AI Hypotheses vs Verified) */}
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
                  {activeReport.probableRootCauses.map((cause) => {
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

              {/* Five Whys Investigation */}
              <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Five Whys Causal Investigation
                </h3>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {activeReport.fiveWhysAnalysis.map((step) => (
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

              {/* Supporting, Contradictory & Missing Information */}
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
                      {activeReport.supportingEvidence.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-600 mb-1.5">
                      Contradictory / Qualifying Evidence
                    </div>
                    {activeReport.contradictoryEvidence.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No contradictory field records logged.
                      </p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                        {activeReport.contradictoryEvidence.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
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
                    {activeReport.missingInformation.map((gap, i) => (
                      <li key={i}>{gap}</li>
                    ))}
                  </ul>
                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-600 mb-1.5">
                      Recommended Field Checks
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {activeReport.recommendedInvestigations.map((rec, i) => (
                        <li key={i}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>

              {/* Human Officer Validation Controls */}
              <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-blue-700" />
                    <h3 className="text-base font-semibold text-slate-900">
                      Human Officer Validation
                    </h3>
                  </div>
                  {activeReport.validatedBy ? (
                    <span className="text-xs text-slate-500 font-mono">
                      Last reviewed by {activeReport.validatedBy}
                    </span>
                  ) : null}
                </div>

                {activeReport.validationNotes ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700">
                    <span className="font-medium text-slate-900">
                      Officer Note:{" "}
                    </span>
                    {activeReport.validationNotes}
                  </div>
                ) : null}

                <div>
                  <label
                    htmlFor="validation-notes"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Verification Remarks (optional)
                  </label>
                  <textarea
                    id="validation-notes"
                    rows={2}
                    value={validationNotes}
                    onChange={(e) => setValidationNotes(e.target.value)}
                    placeholder="Record field test confirmation, missing audit references, or reason for rejection..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingValidation}
                      onClick={() => void handleValidationAction("approved")}
                      className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      Approve as Verified Cause
                    </button>
                    <button
                      type="button"
                      disabled={savingValidation}
                      onClick={() =>
                        void handleValidationAction("needs_investigation")
                      }
                      className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      Request Further Investigation
                    </button>
                    <button
                      type="button"
                      disabled={savingValidation}
                      onClick={() => void handleValidationAction("rejected")}
                      className="px-4 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
                    >
                      Reject Hypothesis
                    </button>
                  </div>

                  <Link
                    href={`/prevention?cluster=${encodeURIComponent(activeReport.clusterId)}`}
                    className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                  >
                    Open Linked Interventions →
                  </Link>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Phase 3 validation updates apply to local session state;
                    server-side persistence is scheduled for Phase 7.
                  </span>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      )}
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
