export function extractGrievanceIdsFromText(text: string): string[] {
  const matches = text.match(/\b(?:MP-)?GRV-[A-Za-z0-9_-]+\b/g) ?? [];
  return Array.from(new Set(matches));
}

export interface InterventionConfounderCheck {
  isOverdue: boolean;
  reductionPercent: number | null;
  validityLabel:
    | "Verified (Caller-Reported)"
    | "Short-Window Preliminary Signal"
    | "Completed — Pending Review"
    | "Pending Execution & Measurement";
  causalWarning: string;
  caveats: string[];
}

export function evaluateInterventionMeasurability(params: {
  status: string;
  deadline: string;
  department: string;
  baselineRecurrence: number;
  postInterventionRecurrence: number | null;
  verificationWindowDays: number | null;
  measurementSource: string;
  evidenceCount: number;
  existingCaveats?: readonly string[];
  nowMs?: number;
}): InterventionConfounderCheck {
  const nowMs = params.nowMs ?? Date.now();
  const deadlineMs = Date.parse(params.deadline);
  const isOverdue =
    params.status !== "completed" &&
    params.status !== "verified_effective" &&
    Number.isFinite(deadlineMs) &&
    deadlineMs < nowMs;

  const hasPost =
    params.postInterventionRecurrence !== null && params.baselineRecurrence > 0;
  const reductionPercent = hasPost
    ? Math.round(
        ((params.baselineRecurrence - (params.postInterventionRecurrence ?? 0)) /
          params.baselineRecurrence) *
          100
      )
    : null;

  const caveats: string[] = [...(params.existingCaveats ?? [])];
  const deptLower = params.department.toLowerCase();

  if (params.measurementSource === "caller_reported") {
    if (!caveats.some((c) => c.toLowerCase().includes("caller_reported"))) {
      caveats.push(
        "Attribution is marked caller_reported under Starter Tier; pair complaint counts with field inspection logs before claiming causal impact."
      );
    }
  }

  if (
    typeof params.verificationWindowDays === "number" &&
    params.verificationWindowDays <= 21
  ) {
    if (!caveats.some((c) => c.includes("14") || c.toLowerCase().includes("window"))) {
      caveats.push(
        `Observation window (${params.verificationWindowDays} days) is short; re-check after 45–60 days to rule out temporary reporting lulls.`
      );
    }
  }

  if (params.baselineRecurrence > 0 && params.baselineRecurrence < 12) {
    if (!caveats.some((c) => c.toLowerCase().includes("small sample"))) {
      caveats.push(
        `Small baseline volume (${params.baselineRecurrence} complaints) makes percentage change sensitive to minor reporting shifts.`
      );
    }
  }

  if (
    deptLower.includes("urban") ||
    deptLower.includes("water") ||
    deptLower.includes("public works") ||
    deptLower.includes("electricity")
  ) {
    if (!caveats.some((c) => c.toLowerCase().includes("season") || c.toLowerCase().includes("weather") || c.toLowerCase().includes("rainfall"))) {
      caveats.push(
        "Seasonal demand, rainfall, or feeder load shifts can raise or lower intake volume independently of the repair."
      );
    }
  }

  if (hasPost && params.evidenceCount === 0) {
    caveats.push(
      "No linked post-intervention grievance/audit evidence IDs attached yet; attach field verification IDs before final closure."
    );
  }

  let validityLabel: InterventionConfounderCheck["validityLabel"] =
    "Pending Execution & Measurement";
  if (params.status === "verified_effective") {
    validityLabel =
      typeof params.verificationWindowDays === "number" &&
      params.verificationWindowDays < 21
        ? "Short-Window Preliminary Signal"
        : "Verified (Caller-Reported)";
  } else if (params.status === "completed") {
    validityLabel = "Completed — Pending Review";
  }

  const causalWarning =
    reductionPercent !== null
      ? `Observed ${reductionPercent}% volume reduction (${params.baselineRecurrence} → ${params.postInterventionRecurrence}) reflects reported complaint intake over the observation window and does not prove sole causality without field audit.`
      : "No post-intervention recurrence count recorded yet; effectiveness cannot be claimed prior to execution completion and observation.";

  return {
    isOverdue,
    reductionPercent,
    validityLabel,
    causalWarning,
    caveats: Array.from(new Set(caveats)),
  };
}
