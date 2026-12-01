"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, RefreshCw, Search, Sparkles } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AppShell } from "@/components/layout/AppShell";
import {
  DataSourceBanner,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/DataStates";
import { ToastBanner } from "@/components/ui/MotionPrimitives";
import { SemanticStatus, riskTone } from "@/components/ui/RiskIndicator";
import type { ClusterDoc, ClusterStatus } from "@/schemas";
import {
  clusterRecordToDoc,
  gripFrontendService,
  gripLiveApi,
} from "@/services/api/grip-client";
import type { ClusterRecord, RiskLevel } from "@/types/frontend";

interface DuplicatePairView {
  grievanceIdA: string;
  grievanceIdB: string;
  department: string;
  district: string;
  category: string;
  similarityScore: number;
  signals: string[];
}

function IntelligenceContent() {
  const searchParams = useSearchParams();
  const initialClusterParam = searchParams.get("cluster");

  const { authStatus, permissions, dataMode, getIdToken } = useAuth();
  const isLive = dataMode === "live" && authStatus === "active";
  const canManageClusters = Boolean(isLive && permissions?.canManageClusters);

  const [liveClusters, setLiveClusters] = useState<ClusterDoc[]>([]);
  const [syntheticClusters, setSyntheticClusters] = useState<ClusterRecord[]>([]);
  const [duplicatePairs, setDuplicatePairs] = useState<DuplicatePairView[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [detectNotice, setDetectNotice] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [riskFilter, setRiskFilter] = useState<"all" | RiskLevel>("all");
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(
    initialClusterParam
  );
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadClusters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!isLive) {
        const items = await gripFrontendService.listClusters();
        setSyntheticClusters(items);
        setLiveClusters(items.map(clusterRecordToDoc));
        setSelectedClusterId((prev) => prev ?? items[0]?.clusterId ?? null);
        setLoading(false);
        return;
      }

      const token = await getIdToken();
      if (!token) {
        setError("Missing authentication token.");
        setLoading(false);
        return;
      }
      const res = await gripLiveApi.listClusters(token, 100);
      if (!res.ok || !res.data) {
        setError(res.error ?? "Failed to load clusters from Firestore.");
      } else {
        setLiveClusters(res.data.clusters);
        setSelectedClusterId(
          (prev) => prev ?? res.data!.clusters[0]?.clusterId ?? null
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load clusters."
      );
    } finally {
      setLoading(false);
    }
  }, [getIdToken, isLive]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadClusters();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadClusters]);

  const handleRunDetection = async () => {
    setDetecting(true);
    setDetectNotice(null);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.detectPatterns(token, {
        persist: true,
        linkGrievances: true,
        minGroupSize: 2,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Pattern detection failed.");
      } else {
        setDuplicatePairs(res.data.duplicatePairs);
        setDetectNotice(
          `Analyzed ${res.data.analyzedGrievances} live grievance(s): persisted ${res.data.persistedClusters.length} cluster(s), found ${res.data.duplicatePairs.length} near-duplicate pair(s), linked ${res.data.linkedGrievanceIds.length} grievance(s).`
        );
        await loadClusters();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pattern detection failed.");
    } finally {
      setDetecting(false);
    }
  };

  const handleStatusChange = async (
    clusterId: string,
    nextStatus: ClusterStatus
  ) => {
    setUpdatingStatus(true);
    setError(null);
    setDetectNotice(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.updateCluster(token, clusterId, {
        status: nextStatus,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Failed to update cluster status.");
      } else {
        setLiveClusters((prev) =>
          prev.map((c) => (c.clusterId === clusterId ? res.data!.cluster : c))
        );
        setDetectNotice(
          `Updated cluster ${clusterId} status to '${res.data.cluster.status}'.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update cluster status."
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const departments = useMemo(
    () => Array.from(new Set(liveClusters.map((c) => c.department))).sort(),
    [liveClusters]
  );

  const districts = useMemo(
    () => Array.from(new Set(liveClusters.map((c) => c.district))).sort(),
    [liveClusters]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveClusters.filter((c) => {
      if (departmentFilter !== "all" && c.department !== departmentFilter) {
        return false;
      }
      if (districtFilter !== "all" && c.district !== districtFilter) {
        return false;
      }
      if (riskFilter !== "all" && c.riskLevel !== riskFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${c.clusterId} ${c.title} ${c.category} ${c.department} ${c.district}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [liveClusters, searchQuery, departmentFilter, districtFilter, riskFilter]);

  const activeCluster = useMemo(() => {
    const targetId = selectedClusterId ?? initialClusterParam;
    return (
      filtered.find((c) => c.clusterId === targetId) ??
      filtered[0] ??
      null
    );
  }, [filtered, selectedClusterId, initialClusterParam]);

  const activeSyntheticMeta = useMemo(() => {
    if (isLive || !activeCluster) return null;
    return (
      syntheticClusters.find((c) => c.clusterId === activeCluster.clusterId) ??
      null
    );
  }, [activeCluster, isLive, syntheticClusters]);

  const resetFilters = () => {
    setSearchQuery("");
    setDepartmentFilter("all");
    setDistrictFilter("all");
    setRiskFilter("all");
  };

  return (
    <AppShell
      pageTitle="Pattern Intelligence"
      pageSubtitle="Detected recurring grievance clusters grouped by service failure pattern, district, reopen rate, and multi-signal duplicate similarity."
      headerActions={
        canManageClusters ? (
          <button
            type="button"
            disabled={detecting}
            onClick={() => void handleRunDetection()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md whitespace-nowrap"
          >
            {detecting ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {detecting
              ? "Detecting Patterns..."
              : "Run Pattern & Duplicate Detection"}
          </button>
        ) : undefined
      }
    >
      <DataSourceBanner
        scopeLabel={`${filtered.length} ${isLive ? "Live Firestore" : "synthetic"} pattern cluster(s)`}
      />

      <ToastBanner message={detectNotice} onDismiss={() => setDetectNotice(null)} />

      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-md p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search cluster ID, pattern, or district..."
              aria-label="Search clusters"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div className="lg:col-span-3">
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              aria-label="Filter by department"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              aria-label="Filter by district"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="all">All Districts</option>
              {districts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as "all" | RiskLevel)}
              aria-label="Filter by risk level"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="all">All Risk Levels</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="lg:col-span-1">
            <button
              type="button"
              onClick={resetFilters}
              className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              Reset
            </button>
          </div>
        </div>
      </section>

      {error ? (
        <ErrorState message={error} onRetry={() => void loadClusters()} />
      ) : loading ? (
        <LoadingSkeleton rows={6} columns={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No clusters match the selected criteria"
          description={
            liveClusters.length === 0 && isLive
              ? "No pattern clusters saved in Firestore yet. Import or create grievances, then click 'Run Pattern & Duplicate Detection'."
              : "Adjust risk level, district, or department filters to inspect other recurring patterns."
          }
          actionLabel={liveClusters.length > 0 ? "Reset Filters" : undefined}
          onAction={liveClusters.length > 0 ? resetFilters : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Cluster Table */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Cluster</th>
                    <th className="py-3 px-3">District</th>
                    <th className="py-3 px-3 text-right">Count</th>
                    <th className="py-3 px-3 text-right">Growth</th>
                    <th className="py-3 px-3">Risk</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((cluster) => {
                    const isSelected =
                      activeCluster?.clusterId === cluster.clusterId;
                    return (
                      <tr
                        key={cluster.clusterId}
                        onClick={() => setSelectedClusterId(cluster.clusterId)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? "bg-blue-50/70" : "hover:bg-slate-50/80"
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs font-medium text-blue-700">
                            {cluster.clusterId}
                          </div>
                          <div className="font-medium text-slate-900 mt-0.5 line-clamp-1">
                            {cluster.title}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {cluster.department} · {cluster.category}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                          {cluster.district}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                          {cluster.complaintCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                          <span
                            className={
                              cluster.growthRate > 0
                                ? "text-red-700"
                                : "text-emerald-700"
                            }
                          >
                            {cluster.growthRate > 0
                              ? `+${cluster.growthRate}%`
                              : `${cluster.growthRate}%`}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <SemanticStatus
                            label={`${cluster.riskLevel.charAt(0).toUpperCase() + cluster.riskLevel.slice(1)} · ${cluster.riskScore}`}
                            tone={riskTone(cluster.riskLevel)}
                          />
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 whitespace-nowrap">
                          {cluster.status}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cluster Detail Inspector */}
          {activeCluster ? (
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-5">
              <div className="pb-4 border-b border-slate-200">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono font-medium text-blue-700">
                    {activeCluster.clusterId}
                  </span>
                  <span className="font-mono tabular-nums">
                    Updated {activeCluster.updatedAt.slice(0, 10)}
                  </span>
                </div>
                <h2 className="mt-1.5 text-base font-semibold text-slate-900">
                  {activeCluster.title}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {activeCluster.department} · {activeCluster.category} ·{" "}
                  {activeCluster.district}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center bg-slate-50 border border-slate-200 rounded-md p-3">
                <div>
                  <div className="text-[11px] text-slate-500">Complaints</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {activeCluster.complaintCount}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Recurrence</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {Math.round(activeCluster.recurrenceRate * 100)}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Risk Score</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {activeCluster.riskScore}
                  </div>
                </div>
              </div>

              {canManageClusters ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700">
                    Cluster Lifecycle Status:
                  </span>
                  <select
                    disabled={updatingStatus}
                    value={activeCluster.status}
                    onChange={(e) =>
                      void handleStatusChange(
                        activeCluster.clusterId,
                        e.target.value as ClusterStatus
                      )
                    }
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded text-xs"
                  >
                    <option value="active">active</option>
                    <option value="under_investigation">under_investigation</option>
                    <option value="mitigating">mitigating</option>
                    <option value="resolved">resolved</option>
                  </select>
                </div>
              ) : null}

              {activeSyntheticMeta ? (
                <div>
                  <div className="text-xs font-medium text-slate-700 mb-2">
                    Weekly Recurrence Trajectory
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {activeSyntheticMeta.weeklyCounts.map((w) => (
                      <div
                        key={w.week}
                        className="border border-slate-200 rounded-md p-2 text-center"
                      >
                        <div className="text-[11px] text-slate-500">{w.week}</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                          {w.count}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <div className="text-xs font-medium text-slate-700 mb-1.5">
                  Linked Grievance IDs ({activeCluster.grievanceIds.length})
                </div>
                <div className="text-xs font-mono text-slate-700 leading-relaxed break-all">
                  {activeCluster.grievanceIds.join("  ·  ")}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
                <Link
                  href={`/root-causes?cluster=${encodeURIComponent(activeCluster.clusterId)}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                >
                  Inspect Root-Cause Lab
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href={`/prevention?cluster=${encodeURIComponent(activeCluster.clusterId)}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  Track Interventions
                </Link>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Multi-Signal Near-Duplicate Pairs Panel (from live detection run) */}
      {duplicatePairs.length > 0 ? (
        <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Detected Near-Duplicate Grievance Pairs ({duplicatePairs.length})
            </h2>
            <p className="text-xs text-slate-500">
              Multi-signal pairing across department, geography, category, ward, temporal proximity, and multilingual token overlap.
            </p>
          </div>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
            {duplicatePairs.slice(0, 12).map((p, idx) => (
              <div
                key={`${p.grievanceIdA}-${p.grievanceIdB}-${idx}`}
                className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <span className="font-mono font-medium text-blue-700">
                    {p.grievanceIdA}
                  </span>{" "}
                  ↔{" "}
                  <span className="font-mono font-medium text-blue-700">
                    {p.grievanceIdB}
                  </span>
                  <div className="text-slate-600 mt-0.5">
                    {p.district} · {p.department} · {p.signals.join(" · ")}
                  </div>
                </div>
                <span className="font-mono font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                  {Math.round(p.similarityScore * 100)}% Match
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </AppShell>
  );
}

export default function IntelligencePage() {
  return (
    <Suspense
      fallback={
        <AppShell pageTitle="Pattern Intelligence">
          <LoadingSkeleton rows={6} columns={5} />
        </AppShell>
      }
    >
      <IntelligenceContent />
    </Suspense>
  );
}
