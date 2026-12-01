import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AuditLogDocSchema,
  ClusterDocSchema,
  GrievanceDocSchema,
  GRIEVANCE_STATUS_TRANSITIONS,
  IMPORT_JOB_STATUS_TRANSITIONS,
  INTERVENTION_STATUS_TRANSITIONS,
  ROOT_CAUSE_STATUS_TRANSITIONS,
  UserDocSchema,
} from "@/schemas";

const DRAFT_RULES_PATH = path.resolve(process.cwd(), "DRAFT_firestore.rules");
const BLUEPRINT_PATH = path.resolve(process.cwd(), "firebase-blueprint.json");

describe("Proposed Firestore Security Rules Structural & Policy Spec", () => {
  const rulesText = fs.readFileSync(DRAFT_RULES_PATH, "utf8");
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, "utf8")) as {
    firestore: Record<string, unknown>;
  };

  it("enforces rules_version = '2', global default-deny first, and forbids open reads/writes", () => {
    expect(rulesText).toContain("rules_version = '2';");
    const defaultDenyIdx = rulesText.indexOf("match /{document=**}");
    const usersMatchIdx = rulesText.indexOf("match /users/{uid}");
    expect(defaultDenyIdx).toBeGreaterThan(-1);
    expect(usersMatchIdx).toBeGreaterThan(defaultDenyIdx);
    expect(rulesText).toMatch(/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
    expect(rulesText).not.toMatch(/allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\b/);
  });

  it("covers every collection declared in firebase-blueprint.json", () => {
    const blueprintPaths = Object.keys(blueprint.firestore);
    for (const collectionPath of blueprintPaths) {
      expect(rulesText).toContain(`match ${collectionPath}`);
    }
  });

  it("enforces verified email, DB-backed RBAC (no custom claims), active status, and immutable auditLogs", () => {
    expect(rulesText).toContain("request.auth.token.email_verified == true");
    expect(rulesText).not.toContain("request.auth.token.role");
    expect(rulesText).not.toContain("request.auth.token.admin");
    expect(rulesText).toContain("get(/databases/$(database)/documents/users/$(request.auth.uid)).data");
    expect(rulesText).toContain("userDoc().status == 'active'");
    expect(rulesText).toMatch(/match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
  });

  it("hardens auditLogs actions, metadata keys, trustLevel lock, and role-to-action authorization", () => {
    expect(rulesText).toContain("isValidAuditMetadata(data.metadata)");
    expect(rulesText).toContain("isAuthorizedAuditAction(incoming().action, incoming().resourceType)");
    expect(rulesText).toContain("incoming().trustLevel == 'caller_reported'");
    expect(rulesText).toContain("incoming().actorUid == request.auth.uid");
    expect(rulesText).toContain("incoming().timestamp == request.time");
  });

  it("enforces isValidActiveOfficer on BOTH intervention creation and reassignment", () => {
    expect(rulesText).toContain("function isValidActiveOfficer(officerUid)");
    expect(rulesText).toContain("get(/databases/$(database)/documents/users/$(officerUid)).data.role == 'officer'");
    expect(rulesText).toContain("get(/databases/$(database)/documents/users/$(officerUid)).data.status == 'active'");
    expect(rulesText).toContain("isValidActiveOfficer(incoming().assignedOfficer)");
    expect(rulesText).toContain("(incoming().assignedOfficer == existing().assignedOfficer || isValidActiveOfficer(incoming().assignedOfficer))");
  });

  it("separates officer completion from evidence-backed intervention effectiveness verification", () => {
    expect(rulesText).toContain("incoming().measurementSource == 'deterministic_grievance_query'");
    expect(rulesText).toContain("incoming().verificationWindowDays >= 7");
    expect(rulesText).toContain("incoming().verificationEvidenceIds.size() >= 1");
    expect(rulesText).toContain("incoming().effectivenessVerifiedBy == request.auth.uid");
    expect(rulesText).toContain("incoming().effectivenessVerifiedAt == request.time");
    expect(rulesText).toContain("(existing().assignedOfficer != request.auth.uid || isAdmin())");
    // Officer branch can only touch status / completedBy / completedAt / updatedAt
    expect(rulesText).toContain("affectedKeys().hasOnly(['status', 'completedBy', 'completedAt', 'updatedAt'])");
  });

  it("enforces honest caller_reported import job statuses and sampleGrievanceId verification", () => {
    expect(rulesText).toContain("data.status in ['previewed', 'commit_reported', 'partial_failure_reported', 'failed']");
    expect(rulesText).toContain("data.verificationMode == 'caller_reported'");
    expect(rulesText).toContain("incoming().sampleGrievanceId == null");
    expect(rulesText).toContain("exists(/databases/$(database)/documents/grievances/$(incoming().sampleGrievanceId))");
  });

  it("enforces query-level isolation for users, officers on interventions, and rootCauseReports", () => {
    expect(rulesText).toContain("allow get: if isSignedIn() && isValidId(uid) && (request.auth.uid == uid || isAdmin());");
    expect(rulesText).toContain("allow list: if isSignedIn() && (existing().uid == request.auth.uid || isAdmin());");
    expect(rulesText).toContain("(isOfficer() && existing().assignedOfficer == request.auth.uid)");
    expect(rulesText).toContain("(existing().validationStatus != 'approved' || isAdmin())");
    expect(rulesText).toContain("(incoming().validationStatus != 'approved' || existing().createdBy != request.auth.uid || isAdmin())");
  });

  it("rejects Dirty Dozen payloads at schema & state-machine boundary", () => {
    expect(() =>
      UserDocSchema.strict().parse({
        uid: "u_1",
        email: "attacker@mp.gov.in",
        displayName: "Attacker",
        role: "viewer",
        status: "pending",
        isSuperAdmin: true,
        createdAt: "2026-11-30T10:00:00Z",
        updatedAt: "2026-11-30T10:00:00Z",
      })
    ).toThrow();

    expect(() =>
      ClusterDocSchema.parse({
        clusterId: "a".repeat(200),
        title: "Poison ID",
        department: "PHE",
        category: "Water",
        district: "Bhopal",
        grievanceIds: ["g_1"],
        complaintCount: 1,
        recurrenceRate: 0.1,
        growthRate: 0,
        riskScore: 10,
        riskLevel: "low",
        status: "active",
        isSynthetic: true,
        createdAt: "2026-11-30T10:00:00Z",
        updatedAt: "2026-11-30T10:00:00Z",
      })
    ).toThrow();

    expect(() =>
      GrievanceDocSchema.strict().parse({
        grievanceId: "grv_1",
        originalDescription: "Valid complaint description text.",
        normalizedDescription: "Valid complaint description.",
        language: "en",
        department: "PHE",
        category: "Water",
        district: "Bhopal",
        ward: "Ward 1",
        submissionDate: "2026-11-30T10:00:00Z",
        status: "open",
        resolutionRemarks: null,
        citizenFeedback: null,
        reopened: 0,
        clusterId: null,
        isSynthetic: true,
        ghostField: "hack",
        createdAt: "2026-11-30T10:00:00Z",
        updatedAt: "2026-11-30T10:00:00Z",
      })
    ).toThrow();

    expect(() =>
      AuditLogDocSchema.parse({
        logId: "log_1",
        actorUid: "usr_1",
        action: "user.sudo_escalate",
        resourceType: "user",
        resourceId: "id_1",
        trustLevel: "caller_reported",
        timestamp: "2026-11-30T10:00:00Z",
        metadata: {},
      })
    ).toThrow();

    expect(GRIEVANCE_STATUS_TRANSITIONS.resolved).not.toContain("open");
    expect(ROOT_CAUSE_STATUS_TRANSITIONS.rejected).toEqual(["rejected", "pending_review"]);
    expect(IMPORT_JOB_STATUS_TRANSITIONS.commit_reported).toEqual(["commit_reported"]);
    expect(INTERVENTION_STATUS_TRANSITIONS.proposed).not.toContain("verified_effective");
    expect(INTERVENTION_STATUS_TRANSITIONS.verified_effective).toEqual(["verified_effective"]);
  });
});
