import React from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
} from "lucide-react";

export type SemanticTone =
  | "critical"
  | "high"
  | "medium"
  | "low"
  | "positive"
  | "info"
  | "neutral";

const TONE_CLASSES: Record<SemanticTone, string> = {
  critical: "text-red-700",
  high: "text-amber-700",
  medium: "text-blue-700",
  low: "text-slate-600",
  positive: "text-emerald-700",
  info: "text-blue-700",
  neutral: "text-slate-600",
};

export function SemanticStatus({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: SemanticTone;
}) {
  const Icon =
    tone === "critical"
      ? AlertOctagon
      : tone === "high"
        ? AlertTriangle
        : tone === "positive"
          ? CheckCircle2
          : tone === "medium" || tone === "info"
            ? Info
            : Clock;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function riskTone(level: "critical" | "high" | "medium" | "low"): SemanticTone {
  return level;
}
