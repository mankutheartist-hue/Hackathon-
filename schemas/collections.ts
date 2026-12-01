import { z } from "zod";
import { FirestoreIdSchema, IsoTimestampSchema } from "./common";

export const UserRoleSchema = z.enum(["admin", "analyst", "officer", "viewer"]);
export const UserStatusSchema = z.enum(["active", "suspended", "pending"]);

export const UserDocSchema = z.object({
  uid: FirestoreIdSchema,
  email: z.string().trim().email().max(254),
  displayName: z.string().trim().min(1).max(120),
  role: UserRoleSchema,
  status: UserStatusSchema,
  department: z.string().trim().min(1).max(120).optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});

export const GrievanceLanguageSchema = z.enum(["hi", "en", "hinglish", "unknown"]);
export const GrievanceStatusSchema = z.enum([
  "open",
  "in_progress",
  "resolved",
  "reopened",
]);

export const GrievanceDocSchema = z.object({
  grievanceId: FirestoreIdSchema,
  originalDescription: z.string().trim().min(5).max(4000),
  normalizedDescription: z.string().trim().min(1).max(4000),
  language: GrievanceLanguageSchema,
  department: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(160),
  district: z.string().trim().min(2).max(80),
  ward: z.string().trim().min(1).max(120),
  submissionDate: IsoTimestampSchema,
  status: GrievanceStatusSchema,
  resolutionRemarks: z.string().trim().max(2000).nullable(),
  citizenFeedback: z.string().trim().max(1000).nullable(),
  reopened: z.number().int().min(0).max(100),
  clusterId: FirestoreIdSchema.nullable(),
  isSynthetic: z.boolean(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});

export const ClusterRiskLevelSchema = z.enum([
  "critical",
  "high",
  "medium",
  "low",
]);
export const ClusterStatusSchema = z.enum([
  "active",
  "under_investigation",
  "mitigating",
  "resolved",
]);

export const ClusterDocSchema = z.object({
  clusterId: FirestoreIdSchema,
  title: z.string().trim().min(3).max(240),
  department: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(160),
  district: z.string().trim().min(2).max(80),
  grievanceIds: z
    .array(FirestoreIdSchema)
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Duplicate grievanceIds are not permitted",
    }),
  complaintCount: z.number().int().min(1).max(100000),
  recurrenceRate: z.number().min(0).max(1),
  growthRate: z.number().min(-100).max(10000),
  riskScore: z.number().min(0).max(100),
  riskLevel: ClusterRiskLevelSchema,
  status: ClusterStatusSchema,
  isSynthetic: z.boolean(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});

export const RootCauseValidationStatusSchema = z.enum([
  "pending_review",
  "approved",
  "needs_investigation",
  "rejected",
]);

export const RootCauseReportDocSchema = z.object({
  reportId: FirestoreIdSchema,
  clusterId: FirestoreIdSchema,
  probableCauses: z.array(z.string().trim().min(3).max(500)).min(1).max(10),
  fiveWhys: z.array(z.string().trim().min(3).max(500)).min(1).max(5),
  supportingEvidence: z.array(z.string().trim().min(3).max(500)).max(20),
  contradictoryEvidence: z.array(z.string().trim().min(3).max(500)).max(20),
  missingInformation: z.array(z.string().trim().min(3).max(500)).max(20),
  confidence: z.number().min(0).max(1),
  validationStatus: RootCauseValidationStatusSchema,
  createdBy: FirestoreIdSchema,
  validatedBy: FirestoreIdSchema.nullable(),
  validatedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});

export const InterventionStatusSchema = z.enum([
  "proposed",
  "approved",
  "in_progress",
  "completed",
  "verified_effective",
]);

// Under Starter Tier (no trusted server-side measurement engine), post-intervention verification
// metrics remain caller_reported rather than claiming cryptographic query verification.
export const InterventionMeasurementSourceSchema = z.enum([
  "unmeasured",
  "caller_reported",
]);

export const InterventionDocSchema = z.object({
  interventionId: FirestoreIdSchema,
  clusterId: FirestoreIdSchema,
  rootCauseReportId: FirestoreIdSchema,
  recommendedAction: z.string().trim().min(5).max(1000),
  department: z.string().trim().min(2).max(120),
  assignedOfficer: FirestoreIdSchema,
  deadline: IsoTimestampSchema,
  expectedOutcome: z.string().trim().min(5).max(1000),
  status: InterventionStatusSchema,
  baselineRecurrence: z.number().int().min(0).max(100000),
  completedBy: FirestoreIdSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  postInterventionRecurrence: z.number().int().min(0).max(100000).nullable(),
  measurementSource: InterventionMeasurementSourceSchema,
  verificationWindowDays: z.number().int().min(7).max(365).nullable(),
  verificationEvidenceIds: z
    .array(FirestoreIdSchema)
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Duplicate verificationEvidenceIds are not permitted",
    }),
  effectivenessSummary: z.string().trim().min(10).max(1000).nullable(),
  effectivenessVerifiedBy: FirestoreIdSchema.nullable(),
  effectivenessVerifiedAt: IsoTimestampSchema.nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});

// Honest status model under Starter Tier (routes forward caller ID token without Admin SDK):
// commit_reported indicates caller/API-reported batch completion, never cryptographic proof of all rows.
export const ImportJobStatusSchema = z.enum([
  "previewed",
  "commit_reported",
  "partial_failure_reported",
  "failed",
]);

export const ImportVerificationModeSchema = z.enum(["caller_reported"]);

export const ImportJobDocSchema = z.object({
  importId: FirestoreIdSchema,
  fileName: z.string().trim().min(1).max(255),
  totalRecords: z.number().int().min(0).max(50000),
  validRecords: z.number().int().min(0).max(50000),
  rejectedRecords: z.number().int().min(0).max(50000),
  status: ImportJobStatusSchema,
  verificationMode: ImportVerificationModeSchema,
  sampleGrievanceId: FirestoreIdSchema.nullable(),
  errors: z.array(z.string().trim().min(1).max(500)).max(100),
  createdBy: FirestoreIdSchema,
  createdAt: IsoTimestampSchema,
});

export const AuditResourceTypeSchema = z.enum([
  "user",
  "grievance",
  "cluster",
  "rootCauseReport",
  "intervention",
  "importJob",
]);

export const AuditActionSchema = z.enum([
  "auth.session_verified",
  "user.create",
  "user.profile_update",
  "user.role_update",
  "user.status_update",
  "grievance.create",
  "grievance.update",
  "grievance.officer_update",
  "grievance.delete",
  "cluster.create",
  "cluster.update",
  "cluster.delete",
  "rootCauseReport.create",
  "rootCauseReport.update",
  "rootCauseReport.validate",
  "rootCauseReport.delete",
  "intervention.create",
  "intervention.update",
  "intervention.officer_progress",
  "intervention.verify",
  "intervention.delete",
  "importJob.preview",
  "importJob.commit_report",
  "importJob.delete",
]);

export const AuditTrustLevelSchema = z.enum([
  "caller_reported",
  "system_verified",
]);

export const AuditMetadataSchema = z
  .object({
    source: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
    previousStatus: z.string().trim().max(64).optional(),
    nextStatus: z.string().trim().max(64).optional(),
    previousRole: UserRoleSchema.optional(),
    nextRole: UserRoleSchema.optional(),
    count: z.number().int().min(0).max(50000).optional(),
    importId: FirestoreIdSchema.optional(),
    clusterId: FirestoreIdSchema.optional(),
    district: z.string().trim().max(80).optional(),
    department: z.string().trim().max(120).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const AuditLogDocSchema = z.object({
  logId: FirestoreIdSchema,
  actorUid: FirestoreIdSchema,
  action: AuditActionSchema,
  resourceType: AuditResourceTypeSchema,
  resourceId: FirestoreIdSchema,
  trustLevel: AuditTrustLevelSchema,
  timestamp: IsoTimestampSchema,
  metadata: AuditMetadataSchema,
});

// Status transition allowlists for data integrity
export const GRIEVANCE_STATUS_TRANSITIONS: Record<
  z.infer<typeof GrievanceStatusSchema>,
  readonly z.infer<typeof GrievanceStatusSchema>[]
> = {
  open: ["open", "in_progress", "resolved"],
  in_progress: ["in_progress", "resolved", "open"],
  resolved: ["resolved", "reopened"],
  reopened: ["reopened", "in_progress", "resolved"],
};

export const ROOT_CAUSE_STATUS_TRANSITIONS: Record<
  z.infer<typeof RootCauseValidationStatusSchema>,
  readonly z.infer<typeof RootCauseValidationStatusSchema>[]
> = {
  pending_review: ["pending_review", "approved", "needs_investigation", "rejected"],
  needs_investigation: ["needs_investigation", "pending_review", "approved", "rejected"],
  rejected: ["rejected", "pending_review"],
  approved: ["approved"],
};

export const IMPORT_JOB_STATUS_TRANSITIONS: Record<
  z.infer<typeof ImportJobStatusSchema>,
  readonly z.infer<typeof ImportJobStatusSchema>[]
> = {
  previewed: ["previewed", "commit_reported", "partial_failure_reported", "failed"],
  partial_failure_reported: ["partial_failure_reported"],
  failed: ["failed"],
  commit_reported: ["commit_reported"],
};

export const INTERVENTION_STATUS_TRANSITIONS: Record<
  z.infer<typeof InterventionStatusSchema>,
  readonly z.infer<typeof InterventionStatusSchema>[]
> = {
  proposed: ["proposed", "approved"],
  approved: ["approved", "in_progress"],
  in_progress: ["in_progress", "completed"],
  completed: ["completed", "verified_effective"],
  verified_effective: ["verified_effective"],
};

export type UserRole = z.infer<typeof UserRoleSchema>;
export type UserStatus = z.infer<typeof UserStatusSchema>;
export type UserDoc = z.infer<typeof UserDocSchema>;

export type GrievanceLanguage = z.infer<typeof GrievanceLanguageSchema>;
export type GrievanceStatus = z.infer<typeof GrievanceStatusSchema>;
export type GrievanceDoc = z.infer<typeof GrievanceDocSchema>;

export type ClusterRiskLevel = z.infer<typeof ClusterRiskLevelSchema>;
export type ClusterStatus = z.infer<typeof ClusterStatusSchema>;
export type ClusterDoc = z.infer<typeof ClusterDocSchema>;

export type RootCauseValidationStatus = z.infer<
  typeof RootCauseValidationStatusSchema
>;
export type RootCauseReportDoc = z.infer<typeof RootCauseReportDocSchema>;

export type InterventionStatus = z.infer<typeof InterventionStatusSchema>;
export type InterventionMeasurementSource = z.infer<
  typeof InterventionMeasurementSourceSchema
>;
export type InterventionDoc = z.infer<typeof InterventionDocSchema>;

export type ImportJobStatus = z.infer<typeof ImportJobStatusSchema>;
export type ImportVerificationMode = z.infer<
  typeof ImportVerificationModeSchema
>;
export type ImportJobDoc = z.infer<typeof ImportJobDocSchema>;

export type AuditResourceType = z.infer<typeof AuditResourceTypeSchema>;
export type AuditAction = z.infer<typeof AuditActionSchema>;
export type AuditTrustLevel = z.infer<typeof AuditTrustLevelSchema>;
export type AuditMetadata = z.infer<typeof AuditMetadataSchema>;
export type AuditLogDoc = z.infer<typeof AuditLogDocSchema>;
