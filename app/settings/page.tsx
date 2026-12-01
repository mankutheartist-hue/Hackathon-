"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, ShieldCheck, Users } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/components/auth/AuthProvider";
import { ErrorState, LoadingSkeleton } from "@/components/ui/DataStates";
import { SemanticStatus } from "@/components/ui/RiskIndicator";
import type { UserDoc, UserRole, UserStatus } from "@/schemas";
import {
  gripFrontendService,
  gripLiveApi,
  type BackendHealthPayload,
} from "@/services/api/grip-client";

export default function SettingsPage() {
  const {
    user,
    profile,
    permissions,
    authStatus,
    profileError,
    dataMode,
    setDataMode,
    getIdToken,
    refreshProfile,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const [health, setHealth] = useState<BackendHealthPayload | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [probeState, setProbeState] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);

  const [usersList, setUsersList] = useState<UserDoc[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userNotice, setUserNotice] = useState<string | null>(null);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError(null);
    try {
      const token = await getIdToken();
      const res = await gripFrontendService.fetchLiveHealth(
        token ? { idToken: token, checkFirestore: true } : undefined
      );
      if (!res.ok || !res.data) {
        setHealthError(res.error ?? "Backend health check failed.");
      } else {
        setHealth(res.data);
      }
    } catch (err) {
      setHealthError(
        err instanceof Error ? err.message : "Unable to reach /api/health."
      );
    } finally {
      setLoadingHealth(false);
    }
  }, [getIdToken]);

  const loadAdminUsers = useCallback(async () => {
    if (profile?.role !== "admin" || authStatus !== "active") {
      setUsersList([]);
      return;
    }
    setLoadingUsers(true);
    setUsersError(null);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await gripLiveApi.listUsers(token);
      if (!res.ok || !res.data) {
        setUsersError(res.error ?? "Failed to load user directory.");
      } else {
        setUsersList(res.data.users);
      }
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : "Failed to fetch user directory."
      );
    } finally {
      setLoadingUsers(false);
    }
  }, [authStatus, getIdToken, profile?.role]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadHealth();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadHealth]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAdminUsers();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAdminUsers]);

  const runAuthenticatedFirestoreProbe = async () => {
    setProbing(true);
    setProbeState(null);
    try {
      const idToken = await getIdToken();
      if (!idToken) {
        setProbeState("Sign in with Firebase Authentication first to run an authenticated probe.");
        return;
      }
      const res = await gripFrontendService.fetchLiveHealth({
        idToken,
        checkFirestore: true,
      });
      if (res.ok && res.data) {
        setHealth(res.data);
        setProbeState(
          `Authenticated probe completed · Firestore status: ${res.data.checks.firestore}`
        );
      } else {
        setProbeState(`Probe returned HTTP ${res.status}: ${res.error}`);
      }
    } catch (err) {
      setProbeState(
        err instanceof Error ? err.message : "Authenticated probe failed."
      );
    } finally {
      setProbing(false);
    }
  };

  const handleAdminUserChange = async (
    targetUid: string,
    updates: { role?: UserRole; status?: UserStatus; department?: string }
  ) => {
    setUpdatingUid(targetUid);
    setUserNotice(null);
    setUsersError(null);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await gripLiveApi.updateUser(token, {
        uid: targetUid,
        ...updates,
      });
      if (!res.ok || !res.data) {
        setUsersError(res.error ?? "Failed to update user.");
      } else {
        setUsersList((prev) =>
          prev.map((u) => (u.uid === targetUid ? res.data!.profile : u))
        );
        setUserNotice(
          `Updated ${res.data.profile.email} -> role=${res.data.profile.role}, status=${res.data.profile.status}.`
        );
      }
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : "Failed to update user."
      );
    } finally {
      setUpdatingUid(null);
    }
  };

  return (
    <AppShell
      pageTitle="System & Settings"
      pageSubtitle="Inspect live backend connectivity, Firebase Auth & RBAC status, AI availability, active data source, and administrator user access."
      headerActions={
        <button
          type="button"
          onClick={() => {
            void loadHealth();
            void refreshProfile();
            void loadAdminUsers();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-md whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Diagnostics
        </button>
      }
    >
      {/* Live Backend Health Section */}
      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Live Backend Health & AI Availability (GET /api/health)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time server configuration, Firestore REST probe, and Gemini 3.1 Flash Lite status.
            </p>
          </div>
          {health ? (
            <SemanticStatus
              label={health.status === "ok" ? "Backend Operational" : "Degraded"}
              tone={health.status === "ok" ? "positive" : "high"}
            />
          ) : null}
        </div>

        {healthError ? (
          <ErrorState message={healthError} onRetry={() => void loadHealth()} />
        ) : loadingHealth || !health ? (
          <LoadingSkeleton rows={4} columns={3} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                Firebase Project & Database
              </div>
              <div className="font-mono text-xs text-slate-900">
                projectId: {health.firebase.projectId ?? "Not configured"}
              </div>
              <div className="text-xs text-slate-600">
                Database ID configured:{" "}
                {health.firebase.databaseIdConfigured ? "Yes" : "No"}
              </div>
              <div className="text-xs text-slate-600">
                Access mode: {health.firebase.accessMode}
              </div>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                Server Environment & AI
              </div>
              <div className="text-xs text-slate-800">
                Service: <span className="font-mono">{health.service}</span> (v
                {health.version})
              </div>
              <div className="text-xs text-slate-800">
                Runtime: <span className="font-mono">{health.environment.nodeEnv}</span>
              </div>
              <div className="text-xs text-slate-800">
                Gemini 3.1 Flash Lite:{" "}
                <span className="font-mono font-medium">
                  {health.environment.geminiConfigured
                    ? "Configured (Server-side)"
                    : "Fallback Only (GEMINI_API_KEY unset)"}
                </span>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                Verification Checks
              </div>
              <div className="text-xs text-slate-800">
                firebaseConfig:{" "}
                <span className="font-mono">{health.checks.firebaseConfig}</span>
              </div>
              <div className="text-xs text-slate-800">
                authVerifier:{" "}
                <span className="font-mono">{health.checks.authVerifier}</span>
              </div>
              <div className="text-xs text-slate-800">
                firestore:{" "}
                <span className="font-mono font-medium">{health.checks.firestore}</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Firebase Auth & Data Source Switcher */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Firebase Session & RBAC Profile
              </h2>
            </div>
            <span className="font-mono text-xs px-2 py-0.5 bg-slate-100 rounded text-slate-700">
              {authStatus}
            </span>
          </div>

          {user ? (
            <div className="space-y-3 text-sm">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1.5 text-xs">
                <div>
                  <span className="text-slate-500">Signed-in User: </span>
                  <span className="font-medium text-slate-900">
                    {profile?.displayName || user.displayName || "Officer"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Email: </span>
                  <span className="text-slate-800">{user.email}</span>
                </div>
                <div className="font-mono text-slate-600 break-all">
                  UID: {user.uid}
                </div>
                {profile ? (
                  <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-2">
                    <span className="font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      role: {profile.role}
                    </span>
                    <span className="font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      status: {profile.status}
                    </span>
                    {profile.department ? (
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                        dept: {profile.department}
                      </span>
                    ) : null}
                  </div>
                ) : profileError ? (
                  <div className="pt-2 border-t border-slate-200 text-amber-800">
                    {profileError}{" "}
                    <Link href="/login" className="underline font-medium">
                      Manage on Login page →
                    </Link>
                  </div>
                ) : null}
              </div>

              {permissions ? (
                <div className="text-xs text-slate-600 flex flex-wrap gap-1.5">
                  {permissions.canManageUsers && (
                    <span className="px-2 py-0.5 bg-blue-50 text-blue-800 rounded">
                      Manage Users
                    </span>
                  )}
                  {permissions.canManageGrievances && (
                    <span className="px-2 py-0.5 bg-blue-50 text-blue-800 rounded">
                      Manage Grievances & CSV
                    </span>
                  )}
                  {permissions.canValidateRootCauses && (
                    <span className="px-2 py-0.5 bg-blue-50 text-blue-800 rounded">
                      Validate Root Causes
                    </span>
                  )}
                  {permissions.canVerifyInterventions && (
                    <span className="px-2 py-0.5 bg-blue-50 text-blue-800 rounded">
                      Verify Interventions
                    </span>
                  )}
                  {permissions.canUpdateAssignedInterventions && !permissions.canManageInterventions && (
                    <span className="px-2 py-0.5 bg-amber-50 text-amber-800 rounded">
                      Officer Assigned Updates
                    </span>
                  )}
                  {permissions.readOnly && (
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded">
                      Read-Only Viewer
                    </span>
                  )}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={probing}
                  onClick={() => void runAuthenticatedFirestoreProbe()}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md whitespace-nowrap"
                >
                  {probing
                    ? "Testing Authenticated Probe..."
                    : "Run Authenticated Firestore Probe"}
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                >
                  Sign Out
                </button>
              </div>

              {probeState ? (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono text-slate-800">
                  {probeState}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                No active Firebase session. Sign in via Google to inspect
                authenticated ID token verification and enable Live Firestore
                access.
              </p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                >
                  Sign in with Google
                </button>
                <Link
                  href="/login"
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                >
                  Open Login Page
                </Link>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Active Workspace Data Source & Trust Boundaries
            </h2>
            {authStatus === "active" ? (
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded border border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setDataMode("live")}
                  className={`px-2.5 py-1 rounded font-medium ${
                    dataMode === "live"
                      ? "bg-white text-emerald-800 shadow-xs"
                      : "text-slate-600"
                  }`}
                >
                  Live Firestore
                </button>
                <button
                  type="button"
                  onClick={() => setDataMode("synthetic")}
                  className={`px-2.5 py-1 rounded font-medium ${
                    dataMode === "synthetic"
                      ? "bg-white text-blue-800 shadow-xs"
                      : "text-slate-600"
                  }`}
                >
                  Synthetic Demo
                </button>
              </div>
            ) : null}
          </div>

          <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
            <li>
              <span className="font-medium text-slate-900">Active Mode:</span>{" "}
              {dataMode === "live" && authStatus === "active"
                ? "Live Firestore Data (ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349). Synthetic demo rows are excluded."
                : "Synthetic Demo Data (data/mock/grip-mock-dataset.ts). Live Firestore records are never mixed with mock rows."}
            </li>
            <li>
              <span className="font-medium text-slate-900">Firestore Security Rules:</span>{" "}
              Active RBAC rules deployed on <span className="font-mono text-xs">composite-bonito-k53bd</span> enforce token-forwarded identity, role gates, and field allowlists.
            </li>
            <li>
              <span className="font-medium text-slate-900">Starter Tier Trust Labels:</span>{" "}
              Audit logs, CSV import commits, and post-intervention verification counts carry{" "}
              <span className="font-mono text-xs">caller_reported</span> trust semantics because Starter Tier does not use Admin SDK.
            </li>
            <li>
              <span className="font-medium text-slate-900">AI Verification Boundary:</span>{" "}
              Gemini 3.1 Flash Lite root-cause reports always start as unverified hypotheses (<span className="font-mono text-xs">pending_review</span>) requiring human review before intervention creation.
            </li>
          </ul>
        </div>
      </section>

      {/* Admin-only User Management Directory */}
      {profile?.role === "admin" && authStatus === "active" ? (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Admin User Access & Role Management
                </h2>
                <p className="text-xs text-slate-500">
                  Activate pending viewer registrations and assign operational roles (admin, analyst, officer, viewer).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadAdminUsers()}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              Reload Directory
            </button>
          </div>

          {userNotice ? (
            <div className="mx-5 mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
              {userNotice}
            </div>
          ) : null}
          {usersError ? (
            <div className="mx-5 mt-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
              {usersError}
            </div>
          ) : null}

          {loadingUsers ? (
            <div className="p-5">
              <LoadingSkeleton rows={4} columns={5} />
            </div>
          ) : usersList.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No user documents returned from Firestore /users.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">User & UID</th>
                    <th className="py-3 px-3">Department</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Quick Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersList.map((u) => {
                    const isSelf = u.uid === profile.uid;
                    const busy = updatingUid === u.uid;
                    return (
                      <tr key={u.uid} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {u.displayName} {isSelf ? "(You)" : ""}
                          </div>
                          <div className="text-xs text-slate-600">{u.email}</div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {u.uid}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700">
                          {u.department ?? "Unassigned"}
                        </td>
                        <td className="py-3 px-3">
                          <select
                            aria-label={`Role for ${u.email}`}
                            disabled={isSelf || busy}
                            value={u.role}
                            onChange={(e) =>
                              void handleAdminUserChange(u.uid, {
                                role: e.target.value as UserRole,
                              })
                            }
                            className="px-2 py-1 text-xs bg-white border border-slate-300 rounded disabled:opacity-60"
                          >
                            <option value="viewer">viewer</option>
                            <option value="officer">officer</option>
                            <option value="analyst">analyst</option>
                            <option value="admin">admin</option>
                          </select>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            aria-label={`Status for ${u.email}`}
                            disabled={isSelf || busy}
                            value={u.status}
                            onChange={(e) =>
                              void handleAdminUserChange(u.uid, {
                                status: e.target.value as UserStatus,
                              })
                            }
                            className="px-2 py-1 text-xs bg-white border border-slate-300 rounded disabled:opacity-60"
                          >
                            <option value="pending">pending</option>
                            <option value="active">active</option>
                            <option value="suspended">suspended</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {u.status === "pending" && !isSelf ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleAdminUserChange(u.uid, {
                                  status: "active",
                                })
                              }
                              className="px-3 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded disabled:opacity-60"
                            >
                              Activate User
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400 font-mono">
                              {busy ? "Saving..." : u.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </AppShell>
  );
}
