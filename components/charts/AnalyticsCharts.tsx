"use client";

import React, { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { DepartmentStat, TrendDataPoint } from "@/types/frontend";

export function ComplaintTrendChart({
  data,
  dateRangeLabel,
}: {
  data: TrendDataPoint[];
  dateRangeLabel: string;
}) {
  const prefersReduced = useReducedMotion();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <p className="text-sm text-slate-500 py-8 text-center">
        No trend points available for the selected range.
      </p>
    );
  }

  const width = 620;
  const height = 220;
  const padLeft = 38;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 32;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxVal = Math.max(
    10,
    ...data.map((d) => Math.max(d.totalComplaints, d.recurringComplaints))
  );
  const yCeiling = Math.ceil(maxVal / 10) * 10;

  const getX = (index: number) =>
    data.length === 1
      ? padLeft + innerW / 2
      : padLeft + (index / (data.length - 1)) * innerW;

  const getY = (val: number) =>
    padTop + innerH - (val / yCeiling) * innerH;

  const totalPath = data
    .map((d, i) => `${i === 0 ? "M" : "L"} ${getX(i).toFixed(1)} ${getY(d.totalComplaints).toFixed(1)}`)
    .join(" ");

  const recurringPath = data
    .map((d, i) => `${i === 0 ? "M" : "L"} ${getX(i).toFixed(1)} ${getY(d.recurringComplaints).toFixed(1)}`)
    .join(" ");

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) =>
    Math.round(yCeiling * ratio)
  );

  const activePoint = hoveredIdx !== null ? data[hoveredIdx] : data[data.length - 1];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
        <div className="flex items-center gap-4 text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-800 inline-block" />
            Total Complaints
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-700 inline-block" />
            Recurring Complaints
          </span>
        </div>
        {activePoint ? (
          <div className="font-mono tabular-nums text-slate-700">
            <span>{activePoint.period}</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span>Total {activePoint.totalComplaints}</span>
            <span className="mx-1.5 text-slate-300">/</span>
            <span className="text-blue-700 font-medium">
              Recurring {activePoint.recurringComplaints}
            </span>
          </div>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-56 overflow-visible"
        role="img"
        aria-label={`Complaint trend chart for ${dateRangeLabel}`}
      >
        {yTicks.map((tick) => {
          const y = getY(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {tick}
              </text>
            </g>
          );
        })}

        <motion.path
          d={totalPath}
          fill="none"
          stroke="#1e293b"
          strokeWidth="2"
          strokeLinejoin="round"
          initial={prefersReduced ? false : { pathLength: 0, opacity: 0.4 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: prefersReduced ? 0 : 0.45, ease: "easeOut" }}
        />
        <motion.path
          d={recurringPath}
          fill="none"
          stroke="#1d4ed8"
          strokeWidth="2"
          strokeLinejoin="round"
          initial={prefersReduced ? false : { pathLength: 0, opacity: 0.4 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: prefersReduced ? 0 : 0.55, ease: "easeOut" }}
        />

        {data.map((d, idx) => {
          const x = getX(idx);
          const yTotal = getY(d.totalComplaints);
          const yRec = getY(d.recurringComplaints);
          const isHovered = hoveredIdx === idx;
          return (
            <g
              key={d.period}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <line
                x1={x}
                y1={padTop}
                x2={x}
                y2={height - padBottom}
                stroke={isHovered ? "#94a3b8" : "transparent"}
                strokeDasharray="3 3"
              />
              <circle
                cx={x}
                cy={yTotal}
                r={isHovered ? 4.5 : 3}
                fill="#1e293b"
              />
              <circle
                cx={x}
                cy={yRec}
                r={isHovered ? 4.5 : 3}
                fill="#1d4ed8"
              />
              <rect
                x={x - 24}
                y={padTop}
                width={48}
                height={innerH + padBottom}
                fill="transparent"
              />
              <text
                x={x}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-600 text-[10px] font-mono"
              >
                {d.period}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function DepartmentBarChart({
  stats,
}: {
  stats: DepartmentStat[];
}) {
  const prefersReduced = useReducedMotion();
  const maxComplaints = Math.max(1, ...stats.map((s) => s.totalComplaints));

  return (
    <div className="space-y-3.5">
      {stats.map((dept) => {
        const totalPct = Math.round((dept.totalComplaints / maxComplaints) * 100);
        const recPct = Math.round(
          (dept.recurringComplaints / maxComplaints) * 100
        );
        return (
          <div key={dept.departmentId} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-slate-800 truncate">
                {dept.departmentName}
              </span>
              <span className="font-mono tabular-nums text-slate-600 shrink-0">
                {dept.recurringComplaints}/{dept.totalComplaints} recurring (
                {dept.recurrenceRate}%)
              </span>
            </div>
            <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden relative">
              <motion.div
                className="h-full bg-slate-300 rounded-sm"
                initial={prefersReduced ? false : { width: 0 }}
                animate={{ width: `${totalPct}%` }}
                transition={{ duration: prefersReduced ? 0 : 0.35, ease: "easeOut" }}
              />
              <motion.div
                className="h-full bg-blue-700 rounded-sm absolute top-0 left-0"
                initial={prefersReduced ? false : { width: 0 }}
                animate={{ width: `${recPct}%` }}
                transition={{ duration: prefersReduced ? 0 : 0.42, ease: "easeOut" }}
              />
            </div>
          </div>
        );
      })}
      <div className="pt-2 border-t border-slate-100 flex items-center gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 bg-blue-700 inline-block rounded-xs" />
          Recurring
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 bg-slate-300 inline-block rounded-xs" />
          Total Volume
        </span>
      </div>
    </div>
  );
}

export function RecurrenceComparisonBar({
  baseline,
  postCount,
}: {
  baseline: number;
  postCount: number | null;
}) {
  const prefersReduced = useReducedMotion();
  const maxVal = Math.max(baseline, postCount ?? 0, 1);
  const baseWidth = Math.round((baseline / maxVal) * 100);
  const postWidth =
    postCount !== null ? Math.round((postCount / maxVal) * 100) : 0;

  return (
    <div className="space-y-1.5 text-[11px] font-mono tabular-nums">
      <div className="flex items-center gap-2">
        <span className="w-16 text-slate-500">Baseline</span>
        <div className="flex-1 h-2 bg-slate-100 rounded-sm overflow-hidden">
          <motion.div
            className="h-full bg-slate-600"
            initial={prefersReduced ? false : { width: 0 }}
            animate={{ width: `${baseWidth}%` }}
            transition={{ duration: prefersReduced ? 0 : 0.32, ease: "easeOut" }}
          />
        </div>
        <span className="w-7 text-right text-slate-700">{baseline}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="w-16 text-slate-500">Post-Fix</span>
        <div className="flex-1 h-2 bg-slate-100 rounded-sm overflow-hidden">
          {postCount !== null ? (
            <motion.div
              className="h-full bg-emerald-600"
              initial={prefersReduced ? false : { width: 0 }}
              animate={{ width: `${postWidth}%` }}
              transition={{ duration: prefersReduced ? 0 : 0.4, ease: "easeOut" }}
            />
          ) : null}
        </div>
        <span className="w-7 text-right text-slate-700">
          {postCount !== null ? postCount : "—"}
        </span>
      </div>
    </div>
  );
}
