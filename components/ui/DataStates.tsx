"use client";

import React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { AlertTriangle, Cloud, Database, Inbox, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

export function LoadingSkeleton({
  rows = 5,
  columns = 4,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div
      className="bg-white border border-slate-200 rounded-md overflow-hidden"
      aria-busy="true"
      aria-label="Loading data"
    >
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between animate-pulse">
        <div className="h-4 w-44 bg-slate-200 rounded" />
        <div className="h-4 w-24 bg-slate-200 rounded" />
      </div>
      <div className="divide-y divide-slate-100 animate-pulse">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="px-4 py-3 grid gap-4"
            style={{
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            }}
          >
            {Array.from({ length: columns }).map((__, cIdx) => (
              <div key={cIdx} className="h-4 bg-slate-100 rounded" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReduced ? 0 : 0.16, ease: "easeOut" }}
      className="bg-white border border-slate-200 rounded-md px-6 py-12 text-center"
    >
      <div className="mx-auto w-10 h-10 rounded-md bg-slate-100 text-slate-500 flex items-center justify-center mb-3">
        <Inbox className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm text-slate-600 max-w-md mx-auto">
        {description}
      </p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
        >
          {actionLabel}
        </button>
      ) : null}
    </motion.div>
  );
}

export function ErrorState({
  title = "Unable to load intelligence view",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReduced ? 0 : 0.16, ease: "easeOut" }}
      className="bg-white border border-red-200 rounded-md p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
      role="alert"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-sm text-slate-600">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      ) : null}
    </motion.div>
  );
}

export function DataSourceBanner({
  scopeLabel,
  detail,
}: {
  scopeLabel: string;
  detail?: string;
}) {
  const { authStatus, profile, dataMode, setDataMode } = useAuth();
  const isLive = dataMode === "live" && authStatus === "active";

  const statusReason =
    authStatus === "unauthenticated"
      ? "Sign in with an active GRIP account to read/write Live Firestore Data."
      : authStatus === "missing_profile"
        ? "Account signed in, but no GRIP user profile exists yet — register or contact admin on Login/Settings."
        : authStatus === "pending"
          ? "Account is pending administrator activation; Live Firestore access activates once approved."
          : authStatus === "suspended"
            ? "Account is suspended; displaying read-only synthetic demonstration data."
            : "Live Firestore records are strictly separated from synthetic demonstration data.";

  return (
    <div
      className={`border rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
        isLive
          ? "bg-emerald-50/70 border-emerald-200 text-emerald-950"
          : "bg-white border-slate-200 text-slate-600"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isLive ? (
          <Cloud className="w-4 h-4 text-emerald-700 shrink-0" />
        ) : (
          <Database className="w-4 h-4 text-blue-700 shrink-0" />
        )}
        <span className="font-semibold text-slate-900">
          {isLive ? "Live Firestore Data" : "Synthetic Demo Data"}
        </span>
        {isLive && profile ? (
          <span className="font-mono text-[11px] px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded">
            role: {profile.role}
          </span>
        ) : null}
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <span className="truncate">{scopeLabel}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-slate-600">{detail ?? statusReason}</span>
        {authStatus === "active" ? (
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
            <button
              type="button"
              onClick={() => setDataMode("live")}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                dataMode === "live"
                  ? "bg-white text-emerald-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Live Firestore
            </button>
            <button
              type="button"
              onClick={() => setDataMode("synthetic")}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                dataMode === "synthetic"
                  ? "bg-white text-blue-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Synthetic Demo
            </button>
          </div>
        ) : (
          <Link
            href="/login"
            className="text-[11px] font-medium text-blue-700 hover:underline whitespace-nowrap"
          >
            Account Status →
          </Link>
        )}
      </div>
    </div>
  );
}

export function SyntheticDataBanner({
  scopeLabel,
  detail,
}: {
  scopeLabel: string;
  detail?: string;
}) {
  return <DataSourceBanner scopeLabel={scopeLabel} detail={detail} />;
}
