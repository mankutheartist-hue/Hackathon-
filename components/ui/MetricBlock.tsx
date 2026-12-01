"use client";

import React from "react";
import { AnimatedCountValue } from "@/components/ui/MotionPrimitives";

export function MetricBlock({
  label,
  value,
  dateRange,
  footnote,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  dateRange: string;
  footnote?: string;
  tone?: "neutral" | "info" | "warning" | "critical" | "positive";
}) {
  const toneText =
    tone === "critical"
      ? "text-red-700"
      : tone === "warning"
        ? "text-amber-700"
        : tone === "positive"
          ? "text-emerald-700"
          : tone === "info"
            ? "text-blue-700"
            : "text-slate-600";

  return (
    <div className="bg-white border border-slate-200 hover:border-slate-300 rounded-md p-4 flex flex-col justify-between transition-colors shadow-2xs hover:shadow-xs">
      <div>
        <p className="text-xs font-medium text-slate-600">{label}</p>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
          <AnimatedCountValue value={value} />
        </p>
      </div>
      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-500 truncate">{dateRange}</span>
        {footnote ? (
          <span className={`font-medium shrink-0 tabular-nums ${toneText}`}>
            {footnote}
          </span>
        ) : null}
      </div>
    </div>
  );
}
