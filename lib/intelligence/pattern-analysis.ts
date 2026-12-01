import type { ClusterDoc, GrievanceDoc } from "@/schemas";

export type PatternType =
  | "duplicate_incident"
  | "unresolved_reopened"
  | "location_recurrence"
  | "asset_service_failure"
  | "cross_district_systemic";

export type HeuristicEvidenceStrength =
  | "strong_heuristic"
  | "moderate_heuristic"
  | "preliminary_heuristic";

export interface ClusterExplainability {
  primaryPatternType: PatternType;
  patternTypeLabel: string;
  secondarySignals: string[];
  assetSignals: string[];
  evidenceStrength: HeuristicEvidenceStrength;
  evidenceStrengthLabel: string;
  detectionExplanation: string;
  dateSpanLabel: string;
  representativeGrievanceIds: string[];
}

export interface SystemicCrossDistrictPattern {
  patternKey: string;
  department: string;
  category: string;
  districts: string[];
  clusterIds: string[];
  totalComplaints: number;
  rationale: string;
}

const ASSET_SIGNAL_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "DTR #214 / Distribution Transformer", regex: /\bDTR\s*#?\s*\d+|\btransformer\b|ट्रांसफार्मर/i },
  { label: "11kV / Evening Power Feeder", regex: /\b11\s?kv\b|\bfeeder\b|फीडर/i },
  { label: "OHT / Pump House Supply Line", regex: /\bOHT\b|overhead tank|pump house|टंकी/i },
  { label: "Distribution Pipeline & Drain Proximity", regex: /\bpipeline\b|\bpipe\b|sewage|drain|नल|पाइपलाइन|नाले|नाल/i },
  { label: "Stormwater Outfall & Waste Tipper Route", regex: /\btipper\b|kachra gaadi|desilt|stormwater|नाला|कचरा/i },
  { label: "RCMS Portal / TSM Demarcation Desk", regex: /\bRCMS\b|\bTSM\b|namantaran|seemankan|patwari|नामांतरण|पटवारी/i },
  { label: "Utility Trench & Road Sub-Base", regex: /\btrench\b|cold-mix|subsurface|patch|सड़क|गड्ढे/i },
  { label: "District OPD Pharmacy & CHC Lab Store", regex: /\bOPD\b|\bCHC\b|\bCBC\b|reagent|stockout|दवा/i },
  { label: "Handpump Riser Pipe Assembly", regex: /\bhandpump\b|riser pipe|हैंडपंप/i },
];

export function extractInfrastructureSignals(texts: readonly string[]): string[] {
  const joined = texts.join(" \n ");
  const matched: string[] = [];
  for (const rule of ASSET_SIGNAL_PATTERNS) {
    if (rule.regex.test(joined)) {
      matched.push(rule.label);
    }
  }
  return matched;
}

export function patternTypeLabel(type: PatternType): string {
  switch (type) {
    case "duplicate_incident":
      return "Duplicate Incident Cluster";
    case "unresolved_reopened":
      return "Unresolved / Reopened Loop";
    case "location_recurrence":
      return "Same-Ward Location Recurrence";
    case "asset_service_failure":
      return "Shared Asset / Service Failure";
    case "cross_district_systemic":
      return "Cross-District Systemic Pattern";
  }
}

export function classifyClusterExplainability(params: {
  cluster: Pick<
    ClusterDoc,
    | "clusterId"
    | "department"
    | "category"
    | "district"
    | "grievanceIds"
    | "complaintCount"
    | "recurrenceRate"
    | "growthRate"
    | "createdAt"
    | "updatedAt"
  >;
  grievances: readonly Pick<
    GrievanceDoc,
    | "grievanceId"
    | "originalDescription"
    | "normalizedDescription"
    | "ward"
    | "district"
    | "status"
    | "reopened"
    | "resolutionRemarks"
    | "submissionDate"
  >[];
  affectedDistrictsOverride?: readonly string[];
  duplicatePairsCount?: number;
}): ClusterExplainability {
  const { cluster, grievances } = params;
  const affectedDistricts =
    params.affectedDistrictsOverride && params.affectedDistrictsOverride.length > 0
      ? params.affectedDistrictsOverride
      : Array.from(new Set([cluster.district, ...grievances.map((g) => g.district)]));

  const texts = grievances.flatMap((g) => [
    g.originalDescription,
    g.normalizedDescription,
    g.ward,
    g.resolutionRemarks ?? "",
  ]);
  const assetSignals = extractInfrastructureSignals(texts);

  const reopenedTickets = grievances.filter(
    (g) => g.reopened > 0 || g.status === "reopened"
  ).length;
  const wardCounts = new Map<string, number>();
  for (const g of grievances) {
    wardCounts.set(g.ward, (wardCounts.get(g.ward) ?? 0) + 1);
  }
  const topWard = Array.from(wardCounts.entries()).sort((a, b) => b[1] - a[1])[0];
  const duplicatePairsCount = params.duplicatePairsCount ?? 0;

  let primaryPatternType: PatternType = "location_recurrence";
  if (affectedDistricts.length >= 2) {
    primaryPatternType = "cross_district_systemic";
  } else if (
    reopenedTickets >= Math.max(2, Math.ceil(grievances.length * 0.5)) &&
    grievances.length > 0
  ) {
    primaryPatternType = "unresolved_reopened";
  } else if (assetSignals.length >= 1) {
    primaryPatternType = "asset_service_failure";
  } else if (duplicatePairsCount >= 2) {
    primaryPatternType = "duplicate_incident";
  }

  const secondarySignals: string[] = [];
  if (reopenedTickets > 0) {
    secondarySignals.push(`${reopenedTickets} reopened ticket(s)`);
  }
  if (topWard && topWard[1] >= 2) {
    secondarySignals.push(`${topWard[0]} concentration (${topWard[1]} linked reports)`);
  }
  if (duplicatePairsCount > 0) {
    secondarySignals.push(`${duplicatePairsCount} multi-signal near-duplicate pair(s)`);
  }
  if (affectedDistricts.length >= 2) {
    secondarySignals.push(`Spans ${affectedDistricts.length} districts (${affectedDistricts.join(", ")})`);
  }
  if (cluster.growthRate > 0) {
    secondarySignals.push(`Rising trend (+${cluster.growthRate}%)`);
  }

  // Heuristic evidence strength (explicitly non-probabilistic)
  let strengthScore = 0;
  if (cluster.complaintCount >= 15 || grievances.length >= 3) strengthScore += 2;
  else if (grievances.length >= 2) strengthScore += 1;
  if (cluster.recurrenceRate >= 0.6) strengthScore += 2;
  else if (cluster.recurrenceRate >= 0.4) strengthScore += 1;
  if (reopenedTickets >= 2 || duplicatePairsCount >= 1) strengthScore += 1;
  if (assetSignals.length >= 1) strengthScore += 1;

  const evidenceStrength: HeuristicEvidenceStrength =
    strengthScore >= 5
      ? "strong_heuristic"
      : strengthScore >= 3
        ? "moderate_heuristic"
        : "preliminary_heuristic";

  const evidenceStrengthLabel =
    evidenceStrength === "strong_heuristic"
      ? "Strong Heuristic Evidence (Non-Probabilistic)"
      : evidenceStrength === "moderate_heuristic"
        ? "Moderate Heuristic Evidence (Non-Probabilistic)"
        : "Preliminary Heuristic Evidence (Non-Probabilistic)";

  const dates = grievances
    .map((g) => g.submissionDate.slice(0, 10))
    .filter(Boolean)
    .sort();
  const firstDate = dates[0] ?? cluster.createdAt.slice(0, 10);
  const lastDate = dates[dates.length - 1] ?? cluster.updatedAt.slice(0, 10);
  const dateSpanLabel = firstDate === lastDate ? firstDate : `${firstDate} → ${lastDate}`;

  const representativeGrievanceIds =
    grievances.length > 0
      ? grievances.slice(0, 4).map((g) => g.grievanceId)
      : cluster.grievanceIds.slice(0, 4);

  const rationaleParts: string[] = [
    `Grouped ${cluster.complaintCount} grievance(s) under ${cluster.department} / ${cluster.category}`,
  ];
  if (topWard) {
    rationaleParts.push(
      `concentrated around ${topWard[0]}${affectedDistricts.length > 1 ? ` across ${affectedDistricts.join(" & ")}` : ` (${cluster.district})`}`
    );
  }
  if (assetSignals.length > 0) {
    rationaleParts.push(`sharing signal: ${assetSignals[0]}`);
  }
  if (reopenedTickets > 0) {
    rationaleParts.push(`with ${reopenedTickets} reopened complaint(s) indicating symptomatic closures`);
  }

  return {
    primaryPatternType,
    patternTypeLabel: patternTypeLabel(primaryPatternType),
    secondarySignals,
    assetSignals,
    evidenceStrength,
    evidenceStrengthLabel,
    detectionExplanation: `${rationaleParts.join(" ")}.`,
    dateSpanLabel,
    representativeGrievanceIds,
  };
}

export function detectSystemicCrossDistrictPatterns(
  clusters: ReadonlyArray<{
    clusterId: string;
    department: string;
    category: string;
    district: string;
    affectedDistricts?: readonly string[];
    complaintCount: number;
  }>
): SystemicCrossDistrictPattern[] {
  const byDeptCategory = new Map<
    string,
    {
      department: string;
      category: string;
      districts: Set<string>;
      clusterIds: Set<string>;
      totalComplaints: number;
    }
  >();

  for (const c of clusters) {
    const key = `${c.department.trim().toLowerCase()}||${c.category.trim().toLowerCase()}`;
    const bucket = byDeptCategory.get(key) ?? {
      department: c.department,
      category: c.category,
      districts: new Set<string>(),
      clusterIds: new Set<string>(),
      totalComplaints: 0,
    };
    const dists =
      c.affectedDistricts && c.affectedDistricts.length > 0
        ? c.affectedDistricts
        : [c.district];
    for (const d of dists) bucket.districts.add(d);
    bucket.clusterIds.add(c.clusterId);
    bucket.totalComplaints += c.complaintCount;
    byDeptCategory.set(key, bucket);
  }

  const systemic: SystemicCrossDistrictPattern[] = [];
  for (const [patternKey, item] of byDeptCategory.entries()) {
    if (item.districts.size >= 2) {
      const districts = Array.from(item.districts).sort();
      const clusterIds = Array.from(item.clusterIds);
      systemic.push({
        patternKey,
        department: item.department,
        category: item.category,
        districts,
        clusterIds,
        totalComplaints: item.totalComplaints,
        rationale: `${item.category} spans ${districts.length} districts (${districts.join(", ")}) across ${clusterIds.length} cluster(s), signaling a wider departmental workflow bottleneck rather than an isolated local failure.`,
      });
    }
  }

  return systemic.sort((a, b) => b.totalComplaints - a.totalComplaints);
}
