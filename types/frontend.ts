export type DataSourceMode = "synthetic_mock" | "live_api";

export type GrievanceStatus = "open" | "in_progress" | "resolved" | "reopened";
export type GrievanceSeverity = "critical" | "high" | "medium" | "low";
export type OriginalLanguage = "hi" | "en" | "hinglish";

export interface GrievanceRecord {
  grievanceId: string;
  departmentId: string;
  departmentName: string;
  serviceCategory: string;
  issueCategory: string;
  description: string;
  originalLanguage: OriginalLanguage;
  normalizedDescription: string;
  district: string;
  division: string;
  block: string;
  ward: string;
  locationText: string;
  submittedAt: string;
  updatedAt: string;
  status: GrievanceStatus;
  resolutionRemarks: string | null;
  resolutionType: string | null;
  reopenedCount: number;
  satisfactionStatus: "satisfied" | "dissatisfied" | "pending";
  isRepeated: boolean;
  duplicateOf?: string;
  clusterId?: string;
  severity: GrievanceSeverity;
  source: string;
  isSynthetic: true;
}

export type RiskLevel = "critical" | "high" | "medium" | "low";
export type ClusterStatus =
  | "active"
  | "under_investigation"
  | "mitigating"
  | "resolved";

export interface ClusterRecord {
  clusterId: string;
  title: string;
  departmentId: string;
  departmentName: string;
  serviceCategory: string;
  issueCategory: string;
  grievanceIds: string[];
  complaintCount: number;
  affectedDistricts: string[];
  affectedWards: string[];
  firstDetectedAt: string;
  lastDetectedAt: string;
  recurrenceRate: number; // 0-1
  reopenRate: number; // 0-1
  growthRate: number; // percentage change e.g. 24 means +24%
  riskScore: number; // 0-100
  riskLevel: RiskLevel;
  clusterStatus: ClusterStatus;
  trendDirection: "rising" | "stable" | "declining";
  weeklyCounts: { week: string; count: number }[];
  isSynthetic: true;
}

export interface DistrictMetric {
  district: string;
  division: string;
  regionZone: "North" | "Central" | "West" | "East" | "South";
  totalComplaints: number;
  recurringComplaints: number;
  recurrenceRate: number;
  highRiskClusters: number;
  dominantDepartment: string;
  dominantCategory: string;
  hotspotWards: string[];
  monthOverMonthDelta: number;
  isSynthetic: true;
}

export type HumanValidationStatus =
  | "pending_review"
  | "approved"
  | "needs_investigation"
  | "rejected";

export interface RootCauseHypothesis {
  hypothesisId: string;
  title: string;
  explanation: string;
  verificationState: "ai_hypothesis" | "officer_verified" | "disputed";
  evidenceRefs: string[];
  plausibilityNote?: string;
}

export interface FiveWhyStep {
  level: number;
  question: string;
  finding: string;
  evidenceNote: string;
}

export interface RootCauseReport {
  reportId: string;
  clusterId: string;
  clusterTitle: string;
  departmentName: string;
  districtSummary: string;
  problemSummary: string;
  observedPatterns: string[];
  probableRootCauses: RootCauseHypothesis[];
  alternativeExplanations?: string[];
  fiveWhysAnalysis: FiveWhyStep[];
  supportingEvidence: string[];
  contradictoryEvidence: string[];
  missingInformation: string[];
  confidence: number; // 0-1
  confidenceLabel: "Low" | "Moderate" | "Moderate-High" | "High";
  confidenceExplanation: string;
  recommendedInvestigations: string[];
  recommendedInterventions: string[];
  humanValidationStatus: HumanValidationStatus;
  validatedBy: string | null;
  validatedAt: string | null;
  validationNotes: string | null;
  isAiGenerated: true;
  isSynthetic: true;
  createdAt: string;
}

export type InterventionStatus =
  | "proposed"
  | "approved"
  | "in_progress"
  | "completed"
  | "verified_effective";

export interface InterventionRecord {
  interventionId: string;
  clusterId: string;
  clusterTitle: string;
  rootCauseReportId: string;
  targetRootCauseSummary?: string;
  title: string;
  description: string;
  actionCategory:
    | "Infrastructure Repair"
    | "Process Reform"
    | "Staffing & Scheduling"
    | "Audit & Accountability"
    | "Preventive Maintenance";
  responsibleDepartment: string;
  assignedOfficer: string;
  districtScope: string;
  priority: "critical" | "high" | "medium";
  deadline: string;
  status: InterventionStatus;
  expectedOutcome: string;
  verificationPeriod: string;
  baselineComplaintCount: number;
  postInterventionComplaintCount: number | null;
  effectivenessScore: number | null; // percentage reduction
  effectivenessStatus: "effective" | "partially_effective" | "pending_measurement";
  measurementSourceLabel?: "caller_reported" | "unmeasured";
  verificationEvidenceIds?: string[];
  measurementCaveats?: string[];
  isSynthetic: true;
  updatedAt: string;
}

export interface TrendDataPoint {
  period: string;
  totalComplaints: number;
  recurringComplaints: number;
  resolvedComplaints: number;
}

export interface DepartmentStat {
  departmentId: string;
  departmentName: string;
  totalComplaints: number;
  recurringComplaints: number;
  recurrenceRate: number;
  activeClusters: number;
}

export interface DashboardSummaryData {
  dataSource: DataSourceMode;
  dateRangeLabel: string;
  totalGrievances: number;
  recurringGrievances: number;
  recurrenceSharePercent: number;
  clusterComplaintTotal?: number;
  highRiskClusters: number;
  pendingInterventions: number;
  overdueInterventions?: number;
  verifiedEffectiveCount?: number;
  approvedRootCausesCount?: number;
  pendingRootCausesCount?: number;
  departmentStats: DepartmentStat[];
  trends: TrendDataPoint[];
  topDistricts: DistrictMetric[];
  recentClusters: ClusterRecord[];
}
