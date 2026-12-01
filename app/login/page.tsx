"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  Shield,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Recurring Pattern Detection",
    detail:
      "Group multilingual citizen grievances across wards and departments into risk-ranked clusters.",
  },
  {
    step: "02",
    title: "Geographic & Departmental Hotspots",
    detail:
      "Pinpoint district and ward-level recurrence concentrations across Madhya Pradesh.",
  },
  {
    step: "03",
    title: "Evidence-Grounded Root-Cause Investigation",
    detail:
      "Review Gemini 3.1 Flash Lite Five Whys hypotheses alongside supporting and missing evidence before officer approval.",
  },
  {
    step: "04",
    title: "Preventive Intervention Tracking",
    detail:
      "Assign corrective actions to active officers and verify post-intervention drops in recurring complaints.",
  },
];

export default function LoginPage() {
  const {
    user,
    profile,
    authStatus,
    profileError,
    loading,
    signingIn,
    authError,
    signInWithGoogle,
    signOutUser,
    refreshProfile,
    registerPendingProfile,
    clearError,
  } = useAuth();

  const [displayName, setDisplayName] = useState("");
  const [department, setDepartment] = useState("");
  const [registering, setRegistering] = useState(false);
  const [registerFeedback, setRegisterFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegistering(true);
    setRegisterFeedback(null);
    const res = await registerPendingProfile({
      ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      ...(department.trim() ? { department: department.trim() } : {}),
    });
    if (res.ok) {
      setRegisterFeedback({
        type: "ok",
        text: "Viewer profile created in Firestore with 'pending' status. An administrator can now activate your role in Settings.",
      });
    } else {
      setRegisterFeedback({
        type: "err",
        text: res.error ?? "Unable to register pending viewer profile.",
      });
    }
    setRegistering(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Brand & Workflow Panel */}
      <div className="lg:w-[46%] bg-slate-900 text-slate-100 p-8 sm:p-12 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 rounded-md bg-blue-700 text-white text-xs font-bold flex items-center justify-center tracking-wider">
              GR
            </span>
            <span className="font-display font-semibold text-lg tracking-tight text-white">
              GRIP Madhya Pradesh
            </span>
          </div>

          <div className="mt-10 max-w-lg">
            <p className="text-xs font-medium text-blue-400">
              Public-Service Grievance Intelligence
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-white tracking-tight text-balance">
              Grievance Root-Cause Intelligence & Prevention
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Operational analytics workspace for Madhya Pradesh administrative
              officers and analysts to diagnose systemic service failures and
              measure preventive outcomes.
            </p>
          </div>

          <div className="mt-10 space-y-5 max-w-lg">
            {WORKFLOW_STEPS.map((item) => (
              <div key={item.step} className="flex items-start gap-3.5">
                <span className="font-mono text-xs text-blue-400 pt-0.5 shrink-0">
                  {item.step}.
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    {item.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-800 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>Firebase Project: composite-bonito-k53bd</span>
          <span>Live Firestore & Role-Gated Access</span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-md p-6 sm:p-8 space-y-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Lock className="w-3.5 h-3.5 text-blue-700" />
              <span>Officer Authentication & RBAC</span>
            </div>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">
              Sign in to GRIP Console
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Authenticate with Google via Firebase Authentication to access Live
              Firestore records, or explore the clearly labeled Synthetic Demo
              workspace.
            </p>
          </div>

          {authError ? (
            <div
              className="p-3.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-start justify-between gap-3"
              role="alert"
            >
              <span>{authError}</span>
              <button
                type="button"
                onClick={clearError}
                className="text-red-700 font-medium underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {loading ? (
            <div className="py-6 text-center text-sm text-slate-500">
              Checking active Firebase session...
            </div>
          ) : user ? (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Firebase Auth Verified
                  </span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                    {authStatus}
                  </span>
                </div>
                <div className="text-sm font-semibold text-slate-900">
                  {profile?.displayName || user.displayName || "Authenticated User"}
                </div>
                <div className="text-xs text-slate-600 break-all">
                  {user.email || "No email on account"}
                </div>
                <div className="text-[11px] font-mono text-slate-500 break-all">
                  UID: {user.uid}
                </div>
                {profile ? (
                  <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-2 text-xs">
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-mono">
                      role: {profile.role}
                    </span>
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-mono">
                      status: {profile.status}
                    </span>
                    {profile.department ? (
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded">
                        {profile.department}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {authStatus === "missing_profile" ? (
                <form
                  onSubmit={handleRegister}
                  className="p-4 bg-blue-50/70 border border-blue-200 rounded-md space-y-3"
                >
                  <div className="flex items-start gap-2 text-xs text-blue-950">
                    <UserPlus className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">
                        GRIP User Profile Not Provisioned Yet
                      </div>
                      <p className="mt-0.5 text-blue-900">
                        Self-registration creates a <span className="font-mono">pending</span>{" "}
                        <span className="font-mono">viewer</span> profile in{" "}
                        <span className="font-mono">/users/{user.uid}</span>. An
                        administrator must activate your account and assign your
                        operational role.
                      </p>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={user.displayName || "Full Name (optional)"}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-blue-200 rounded-md"
                  />
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Department e.g. Public Health Engineering (optional)"
                    className="w-full px-3 py-1.5 text-xs bg-white border border-blue-200 rounded-md"
                  />
                  <button
                    type="submit"
                    disabled={registering}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {registering
                      ? "Creating Pending Viewer Profile..."
                      : "Register Pending Viewer Profile"}
                  </button>
                </form>
              ) : null}

              {authStatus === "pending" ? (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <div className="font-semibold">
                      Pending Administrator Activation
                    </div>
                    <p>
                      {profileError ||
                        "Your viewer profile is registered and awaiting administrator activation."}
                    </p>
                    <button
                      type="button"
                      onClick={() => void refreshProfile()}
                      className="inline-flex items-center gap-1 font-medium text-amber-950 underline"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Re-check Activation Status
                    </button>
                  </div>
                </div>
              ) : null}

              {authStatus === "suspended" || authStatus === "error" || authStatus === "email_unverified" ? (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Access Restricted ({authStatus})</div>
                    <p className="mt-0.5">{profileError}</p>
                  </div>
                </div>
              ) : null}

              {registerFeedback ? (
                <div
                  className={`p-3 rounded-md text-xs border ${
                    registerFeedback.type === "ok"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-red-50 border-red-200 text-red-900"
                  }`}
                >
                  {registerFeedback.text}
                </div>
              ) : null}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <Link
                  href="/dashboard"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                >
                  {authStatus === "active"
                    ? "Open Live Console"
                    : "Open Demo Workspace"}
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInWithGoogle()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                {signingIn ? "Signing in with Google..." : "Sign in with Google"}
              </button>

              <Link
                href="/dashboard"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors whitespace-nowrap"
              >
                Continue to Synthetic Demo Workspace
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500">
            <Shield className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <p>
              Firestore security rules enforce active DB-backed RBAC for all
              grievance, cluster, root-cause, and intervention records. Signed-out
              and pending accounts only view clearly labeled synthetic demo data.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
