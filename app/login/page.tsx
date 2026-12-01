"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Lock, LogIn, LogOut, Shield } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Recurring Pattern Detection",
    detail: "Group multilingual citizen grievances across wards and departments into risk-ranked clusters.",
  },
  {
    step: "02",
    title: "Geographic & Departmental Hotspots",
    detail: "Pinpoint district and ward-level recurrence concentrations across Madhya Pradesh.",
  },
  {
    step: "03",
    title: "Evidence-Grounded Root-Cause Investigation",
    detail: "Review AI-generated Five Whys hypotheses alongside supporting and missing evidence before officer approval.",
  },
  {
    step: "04",
    title: "Preventive Intervention Tracking",
    detail: "Assign corrective actions and verify post-intervention drops in recurring complaints.",
  },
];

export default function LoginPage() {
  const { user, loading, signingIn, authError, signInWithGoogle, signOutUser, clearError } =
    useAuth();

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
          <span>Phase 3 · Synthetic Pilot Mode</span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-md p-6 sm:p-8 space-y-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Lock className="w-3.5 h-3.5 text-blue-700" />
              <span>Officer Authentication</span>
            </div>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">
              Sign in to GRIP Console
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Authenticate with your authorized Google account via Firebase
              Authentication, or inspect the synthetic demonstration workspace.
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
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Authenticated via Firebase Auth</span>
                </div>
                <div className="text-sm font-semibold text-slate-900">
                  {user.displayName || "Authenticated Officer"}
                </div>
                <div className="text-xs text-slate-600 break-all">
                  {user.email || "No email on account"}
                </div>
                <div className="text-[11px] font-mono text-slate-500 break-all">
                  UID: {user.uid}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <Link
                  href="/dashboard"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                >
                  Open Dashboard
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
                Continue to Synthetic Workspace
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500">
            <Shield className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <p>
              Firestore security rules are currently set to strict default-deny.
              Operational views display clearly labeled synthetic Madhya Pradesh
              pilot records until Phase 4+ database integration.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
