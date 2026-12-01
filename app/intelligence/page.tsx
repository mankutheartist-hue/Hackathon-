"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SyntheticDataBanner,
} from "@/components/ui/DataStates";
import { SemanticStatus, riskTone } from "@/components/ui/RiskIndicator";
import { gripFrontendService } from "@/services/api/grip-client";
import type { ClusterRecord, RiskLevel } from "@/types/frontend";

function IntelligenceContent() {
  const searchParams = useSearchParams();
  const initialClusterParam = searchParams.get("cluster");

  const [clusters, setClusters] = useState<ClusterRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [riskFilter, setRiskFilter] = useState<"all" | RiskLevel>("all");
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(
    initialClusterParam
  );

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const items = await gripFrontendService.listClusters();
        if (active) {
          setClusters(items);
          setSelectedClusterId((prev) => prev ?? items[0]?.clusterId ?? null);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load clusters."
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
    () => Array.from(new Set(clusters.map((c) => c.departmentName))).sort(),
    [clusters]
  );

  const districts = useMemo(
    () => Array.from(new Set(clusters.flatMap((c) => c.affectedDistricts))).sort(),
    [clusters]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clusters.filter((c) => {
      if (departmentFilter !== "all" && c.departmentName !== departmentFilter) {
        return false;
      }
      if (
        districtFilter !== "all" &&
        !c.affectedDistricts.includes(districtFilter)
      ) {
        return false;
      }
      if (riskFilter !== "all" && c.riskLevel !== riskFilter) {
        return false;
      }
      if (q) {
        const hay = `${c.clusterId} ${c.title} ${c.serviceCategory} ${c.issueCategory} ${c.affectedWards.join(" ")}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [clusters, searchQuery, departmentFilter, districtFilter, riskFilter]);

  const activeCluster = useMemo(() => {
    return (
      filtered.find((c) => c.clusterId === selectedClusterId) ??
      filtered[0] ??
      null
    );
  }, [filtered, selectedClusterId]);

  const resetFilters = () => {
    setSearchQuery("");
    setDepartmentFilter("all");
    setDistrictFilter("all");
    setRiskFilter("all");
  };

  return (
    <AppShell
      pageTitle="Pattern Intelligence"
      pageSubtitle="Detected recurring grievance clusters grouped by service failure pattern, geographic spread, reopen rate, and weighted recurrence risk score."
    >
      <SyntheticDataBanner
        scopeLabel={`${filtered.length} active pattern cluster(s) · Detection window: 28 Sep – 26 Nov 2026`}
      />

      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-md p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search cluster ID, pattern, or ward..."
              aria-label="Search clusters"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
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
        <ErrorState message={error} />
      ) : loading ? (
        <LoadingSkeleton rows={6} columns={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No clusters match the selected criteria"
          description="Adjust risk level, district, or department filters to inspect other recurring patterns."
          actionLabel="Reset Filters"
          onAction={resetFilters}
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
                    <th className="py-3 px-3">Location</th>
                    <th className="py-3 px-3 text-right">Complaints</th>
                    <th className="py-3 px-3 text-right">Trend</th>
                    <th className="py-3 px-3">Risk</th>
                    <th className="py-3 px-4 text-right">Detected</th>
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
                            {cluster.departmentName} · {cluster.serviceCategory}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                          {cluster.affectedDistricts.join(", ")}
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
                            {cluster.growthRate > 0 ? `+${cluster.growthRate}%` : `${cluster.growthRate}%`}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <SemanticStatus
                            label={`${cluster.riskLevel.charAt(0).toUpperCase() + cluster.riskLevel.slice(1)} · ${cluster.riskScore}`}
                            tone={riskTone(cluster.riskLevel)}
                          />
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {cluster.firstDetectedAt}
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
                    Detected {activeCluster.firstDetectedAt} · Last{" "}
                    {activeCluster.lastDetectedAt}
                  </span>
                </div>
                <h2 className="mt-1.5 text-base font-semibold text-slate-900">
                  {activeCluster.title}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {activeCluster.departmentName} · {activeCluster.serviceCategory} ·{" "}
                  {activeCluster.issueCategory}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center bg-slate-50 border border-slate-200 rounded-md p-3">
                <div>
                  <div className="text-[11px] text-slate-500">Related Count</div>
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
                  <div className="text-[11px] text-slate-500">Reopen Rate</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {Math.round(activeCluster.reopenRate * 100)}%
                  </div>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-700 mb-2">
                  Affected Locations & Wards
                </div>
                <div className="text-sm text-slate-800">
                  {activeCluster.affectedDistricts.join(", ")} —{" "}
                  <span className="text-slate-600">
                    {activeCluster.affectedWards.join(", ")}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-700 mb-2">
                  Weekly Recurrence Trajectory (Nov 2026)
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {activeCluster.weeklyCounts.map((w) => (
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

              <div>
                <div className="text-xs font-medium text-slate-700 mb-1.5">
                  Sample Linked Grievance IDs
                </div>
                <div className="text-xs font-mono text-slate-700 leading-relaxed">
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
