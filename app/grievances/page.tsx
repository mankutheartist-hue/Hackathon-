"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  SyntheticDataBanner,
} from "@/components/ui/DataStates";
import { SemanticStatus, type SemanticTone } from "@/components/ui/RiskIndicator";
import { gripFrontendService } from "@/services/api/grip-client";
import type { GrievanceRecord, GrievanceStatus } from "@/types/frontend";

function statusTone(status: GrievanceStatus): SemanticTone {
  switch (status) {
    case "reopened":
      return "critical";
    case "open":
      return "high";
    case "in_progress":
      return "medium";
    case "resolved":
      return "positive";
  }
}

function statusLabel(status: GrievanceStatus): string {
  switch (status) {
    case "reopened":
      return "Reopened";
    case "open":
      return "Open";
    case "in_progress":
      return "In Progress";
    case "resolved":
      return "Resolved";
  }
}

export default function GrievancesPage() {
  const [grievances, setGrievances] = useState<GrievanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [recurrenceFilter, setRecurrenceFilter] = useState<"all" | "recurring" | "single">("all");
  const [selectedGrievance, setSelectedGrievance] =
    useState<GrievanceRecord | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const items = await gripFrontendService.listGrievances();
        if (active) {
          setGrievances(items);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Unable to load grievances."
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
    () => Array.from(new Set(grievances.map((g) => g.departmentName))).sort(),
    [grievances]
  );

  const districts = useMemo(
    () => Array.from(new Set(grievances.map((g) => g.district))).sort(),
    [grievances]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return grievances.filter((item) => {
      if (departmentFilter !== "all" && item.departmentName !== departmentFilter) {
        return false;
      }
      if (districtFilter !== "all" && item.district !== districtFilter) {
        return false;
      }
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      if (recurrenceFilter === "recurring" && !item.isRepeated) {
        return false;
      }
      if (recurrenceFilter === "single" && item.isRepeated) {
        return false;
      }
      if (q) {
        const hay = `${item.grievanceId} ${item.description} ${item.normalizedDescription} ${item.ward} ${item.block} ${item.issueCategory}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [
    grievances,
    searchQuery,
    departmentFilter,
    districtFilter,
    statusFilter,
    recurrenceFilter,
  ]);

  const resetFilters = () => {
    setSearchQuery("");
    setDepartmentFilter("all");
    setDistrictFilter("all");
    setStatusFilter("all");
    setRecurrenceFilter("all");
  };

  return (
    <AppShell
      pageTitle="Grievance Explorer"
      pageSubtitle="Search and inspect bilingual citizen grievances (Hindi, English, and Hinglish) with recurrence indicators, reopen history, and linked cluster references."
    >
      <SyntheticDataBanner
        scopeLabel={`Showing ${filtered.length} of ${grievances.length} synthetic complaint records (01 Nov – 30 Nov 2026)`}
      />

      {/* Filter Bar */}
      <section
        aria-label="Grievance filters"
        className="bg-white border border-slate-200 rounded-md p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, Hindi/Hinglish text, ward, or issue..."
              aria-label="Search grievances"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              aria-label="Filter by department"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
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
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="reopened">Reopened</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>

          <div className="lg:col-span-1 flex justify-end">
            <button
              type="button"
              onClick={resetFilters}
              className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
            {(
              [
                { id: "all", label: "All Incidents" },
                { id: "recurring", label: "Recurring Only" },
                { id: "single", label: "Non-Recurring" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRecurrenceFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  recurrenceFilter === tab.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {filtered.length} matching record(s)
          </span>
        </div>
      </section>

      {error ? (
        <ErrorState message={error} />
      ) : loading ? (
        <LoadingSkeleton rows={7} columns={7} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No grievances match current filters"
          description="Try broadening your search terms, clearing district or department filters, or switching recurrence scope."
          actionLabel="Clear All Filters"
          onAction={resetFilters}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Complaint ID</th>
                  <th className="py-3 px-3 whitespace-nowrap">Submitted</th>
                  <th className="py-3 px-3">Department</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">District</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4">Recurrence Indicator</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const isSelected =
                    selectedGrievance?.grievanceId === item.grievanceId;
                  return (
                    <tr
                      key={item.grievanceId}
                      onClick={() => setSelectedGrievance(item)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-blue-50/70"
                          : "hover:bg-slate-50/80"
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                        {item.grievanceId}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        {item.submittedAt.slice(0, 10)}
                      </td>
                      <td className="py-3 px-3 text-slate-800 max-w-[200px] truncate">
                        {item.departmentName}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-900 font-medium line-clamp-1">
                          {item.issueCategory}
                        </div>
                        <div className="text-xs text-slate-500">
                          {item.serviceCategory} · Lang: {item.originalLanguage}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-700">
                        <div>{item.district}</div>
                        <div className="text-xs text-slate-500">{item.ward}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <SemanticStatus
                          label={statusLabel(item.status)}
                          tone={statusTone(item.status)}
                        />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs">
                        {item.isRepeated ? (
                          <span className="font-medium text-amber-800 tabular-nums">
                            Recurring · Reopened {item.reopenedCount}x
                          </span>
                        ) : (
                          <span className="text-slate-500">Single Incident</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail Slide-Over Drawer */}
      {selectedGrievance ? (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`Complaint details for ${selectedGrievance.grievanceId}`}
        >
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setSelectedGrievance(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-xl bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="text-xs font-mono text-blue-700">
                  {selectedGrievance.grievanceId}
                </div>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">
                  {selectedGrievance.issueCategory}
                </h2>
                <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                  <span>{selectedGrievance.departmentName}</span>
                  <span aria-hidden="true">·</span>
                  <span>Source: {selectedGrievance.source}</span>
                  <span aria-hidden="true">·</span>
                  <span>Synthetic Record</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGrievance(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
                aria-label="Close detail drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-xs text-slate-500">Status</div>
                <div className="mt-1">
                  <SemanticStatus
                    label={statusLabel(selectedGrievance.status)}
                    tone={statusTone(selectedGrievance.status)}
                  />
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Submitted / Reopened</div>
                <div className="mt-1 font-mono text-xs text-slate-800 tabular-nums">
                  {selectedGrievance.submittedAt.slice(0, 10)} · Reopened{" "}
                  {selectedGrievance.reopenedCount}x
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-xs text-slate-500">Location</div>
                <div className="mt-1 text-sm text-slate-800">
                  {selectedGrievance.locationText} ({selectedGrievance.block} Block,{" "}
                  {selectedGrievance.district})
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">
                Original Citizen Description ({selectedGrievance.originalLanguage})
              </div>
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-sm text-slate-900 leading-relaxed">
                {selectedGrievance.description}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">
                Normalized English Summary
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                {selectedGrievance.normalizedDescription}
              </p>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="text-xs font-medium text-slate-700">
                Resolution & Feedback Record
              </div>
              <div className="text-sm text-slate-700 space-y-1">
                <div>
                  <span className="text-slate-500">Remarks: </span>
                  {selectedGrievance.resolutionRemarks ?? "No field remarks recorded yet."}
                </div>
                <div>
                  <span className="text-slate-500">Satisfaction: </span>
                  <span className="capitalize">
                    {selectedGrievance.satisfactionStatus}
                  </span>
                </div>
              </div>
            </div>

            {selectedGrievance.clusterId ? (
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600">
                  Linked Pattern:{" "}
                  <span className="font-mono font-medium text-slate-900">
                    {selectedGrievance.clusterId}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/intelligence?cluster=${encodeURIComponent(selectedGrievance.clusterId)}`}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                  >
                    View Cluster
                  </Link>
                  <Link
                    href={`/root-causes?cluster=${encodeURIComponent(selectedGrievance.clusterId)}`}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                  >
                    Open Root-Cause Lab
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
