"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, MapPin, Search } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AppShell } from "@/components/layout/AppShell";
import {
  DataSourceBanner,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/DataStates";
import { SemanticStatus } from "@/components/ui/RiskIndicator";
import {
  clusterRecordToDoc,
  computeLiveDistrictMetrics,
  grievanceRecordToDoc,
  gripFrontendService,
  gripLiveApi,
} from "@/services/api/grip-client";
import type { DistrictMetric } from "@/types/frontend";

type RegionFilter = "All" | DistrictMetric["regionZone"];

interface DistrictViewRow {
  district: string;
  division: string;
  regionZone: DistrictMetric["regionZone"];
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

export default function GeographicPage() {
  const { authStatus, dataMode, getIdToken } = useAuth();
  const isLive = dataMode === "live" && authStatus === "active";

  const [districts, setDistricts] = useState<DistrictViewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [regionFilter, setRegionFilter] = useState<RegionFilter>("All");
  const [districtSearch, setDistrictSearch] = useState("");
  const [selectedDistrictName, setSelectedDistrictName] =
    useState<string>("Bhopal");

  const loadGeographic = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!isLive) {
        const [gList, cList] = await Promise.all([
          gripFrontendService.listGrievances(),
          gripFrontendService.listClusters(),
        ]);
        const metrics = computeLiveDistrictMetrics(
          gList.map(grievanceRecordToDoc),
          cList.map(clusterRecordToDoc)
        );
        setDistricts(metrics);
        setSelectedDistrictName(metrics[0]?.district ?? "Bhopal");
        setLoading(false);
        return;
      }

      const token = await getIdToken();
      if (!token) {
        setError("Missing authentication token.");
        setLoading(false);
        return;
      }
      const [gRes, cRes] = await Promise.all([
        gripLiveApi.listGrievances(token, { limit: 250 }),
        gripLiveApi.listClusters(token, 100),
      ]);
      if (!gRes.ok) throw new Error(gRes.error ?? "Failed to load grievances.");
      if (!cRes.ok) throw new Error(cRes.error ?? "Failed to load clusters.");

      const metrics = computeLiveDistrictMetrics(
        gRes.data?.grievances ?? [],
        cRes.data?.clusters ?? []
      );
      setDistricts(metrics);
      setSelectedDistrictName(metrics[0]?.district ?? "");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load geographic metrics."
      );
    } finally {
      setLoading(false);
    }
  }, [getIdToken, isLive]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadGeographic();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadGeographic]);

  const filtered = useMemo(() => {
    const q = districtSearch.trim().toLowerCase();
    return districts.filter((d) => {
      if (regionFilter !== "All" && d.regionZone !== regionFilter) return false;
      if (q) {
        return `${d.district} ${d.division} ${d.dominantDepartment} ${d.hotspotWards.join(" ")}`
          .toLowerCase()
          .includes(q);
      }
      return true;
    });
  }, [districts, regionFilter, districtSearch]);

  const selectedDistrict = useMemo(() => {
    return (
      filtered.find((d) => d.district === selectedDistrictName) ??
      filtered[0] ??
      null
    );
  }, [filtered, selectedDistrictName]);

  return (
    <AppShell
      pageTitle="MP Geographic Intelligence"
      pageSubtitle="District and ward-level grievance concentration and recurring hotspot matrix across Madhya Pradesh (schematic non-GIS regional grouping)."
      headerActions={
        <div
          className="inline-flex items-center p-1 bg-slate-200/70 rounded-md overflow-x-auto max-w-full"
          role="group"
          aria-label="Filter by Madhya Pradesh zone"
        >
          {(["All", "North", "Central", "West", "East", "South"] as const).map(
            (zone) => (
              <button
                key={zone}
                type="button"
                onClick={() => setRegionFilter(zone)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  regionFilter === zone
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {zone}
              </button>
            )
          )}
        </div>
      }
    >
      <DataSourceBanner
        scopeLabel={
          isLive
            ? `Live Firestore District Aggregation (${districts.length} district(s))`
            : `Synthetic District Aggregation (${districts.length} district(s))`
        }
        detail="Schematic non-GIS district matrix computed dynamically from active grievances & clusters."
      />

      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={districtSearch}
            onChange={(e) => setDistrictSearch(e.target.value)}
            placeholder="Filter by district, division, ward, or department..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <span className="text-xs text-slate-500">
          {filtered.length} district(s) shown
        </span>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => void loadGeographic()} />
      ) : loading ? (
        <LoadingSkeleton rows={6} columns={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No districts match the selected filters"
          description={
            districts.length === 0 && isLive
              ? "No grievances or clusters exist in Live Firestore yet. Add or import grievances to populate district intelligence."
              : "Select All regions or clear the district search filter."
          }
          actionLabel="Reset Region & Search"
          onAction={() => {
            setRegionFilter("All");
            setDistrictSearch("");
          }}
        />
      ) : (
        <>
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Madhya Pradesh District Hotspot Matrix (Schematic)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select any district block to inspect ward hotspots, department patterns, and linked clusters.
                  </p>
                </div>
                <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                  {filtered.length} District(s)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filtered.map((dist) => {
                  const isSelected =
                    selectedDistrict?.district === dist.district;
                  const severityTone =
                    dist.recurrenceRate >= 75
                      ? "critical"
                      : dist.recurrenceRate >= 50
                        ? "high"
                        : dist.recurrenceRate > 0
                          ? "medium"
                          : "low";
                  return (
                    <button
                      key={dist.district}
                      type="button"
                      onClick={() => setSelectedDistrictName(dist.district)}
                      className={`text-left p-4 rounded-md border transition-colors ${
                        isSelected
                          ? "border-blue-700 bg-blue-50/50"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{dist.district}</span>
                        </div>
                        <SemanticStatus
                          label={`${dist.recurrenceRate}% recurring`}
                          tone={severityTone}
                        />
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {dist.division} Division · {dist.regionZone} MP
                      </div>
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs font-mono tabular-nums text-slate-700">
                        <span>
                          {dist.recurringComplaints}/{dist.totalComplaints} repeat
                        </span>
                        <span>{dist.highRiskClusters} high-risk cluster(s)</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedDistrict ? (
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-5">
                <div className="pb-4 border-b border-slate-200">
                  <div className="text-xs text-slate-500">
                    {selectedDistrict.division} Division ·{" "}
                    {selectedDistrict.regionZone} Zone ·{" "}
                    {isLive ? "Live Firestore" : "Synthetic Sample"}
                  </div>
                  <h2 className="mt-1 text-lg font-semibold text-slate-900">
                    {selectedDistrict.district} District Hotspot Profile
                  </h2>
                </div>

                <div className="grid grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-md p-3 text-center">
                  <div>
                    <div className="text-[11px] text-slate-500">Total</div>
                    <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                      {selectedDistrict.totalComplaints}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Recurring</div>
                    <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                      {selectedDistrict.recurringComplaints}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Recurrence</div>
                    <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-blue-700">
                      {selectedDistrict.recurrenceRate}%
                    </div>
                  </div>
                </div>

                <div className="space-y-3 text-sm">
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      Department Breakdown
                    </div>
                    <div className="mt-1 space-y-1 text-xs text-slate-800">
                      {selectedDistrict.departmentBreakdown.length > 0 ? (
                        selectedDistrict.departmentBreakdown.map((b) => (
                          <div
                            key={b.department}
                            className="flex items-center justify-between"
                          >
                            <span>{b.department}</span>
                            <span className="font-mono">{b.count}</span>
                          </div>
                        ))
                      ) : (
                        <span>{selectedDistrict.dominantDepartment}</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      Dominant Recurring Issue Category
                    </div>
                    <div className="mt-0.5 text-slate-800">
                      {selectedDistrict.dominantCategory}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      Identified Hotspot Wards / Circles
                    </div>
                    <div className="mt-1 text-slate-800 text-xs">
                      {selectedDistrict.hotspotWards.length > 0
                        ? selectedDistrict.hotspotWards.join("  ·  ")
                        : "No recurring ward hotspots recorded"}
                    </div>
                  </div>
                  {selectedDistrict.linkedClusterIds.length > 0 ? (
                    <div>
                      <div className="text-xs font-medium text-slate-500">
                        Linked Clusters
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {selectedDistrict.linkedClusterIds.map((cId) => (
                          <Link
                            key={cId}
                            href={`/intelligence?cluster=${encodeURIComponent(cId)}`}
                            className="font-mono text-xs px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded hover:bg-blue-100"
                          >
                            {cId}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Cluster Growth Avg:{" "}
                    {selectedDistrict.monthOverMonthDelta > 0
                      ? `+${selectedDistrict.monthOverMonthDelta}%`
                      : `${selectedDistrict.monthOverMonthDelta}%`}
                  </span>
                  <Link
                    href="/intelligence"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                  >
                    View Clusters
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ) : null}
          </section>

          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                District-Wise Recurrence Table
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Computed dynamically from active {isLive ? "Live Firestore" : "synthetic"} grievance & cluster records.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">District</th>
                    <th className="py-3 px-3">Zone</th>
                    <th className="py-3 px-3">Dominant Department</th>
                    <th className="py-3 px-3 text-right">Total</th>
                    <th className="py-3 px-3 text-right">Recurring</th>
                    <th className="py-3 px-3 text-right">Recurrence %</th>
                    <th className="py-3 px-4 text-right">High-Risk Clusters</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((dist) => (
                    <tr
                      key={dist.district}
                      onClick={() => setSelectedDistrictName(dist.district)}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {dist.district}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {dist.regionZone} ({dist.division})
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {dist.dominantDepartment}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                        {dist.totalComplaints}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                        {dist.recurringComplaints}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {dist.recurrenceRate}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {dist.highRiskClusters}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </AppShell>
  );
}
