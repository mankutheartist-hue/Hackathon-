"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  ErrorState,
  LoadingSkeleton,
  SyntheticDataBanner,
} from "@/components/ui/DataStates";
import { MetricBlock } from "@/components/ui/MetricBlock";
import { SemanticStatus, riskTone } from "@/components/ui/RiskIndicator";
import {
  ComplaintTrendChart,
  DepartmentBarChart,
} from "@/components/charts/AnalyticsCharts";
import { gripFrontendService } from "@/services/api/grip-client";
import type { DashboardSummaryData } from "@/types/frontend";

type RangeOption = "30d" | "90d" | "all";

export default function DashboardPage() {
  const [range, setRange] = useState<RangeOption>("90d");
  const [data, setData] = useState<DashboardSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const summary = await gripFrontendService.getDashboardSummary(range);
        if (active) {
          setData(summary);
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load dashboard summary."
          );
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [range]);

  const handleRetry = () => {
    setLoading(true);
    setError(null);
    void gripFrontendService
      .getDashboardSummary(range)
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Retry failed.");
        setLoading(false);
      });
  };

  return (
    <AppShell
      pageTitle="Intelligence Dashboard"
      pageSubtitle="Statewide overview of recurring public-service grievance patterns, high-risk clusters, affected districts, and active preventive interventions across Madhya Pradesh."
      headerActions={
        <div
          className="inline-flex items-center p-1 bg-slate-200/70 rounded-md"
          role="group"
          aria-label="Trend reporting window"
        >
          {(
            [
              { id: "30d", label: "30 Days" },
              { id: "90d", label: "90 Days" },
              { id: "all", label: "5 Months" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                range === opt.id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      }
    >
      <SyntheticDataBanner
        scopeLabel={`Window: ${data?.dateRangeLabel ?? "01 Sep 2026 – 30 Nov 2026"} · 24 Sample Records & 6 Clusters`}
      />

      {error ? (
        <ErrorState message={error} onRetry={handleRetry} />
      ) : loading || !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-28 bg-white border border-slate-200 rounded-md p-4"
              >
                <div className="h-3 w-24 bg-slate-200 rounded" />
                <div className="mt-4 h-7 w-16 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
          <LoadingSkeleton rows={5} columns={5} />
        </div>
      ) : (
        <>
          {/* 4 KPI Strip */}
          <section
            aria-label="Key grievance metrics"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <MetricBlock
              label="Total Grievances (Sample)"
              value={data.totalGrievances}
              dateRange="01 Nov 2026 – 30 Nov 2026"
              footnote="8 MP districts"
              tone="neutral"
            />
            <MetricBlock
              label="Recurring Grievances"
              value={data.recurringGrievances}
              dateRange="01 Nov 2026 – 30 Nov 2026"
              footnote={`${data.recurrenceSharePercent}% of sample`}
              tone="warning"
            />
            <MetricBlock
              label="High-Risk Clusters"
              value={data.highRiskClusters}
              dateRange="Active as of 30 Nov 2026"
              footnote="Critical & High risk"
              tone="critical"
            />
            <MetricBlock
              label="Pending Interventions"
              value={data.pendingInterventions}
              dateRange="Cycle Q4 2026"
              footnote="Proposed / In Progress"
              tone="info"
            />
          </section>

          {/* Charts Row */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Complaint Trends Over Time
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Synthetic reporting period: {data.dateRangeLabel}
                  </p>
                </div>
                <Link
                  href="/grievances"
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  Explorer
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <ComplaintTrendChart
                data={data.trends}
                dateRangeLabel={data.dateRangeLabel}
              />
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Department-Wise Concentration
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Recurring vs total grievances (01 Nov – 30 Nov 2026)
                  </p>
                </div>
              </div>
              <DepartmentBarChart stats={data.departmentStats} />
            </div>
          </section>

          {/* Bottom Tables Row */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Most Affected Districts */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Most Affected Districts
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Madhya Pradesh recurrence concentration
                  </p>
                </div>
                <Link
                  href="/geographic"
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  MP Geographic
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4">District</th>
                      <th className="py-2.5 px-3 text-right">Recurring</th>
                      <th className="py-2.5 px-3 text-right">Rate</th>
                      <th className="py-2.5 px-4 text-right">Clusters</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.topDistricts.map((dist) => (
                      <tr
                        key={dist.district}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">
                            {dist.district}
                          </div>
                          <div className="text-xs text-slate-500 truncate max-w-[180px]">
                            {dist.dominantDepartment}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {dist.recurringComplaints}/{dist.totalComplaints}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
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
            </div>

            {/* Recently Detected Recurring Patterns */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Recently Detected Recurring Patterns
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ranked by composite recurrence risk score (Sep – Nov 2026)
                  </p>
                </div>
                <Link
                  href="/intelligence"
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  All Clusters
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4">Pattern & Cluster</th>
                      <th className="py-2.5 px-3">Location</th>
                      <th className="py-2.5 px-3 text-right">Volume</th>
                      <th className="py-2.5 px-3">Risk</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recentClusters.map((cluster) => (
                      <tr
                        key={cluster.clusterId}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 line-clamp-1">
                            {cluster.title}
                          </div>
                          <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono">{cluster.clusterId}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[190px]">
                              {cluster.departmentName}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-700 whitespace-nowrap">
                          {cluster.affectedDistricts.join(", ")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {cluster.complaintCount}
                        </td>
                        <td className="py-2.5 px-3">
                          <SemanticStatus
                            label={`${cluster.riskLevel.charAt(0).toUpperCase() + cluster.riskLevel.slice(1)} (${cluster.riskScore})`}
                            tone={riskTone(cluster.riskLevel)}
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <Link
                            href={`/root-causes?cluster=${encodeURIComponent(cluster.clusterId)}`}
                            className="text-xs font-medium text-blue-700 hover:text-blue-800"
                          >
                            Investigate
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </>
      )}
    </AppShell>
  );
}
