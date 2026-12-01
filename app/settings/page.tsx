"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/components/auth/AuthProvider";
import { ErrorState, LoadingSkeleton } from "@/components/ui/DataStates";
import { SemanticStatus } from "@/components/ui/RiskIndicator";
import {
  gripFrontendService,
  type BackendHealthPayload,
} from "@/services/api/grip-client";

export default function SettingsPage() {
  const { user, getIdToken, signInWithGoogle, signOutUser } = useAuth();
  const [health, setHealth] = useState<BackendHealthPayload | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [probeState, setProbeState] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);

  const loadHealth = async () => {
    setLoadingHealth(true);
    setHealthError(null);
    try {
      const res = await gripFrontendService.fetchLiveHealth();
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
  };

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const res = await gripFrontendService.fetchLiveHealth();
        if (active) {
          if (res.ok && res.data) {
            setHealth(res.data);
          } else {
            setHealthError(res.error ?? "Backend health check failed.");
          }
          setLoadingHealth(false);
        }
      } catch (err) {
        if (active) {
          setHealthError(
            err instanceof Error ? err.message : "Unable to reach /api/health."
          );
          setLoadingHealth(false);
        }
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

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

  return (
    <AppShell
      pageTitle="System & Settings"
      pageSubtitle="Inspect live backend connectivity via GET /api/health, Firebase Authentication status, and active Phase 3 data boundaries."
      headerActions={
        <button
          type="button"
          onClick={() => void loadHealth()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-md whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Health
        </button>
      }
    >
      {/* Live Backend Health Section */}
      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Live Backend Health Diagnostics (GET /api/health)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real response from the Phase 2 Next.js App Router health endpoint.
            </p>
          </div>
          {health ? (
            <SemanticStatus
              label={
                health.status === "ok" ? "Backend Operational" : "Degraded"
              }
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
                Server Environment
              </div>
              <div className="text-xs text-slate-800">
                Service: <span className="font-mono">{health.service}</span> (v
                {health.version})
              </div>
              <div className="text-xs text-slate-800">
                Runtime: <span className="font-mono">{health.environment.nodeEnv}</span>
              </div>
              <div className="text-xs text-slate-800">
                GEMINI_API_KEY present:{" "}
                <span className="font-mono">
                  {health.environment.geminiConfigured ? "true" : "false (unset)"}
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
                <span className="font-mono">{health.checks.firestore}</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Firebase Auth & Authenticated Probe */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Firebase Authentication Session
            </h2>
          </div>

          {user ? (
            <div className="space-y-3 text-sm">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-1 text-xs">
                <div>
                  <span className="text-slate-500">Signed-in User: </span>
                  <span className="font-medium text-slate-900">
                    {user.displayName || "Officer"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Email: </span>
                  <span className="text-slate-800">{user.email}</span>
                </div>
                <div className="font-mono text-slate-600">UID: {user.uid}</div>
              </div>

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
                authenticated ID token verification against{" "}
                <span className="font-mono text-xs">/api/health?checkFirestore=true</span>.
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

        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Data Source & Security Boundaries
          </h2>
          <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
            <li>
              <span className="font-medium text-slate-900">Active UI Dataset:</span>{" "}
              Centralized synthetic Madhya Pradesh sample (<span className="font-mono text-xs">data/mock/grip-mock-dataset.ts</span>).
            </li>
            <li>
              <span className="font-medium text-slate-900">Firestore Security Rules:</span>{" "}
              Default-deny (<span className="font-mono text-xs">allow read, write: if false</span>) remains active; an authenticated Firestore probe accurately returns <span className="font-mono text-xs">permission_denied</span> until collection rules are deployed.
            </li>
            <li>
              <span className="font-medium text-slate-900">Server Secret Protection:</span>{" "}
              <span className="font-mono text-xs">GEMINI_API_KEY</span> is never sent to browser bundles and is accessed solely on the server.
            </li>
            <li>
              <span className="font-medium text-slate-900">Audit & Import Trust Boundary:</span>{" "}
              Under Starter Tier (ID-token forwarding without Admin SDK), audit logs and import commit records are tagged <span className="font-mono text-xs">caller_reported</span> and are never presented as independently server-verified operations.
            </li>
          </ul>
        </div>
      </section>
    </AppShell>
  );
}
