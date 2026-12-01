"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Search, Trash2, Upload, X } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { AppShell } from "@/components/layout/AppShell";
import {
  DataSourceBanner,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/DataStates";
import {
  AnimatedDrawer,
  AnimatedModal,
  ToastBanner,
} from "@/components/ui/MotionPrimitives";
import { SemanticStatus, type SemanticTone } from "@/components/ui/RiskIndicator";
import {
  GRIEVANCE_STATUS_TRANSITIONS,
  type GrievanceDoc,
  type ImportJobDoc,
} from "@/schemas";
import {
  grievanceRecordToDoc,
  gripFrontendService,
  gripLiveApi,
} from "@/services/api/grip-client";
import type { GrievanceStatus } from "@/types/frontend";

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

const SAMPLE_CSV = [
  "grievanceId,originalDescription,department,category,district,ward,submissionDate,status",
  'MP-CSV-2026-901,"वार्ड 14 कोलर रोड में नल से गंदा पानी आ रहा है और प्रेशर बहुत कम है",Public Health Engineering (PHE),Contaminated Supply & Low Pressure,Bhopal,Ward 14 (Kolar),2026-11-28T09:00:00Z,open',
  'MP-CSV-2026-902,"Kolar Ward 14 me subah ka paani badbudar aa raha hai pipeline leak hai",Public Health Engineering (PHE),Contaminated Supply & Low Pressure,Bhopal,Ward 14 (Kolar),2026-11-29T08:30:00Z,open',
  'MP-CSV-2026-903,"Frequent voltage drop and transformer tripping in Vijay Nagar feeder 4",Energy (MPMKVVCL / Discom),Transformer Overloading & Outages,Indore,Ward 22 (Vijay Nagar),2026-11-29T14:15:00Z,in_progress',
].join("\n");

export default function GrievancesPage() {
  const { authStatus, permissions, dataMode, getIdToken } = useAuth();
  const isLive = dataMode === "live" && authStatus === "active";
  const canCreateOrImport = Boolean(isLive && permissions?.canManageGrievances);
  const canEditStatus = Boolean(
    isLive &&
      (permissions?.canManageGrievances ||
        permissions?.canUpdateAssignedInterventions)
  );
  const canDelete = Boolean(isLive && permissions?.canDeleteRecords);

  const [grievances, setGrievances] = useState<GrievanceDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [recurrenceFilter, setRecurrenceFilter] = useState<
    "all" | "recurring" | "single"
  >("all");
  const [selectedGrievance, setSelectedGrievance] =
    useState<GrievanceDoc | null>(null);

  // Edit drawer state
  const [editStatus, setEditStatus] = useState<GrievanceStatus>("open");
  const [editRemarks, setEditRemarks] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Create modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [newForm, setNewForm] = useState({
    originalDescription: "",
    normalizedDescription: "",
    language: "unknown" as "hi" | "en" | "hinglish" | "unknown",
    department: "Public Health Engineering (PHE)",
    category: "Contaminated Supply & Low Pressure",
    district: "Bhopal",
    ward: "Ward 14 (Kolar)",
    isSynthetic: false,
  });

  // CSV Import modal state
  const [showImportModal, setShowImportModal] = useState(false);
  const [csvFileName, setCsvFileName] = useState("mp_grievances_batch.csv");
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<{
    importJob: ImportJobDoc;
    previewRows: Array<Omit<GrievanceDoc, "createdAt" | "updatedAt">>;
    errors: string[];
  } | null>(null);
  const [commitSummary, setCommitSummary] = useState<{
    importJob: ImportJobDoc;
    committedCount: number;
    errors: string[];
  } | null>(null);

  const loadGrievances = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!isLive) {
        const items = await gripFrontendService.listGrievances();
        setGrievances(items.map(grievanceRecordToDoc));
        setLoading(false);
        return;
      }

      const idToken = await getIdToken();
      if (!idToken) {
        setError("Missing authentication token.");
        setLoading(false);
        return;
      }
      const res = await gripLiveApi.listGrievances(idToken, { limit: 250 });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Failed to load live grievances.");
      } else {
        setGrievances(res.data.grievances);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load grievances."
      );
    } finally {
      setLoading(false);
    }
  }, [getIdToken, isLive]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadGrievances();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadGrievances]);

  const openGrievanceDrawer = (item: GrievanceDoc) => {
    setSelectedGrievance(item);
    setEditStatus(item.status);
    setEditRemarks(item.resolutionRemarks ?? "");
    setEditError(null);
    setConfirmDeleteId(null);
  };

  const departments = useMemo(
    () => Array.from(new Set(grievances.map((g) => g.department))).sort(),
    [grievances]
  );

  const districts = useMemo(
    () => Array.from(new Set(grievances.map((g) => g.district))).sort(),
    [grievances]
  );

  const categories = useMemo(
    () => Array.from(new Set(grievances.map((g) => g.category))).sort(),
    [grievances]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return grievances.filter((item) => {
      const isRecurring =
        item.reopened > 0 || item.status === "reopened" || Boolean(item.clusterId);
      if (departmentFilter !== "all" && item.department !== departmentFilter) {
        return false;
      }
      if (districtFilter !== "all" && item.district !== districtFilter) {
        return false;
      }
      if (categoryFilter !== "all" && item.category !== categoryFilter) {
        return false;
      }
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      if (fromDate) {
        const fMs = Date.parse(fromDate);
        if (Number.isFinite(fMs) && Date.parse(item.submissionDate) < fMs) {
          return false;
        }
      }
      if (toDate) {
        const tMs = Date.parse(toDate);
        if (
          Number.isFinite(tMs) &&
          Date.parse(item.submissionDate) > tMs + 86400000 - 1
        ) {
          return false;
        }
      }
      if (recurrenceFilter === "recurring" && !isRecurring) {
        return false;
      }
      if (recurrenceFilter === "single" && isRecurring) {
        return false;
      }
      if (q) {
        const hay =
          `${item.grievanceId} ${item.originalDescription} ${item.normalizedDescription} ${item.ward} ${item.category} ${item.district}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [
    grievances,
    searchQuery,
    departmentFilter,
    districtFilter,
    categoryFilter,
    statusFilter,
    fromDate,
    toDate,
    recurrenceFilter,
  ]);

  const resetFilters = () => {
    setSearchQuery("");
    setDepartmentFilter("all");
    setDistrictFilter("all");
    setCategoryFilter("all");
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
    setRecurrenceFilter("all");
  };

  const handleCreateGrievance = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.createGrievance(token, {
        originalDescription: newForm.originalDescription,
        ...(newForm.normalizedDescription.trim()
          ? { normalizedDescription: newForm.normalizedDescription.trim() }
          : {}),
        language: newForm.language,
        department: newForm.department,
        category: newForm.category,
        district: newForm.district,
        ward: newForm.ward,
        isSynthetic: newForm.isSynthetic,
      });
      if (!res.ok || !res.data) {
        setCreateError(res.error ?? "Failed to create grievance.");
      } else {
        setGrievances((prev) => [res.data!.grievance, ...prev]);
        setShowCreateModal(false);
        setNotice(`Created grievance ${res.data.grievance.grievanceId} in Firestore.`);
        setNewForm((f) => ({
          ...f,
          originalDescription: "",
          normalizedDescription: "",
        }));
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create grievance.");
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGrievance) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.updateGrievance(
        token,
        selectedGrievance.grievanceId,
        {
          status: editStatus,
          resolutionRemarks: editRemarks.trim() ? editRemarks.trim() : null,
        }
      );
      if (!res.ok || !res.data) {
        setEditError(res.error ?? "Failed to update grievance.");
      } else {
        const updated = res.data.grievance;
        setGrievances((prev) =>
          prev.map((g) => (g.grievanceId === updated.grievanceId ? updated : g))
        );
        setSelectedGrievance(updated);
        setNotice(`Updated grievance ${updated.grievanceId}.`);
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to save changes.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (grievanceId: string) => {
    setDeleting(true);
    setEditError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.deleteGrievance(token, grievanceId);
      if (!res.ok) {
        setEditError(res.error ?? "Failed to delete grievance.");
      } else {
        setGrievances((prev) => prev.filter((g) => g.grievanceId !== grievanceId));
        setSelectedGrievance(null);
        setConfirmDeleteId(null);
        setNotice(`Deleted grievance ${grievanceId}.`);
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  };

  const handleCsvPreview = async () => {
    setImportBusy(true);
    setImportError(null);
    setCommitSummary(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.runCsvImport(token, {
        action: "preview",
        fileName: csvFileName || "import.csv",
        csvText,
        defaultIsSynthetic: false,
      });
      if (!res.ok || !res.data) {
        setImportError(res.error ?? "CSV preview failed.");
      } else {
        setPreviewResult({
          importJob: res.data.importJob,
          previewRows: res.data.previewRows ?? [],
          errors: res.data.errors,
        });
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "CSV preview failed.");
    } finally {
      setImportBusy(false);
    }
  };

  const handleCsvCommit = async () => {
    setImportBusy(true);
    setImportError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Authentication required.");
      const res = await gripLiveApi.runCsvImport(token, {
        action: "commit",
        fileName: csvFileName || "import.csv",
        csvText,
        importId: previewResult?.importJob.importId,
        defaultIsSynthetic: false,
      });
      if (!res.ok || !res.data) {
        setImportError(res.error ?? "CSV commit failed.");
      } else {
        setCommitSummary({
          importJob: res.data.importJob,
          committedCount: res.data.committedCount ?? 0,
          errors: res.data.errors,
        });
        await loadGrievances();
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "CSV commit failed.");
    } finally {
      setImportBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const text = await file.text();
    setCsvText(text);
    setPreviewResult(null);
    setCommitSummary(null);
  };

  return (
    <AppShell
      pageTitle="Grievance Explorer"
      pageSubtitle="Search, filter, create, import CSV batches, and inspect bilingual citizen grievances (Hindi, English, and Hinglish)."
      headerActions={
        canCreateOrImport ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowImportModal(true);
                setPreviewResult(null);
                setCommitSummary(null);
                setImportError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-md whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Grievance
            </button>
          </div>
        ) : undefined
      }
    >
      <DataSourceBanner
        scopeLabel={`Showing ${filtered.length} of ${grievances.length} ${isLive ? "Live Firestore" : "synthetic"} complaint records`}
      />

      <ToastBanner message={notice} onDismiss={() => setNotice(null)} />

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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-1 items-center">
          <div className="lg:col-span-4">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="all">All Issue Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From date"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div className="lg:col-span-2">
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To date"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            />
          </div>
          <div className="lg:col-span-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "recurring", label: "Recurring" },
                  { id: "single", label: "Single" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRecurrenceFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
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
              {filtered.length} record(s)
            </span>
          </div>
        </div>
      </section>

      {error ? (
        <ErrorState message={error} onRetry={() => void loadGrievances()} />
      ) : loading ? (
        <LoadingSkeleton rows={7} columns={7} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No grievances match current filters"
          description={
            grievances.length === 0 && isLive
              ? "Live Firestore has 0 grievances yet. Click New Grievance or Import CSV to add real records."
              : "Try broadening your search terms or clearing district, department, category, or date filters."
          }
          actionLabel={grievances.length > 0 ? "Clear All Filters" : undefined}
          onAction={grievances.length > 0 ? resetFilters : undefined}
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
                  <th className="py-3 px-4">Recurrence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const isSelected =
                    selectedGrievance?.grievanceId === item.grievanceId;
                  const isRecurring =
                    item.reopened > 0 ||
                    item.status === "reopened" ||
                    Boolean(item.clusterId);
                  return (
                    <tr
                      key={item.grievanceId}
                      onClick={() => openGrievanceDrawer(item)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-blue-50/70" : "hover:bg-slate-50/80"
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                        {item.grievanceId}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        {item.submissionDate.slice(0, 10)}
                      </td>
                      <td className="py-3 px-3 text-slate-800 max-w-[200px] truncate">
                        {item.department}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-900 font-medium line-clamp-1">
                          {item.category}
                        </div>
                        <div className="text-xs text-slate-500">
                          Lang: {item.language}
                          {item.isSynthetic ? " · Synthetic" : ""}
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
                        {isRecurring ? (
                          <span className="font-medium text-amber-800 tabular-nums">
                            {item.clusterId ? `${item.clusterId} · ` : ""}Reopened {item.reopened}x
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

      {/* Detail & Edit Slide-Over Drawer */}
      <AnimatedDrawer
        open={Boolean(selectedGrievance)}
        onClose={() => setSelectedGrievance(null)}
        ariaLabel={
          selectedGrievance
            ? `Complaint details for ${selectedGrievance.grievanceId}`
            : "Complaint details"
        }
      >
        {selectedGrievance ? (
          <>
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <div className="text-xs font-mono text-blue-700">
                  {selectedGrievance.grievanceId}
                </div>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">
                  {selectedGrievance.category}
                </h2>
                <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                  <span>{selectedGrievance.department}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedGrievance.isSynthetic ? "Synthetic Record" : "Live Firestore Record"}
                  </span>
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
                  {selectedGrievance.submissionDate.slice(0, 10)} · Reopened{" "}
                  {selectedGrievance.reopened}x
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-xs text-slate-500">Location</div>
                <div className="mt-1 text-sm text-slate-800">
                  {selectedGrievance.ward}, {selectedGrievance.district}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">
                Original Citizen Description ({selectedGrievance.language})
              </div>
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-sm text-slate-900 leading-relaxed">
                {selectedGrievance.originalDescription}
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

            {canEditStatus ? (
              <form
                onSubmit={handleSaveEdit}
                className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3"
              >
                <div className="text-xs font-semibold text-slate-800">
                  Update Status & Field Resolution Remarks
                </div>
                {editError ? (
                  <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-800">
                    {editError}
                  </div>
                ) : null}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      Next Status (allowed transitions from {statusLabel(selectedGrievance.status)})
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as GrievanceStatus)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      {(["open", "in_progress", "resolved", "reopened"] as const).map(
                        (st) => {
                          const allowed =
                            GRIEVANCE_STATUS_TRANSITIONS[selectedGrievance.status].includes(st);
                          return (
                            <option key={st} value={st} disabled={!allowed}>
                              {statusLabel(st)}
                              {!allowed ? " (not allowed)" : ""}
                            </option>
                          );
                        }
                      )}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Resolution Remarks
                  </label>
                  <textarea
                    rows={2}
                    value={editRemarks}
                    onChange={(e) => setEditRemarks(e.target.value)}
                    placeholder="Enter field inspection or resolution note..."
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded"
                  >
                    {savingEdit ? "Saving..." : "Save Update"}
                  </button>
                  {canDelete ? (
                    confirmDeleteId === selectedGrievance.grievanceId ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleDelete(selectedGrievance.grievanceId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded"
                        >
                          {deleting ? "Deleting..." : "Confirm Delete"}
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-200 hover:bg-slate-300 rounded"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedGrievance.grievanceId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete (Admin)
                      </button>
                    )
                  ) : null}
                </div>
              </form>
            ) : (
              <div className="space-y-2 pt-2 border-t border-slate-200 text-sm text-slate-700">
                <div className="text-xs font-medium text-slate-700">
                  Resolution Remarks
                </div>
                <div>
                  {selectedGrievance.resolutionRemarks ??
                    "No field remarks recorded yet."}
                </div>
              </div>
            )}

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
          </>
        ) : null}
      </AnimatedDrawer>

      {/* Create Grievance Modal */}
      <AnimatedModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        ariaLabel="Create new grievance"
      >
        <form onSubmit={handleCreateGrievance} className="p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Create Persistent Grievance
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {createError ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800">
                {createError}
              </div>
            ) : null}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Original Description (Hindi, English, or Hinglish) *
              </label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={newForm.originalDescription}
                onChange={(e) =>
                  setNewForm((f) => ({ ...f, originalDescription: e.target.value }))
                }
                placeholder="Paste original Hindi, Hinglish, or English complaint text..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Normalized English Summary (auto-generated if left blank)
              </label>
              <input
                type="text"
                value={newForm.normalizedDescription}
                onChange={(e) =>
                  setNewForm((f) => ({ ...f, normalizedDescription: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department *
                </label>
                <input
                  required
                  type="text"
                  value={newForm.department}
                  onChange={(e) =>
                    setNewForm((f) => ({ ...f, department: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Issue Category *
                </label>
                <input
                  required
                  type="text"
                  value={newForm.category}
                  onChange={(e) =>
                    setNewForm((f) => ({ ...f, category: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  District *
                </label>
                <input
                  required
                  type="text"
                  value={newForm.district}
                  onChange={(e) =>
                    setNewForm((f) => ({ ...f, district: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ward / Circle *
                </label>
                <input
                  required
                  type="text"
                  value={newForm.ward}
                  onChange={(e) =>
                    setNewForm((f) => ({ ...f, ward: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={newForm.isSynthetic}
                  onChange={(e) =>
                    setNewForm((f) => ({ ...f, isSynthetic: e.target.checked }))
                  }
                />
                Mark record as synthetic test record
              </label>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md"
              >
                {creating ? "Saving..." : "Save to Firestore"}
              </button>
            </div>
        </form>
      </AnimatedModal>

      {/* CSV Import Modal */}
      <AnimatedModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        ariaLabel="CSV grievance import"
        maxWidthClass="max-w-2xl"
      >
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                CSV Grievance Import & Preview
                </h2>
                <p className="text-xs text-slate-500">
                  Validates each row before writing to Firestore. Import job records use{" "}
                  <span className="font-mono">caller_reported</span> verification mode.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {importError ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800">
                {importError}
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <input
                type="text"
                value={csvFileName}
                onChange={(e) => setCsvFileName(e.target.value)}
                placeholder="File name"
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
              />
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleFileUpload(e)}
                className="text-xs text-slate-600"
              />
            </div>

            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setPreviewResult(null);
                setCommitSummary(null);
              }}
              className="w-full px-3 py-2 font-mono text-xs border border-slate-300 rounded-md"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={importBusy || !csvText.trim()}
                onClick={() => void handleCsvPreview()}
                className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md disabled:opacity-60"
              >
                {importBusy ? "Processing..." : "1. Validate & Preview"}
              </button>
              <button
                type="button"
                disabled={
                  importBusy ||
                  !previewResult ||
                  previewResult.importJob.validRecords === 0
                }
                onClick={() => void handleCsvCommit()}
                className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50"
              >
                {importBusy ? "Committing..." : "2. Commit Valid Rows to Firestore"}
              </button>
            </div>

            {previewResult ? (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-slate-900">
                  <span>
                    Preview Job:{" "}
                    <span className="font-mono">{previewResult.importJob.importId}</span>
                  </span>
                  <span className="font-mono">
                    Total: {previewResult.importJob.totalRecords} · Valid:{" "}
                    {previewResult.importJob.validRecords} · Rejected:{" "}
                    {previewResult.importJob.rejectedRecords}
                  </span>
                </div>
                {previewResult.errors.length > 0 ? (
                  <ul className="list-disc pl-4 text-red-700 space-y-0.5">
                    {previewResult.errors.slice(0, 8).map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-emerald-700">
                    All {previewResult.importJob.validRecords} row(s) passed Zod validation.
                  </div>
                )}
              </div>
            ) : null}

            {commitSummary ? (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md space-y-1.5 text-xs text-emerald-950">
                <div className="font-semibold">
                  Import Status: {commitSummary.importJob.status} (verificationMode:{" "}
                  {commitSummary.importJob.verificationMode})
                </div>
                <div>
                  Committed {commitSummary.committedCount} grievance(s). Sample ID:{" "}
                  <span className="font-mono">
                    {commitSummary.importJob.sampleGrievanceId ?? "none"}
                  </span>
                </div>
                {commitSummary.errors.length > 0 ? (
                  <ul className="list-disc pl-4 text-amber-900">
                    {commitSummary.errors.slice(0, 5).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
        </div>
      </AnimatedModal>
    </AppShell>
  );
}
