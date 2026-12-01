import { describe, expect, it, vi } from "vitest";
import { FirestoreRestClient } from "@/lib/firestore";
import { AppError } from "@/lib/validation";
import {
  AuditLogsRepository,
  ClustersRepository,
  GrievancesRepository,
  ImportsRepository,
  InterventionsRepository,
  RootCausesRepository,
  UsersRepository,
} from "@/repositories";
import {
  AuditLogDocSchema,
  ClusterDocSchema,
  GrievanceDocSchema,
  IMPORT_JOB_STATUS_TRANSITIONS,
  ImportJobDocSchema,
  InterventionDocSchema,
  ROOT_CAUSE_STATUS_TRANSITIONS,
  RootCauseReportDocSchema,
  UserDocSchema,
} from "@/schemas";

const VALID_TS = "2026-11-30T10:00:00.000Z";
const TEST_TOKEN = "header.payload.signature";

function makeRestDoc(name: string, fields: Record<string, unknown>) {
  return {
    name: `projects/composite-bonito-k53bd/databases/ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349/documents/${name}`,
    fields,
    createTime: VALID_TS,
    updateTime: VALID_TS,
  };
}

function makeInterventionFields(overrides: Record<string, unknown> = {}) {
  return {
    interventionId: { stringValue: "int_1" },
    clusterId: { stringValue: "cls_1" },
    rootCauseReportId: { stringValue: "rcr_1" },
    recommendedAction: { stringValue: "Inspect and replace transformer." },
    department: { stringValue: "Energy" },
    assignedOfficer: { stringValue: "usr_officer_1" },
    deadline: { timestampValue: VALID_TS },
    expectedOutcome: { stringValue: "Stabilize feeder voltage." },
    status: { stringValue: "proposed" },
    baselineRecurrence: { integerValue: "10" },
    completedBy: { nullValue: null },
    completedAt: { nullValue: null },
    postInterventionRecurrence: { nullValue: null },
    measurementSource: { stringValue: "unmeasured" },
    verificationWindowDays: { nullValue: null },
    verificationEvidenceIds: { arrayValue: { values: [] } },
    effectivenessSummary: { nullValue: null },
    effectivenessVerifiedBy: { nullValue: null },
    effectivenessVerifiedAt: { nullValue: null },
    createdAt: { timestampValue: VALID_TS },
    updatedAt: { timestampValue: VALID_TS },
    ...overrides,
  };
}

describe("Phase 4 Collection Schemas & Full Array Element Validation", () => {
  it("validates all 7 collection document schemas with valid data", () => {
    expect(
      UserDocSchema.parse({
        uid: "usr_admin_01",
        email: "admin@mp.gov.in",
        displayName: "State Nodal Officer",
        role: "admin",
        status: "active",
        department: "PHE",
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      }).role
    ).toBe("admin");

    expect(
      GrievanceDocSchema.parse({
        grievanceId: "grv_mp_001",
        originalDescription: "पिछले 7 दिनों से वार्ड 12 में गंदा पानी आ रहा है।",
        normalizedDescription: "Contaminated drinking water supply in Ward 12 for 7 days.",
        language: "hi",
        department: "Public Health Engineering",
        category: "Water Contamination",
        district: "Bhopal",
        ward: "Ward 12",
        submissionDate: VALID_TS,
        status: "open",
        resolutionRemarks: null,
        citizenFeedback: null,
        reopened: 0,
        clusterId: null,
        isSynthetic: true,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      }).language
    ).toBe("hi");

    expect(
      ClusterDocSchema.parse({
        clusterId: "cls_bhopal_01",
        title: "Ward 12 Water Contamination Surge",
        department: "Public Health Engineering",
        category: "Water Contamination",
        district: "Bhopal",
        grievanceIds: ["grv_mp_001", "grv_mp_002"],
        complaintCount: 14,
        recurrenceRate: 0.42,
        growthRate: 1.35,
        riskScore: 86,
        riskLevel: "critical",
        status: "active",
        isSynthetic: true,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      }).riskLevel
    ).toBe("critical");

    expect(
      RootCauseReportDocSchema.parse({
        reportId: "rcr_001",
        clusterId: "cls_bhopal_01",
        probableCauses: ["Aged corroded distribution pipeline adjacent to open drain"],
        fiveWhys: ["Contaminated tap water", "Pipeline leakage", "Corrosion", "No cathodic schedule", "Missing ward inspection"],
        supportingEvidence: ["14 complaints clustered along Zone-3 main"],
        contradictoryEvidence: [],
        missingInformation: ["Chlorine residual test log"],
        confidence: 0.81,
        validationStatus: "pending_review",
        createdBy: "usr_analyst_01",
        validatedBy: null,
        validatedAt: null,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      }).validationStatus
    ).toBe("pending_review");

    expect(
      InterventionDocSchema.parse({
        interventionId: "int_001",
        clusterId: "cls_bhopal_01",
        rootCauseReportId: "rcr_001",
        recommendedAction: "Replace 450m corroded pipeline segment and run daily chlorination audit.",
        department: "Public Health Engineering",
        assignedOfficer: "usr_officer_01",
        deadline: VALID_TS,
        expectedOutcome: "Reduce recurring contamination grievances in Ward 12 by >= 70%.",
        status: "proposed",
        baselineRecurrence: 14,
        completedBy: null,
        completedAt: null,
        postInterventionRecurrence: null,
        measurementSource: "unmeasured",
        verificationWindowDays: null,
        verificationEvidenceIds: [],
        effectivenessSummary: null,
        effectivenessVerifiedBy: null,
        effectivenessVerifiedAt: null,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      }).status
    ).toBe("proposed");

    expect(
      ImportJobDocSchema.parse({
        importId: "imp_001",
        fileName: "bhopal_sample.csv",
        totalRecords: 25,
        validRecords: 24,
        rejectedRecords: 1,
        status: "previewed",
        verificationMode: "caller_reported",
        sampleGrievanceId: null,
        errors: ["Row 9: missing ward"],
        createdBy: "usr_analyst_01",
        createdAt: VALID_TS,
      }).verificationMode
    ).toBe("caller_reported");

    expect(
      AuditLogDocSchema.parse({
        logId: "log_001",
        actorUid: "usr_admin_01",
        action: "intervention.create",
        resourceType: "intervention",
        resourceId: "int_001",
        trustLevel: "caller_reported",
        timestamp: VALID_TS,
        metadata: { clusterId: "cls_bhopal_01", count: 1 },
      }).trustLevel
    ).toBe("caller_reported");
  });

  it("validates EVERY element in arrays (not just index zero) and rejects duplicates", () => {
    // Index 1 invalid ID in grievanceIds must fail
    expect(() =>
      ClusterDocSchema.parse({
        clusterId: "cls_1",
        title: "Array Check",
        department: "PHE",
        category: "Water",
        district: "Bhopal",
        grievanceIds: ["grv_valid_0", "bad/element_1"],
        complaintCount: 2,
        recurrenceRate: 0.5,
        growthRate: 1.0,
        riskScore: 50,
        riskLevel: "medium",
        status: "active",
        isSynthetic: true,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      })
    ).toThrow();

    // Duplicate grievanceIds must fail
    expect(() =>
      ClusterDocSchema.parse({
        clusterId: "cls_1",
        title: "Duplicate Check",
        department: "PHE",
        category: "Water",
        district: "Bhopal",
        grievanceIds: ["grv_1", "grv_1"],
        complaintCount: 2,
        recurrenceRate: 0.5,
        growthRate: 1.0,
        riskScore: 50,
        riskLevel: "medium",
        status: "active",
        isSynthetic: true,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      })
    ).toThrow();

    // Index 2 invalid string in fiveWhys must fail
    expect(() =>
      RootCauseReportDocSchema.parse({
        reportId: "rcr_1",
        clusterId: "cls_1",
        probableCauses: ["Valid cause", "x"],
        fiveWhys: ["Valid 1", "Valid 2", "x".repeat(501)],
        supportingEvidence: [],
        contradictoryEvidence: [],
        missingInformation: [],
        confidence: 0.5,
        validationStatus: "pending_review",
        createdBy: "usr_1",
        validatedBy: null,
        validatedAt: null,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      })
    ).toThrow();

    // Index 1 invalid ID in verificationEvidenceIds must fail
    expect(() =>
      InterventionDocSchema.parse({
        interventionId: "int_1",
        clusterId: "cls_1",
        rootCauseReportId: "rcr_1",
        recommendedAction: "Replace corroded distribution pipe.",
        department: "PHE",
        assignedOfficer: "usr_officer_1",
        deadline: VALID_TS,
        expectedOutcome: "Reduce contamination grievances.",
        status: "completed",
        baselineRecurrence: 10,
        completedBy: "usr_officer_1",
        completedAt: VALID_TS,
        postInterventionRecurrence: 2,
        measurementSource: "caller_reported",
        verificationWindowDays: 14,
        verificationEvidenceIds: ["grv_1", "bad id!"],
        effectivenessSummary: "Measured 80% reduction over 14 days.",
        effectivenessVerifiedBy: null,
        effectivenessVerifiedAt: null,
        createdAt: VALID_TS,
        updatedAt: VALID_TS,
      })
    ).toThrow();

    // Index 1 oversized string or empty string in importJob errors[] must fail
    expect(() =>
      ImportJobDocSchema.parse({
        importId: "imp_1",
        fileName: "data.csv",
        totalRecords: 2,
        validRecords: 1,
        rejectedRecords: 1,
        status: "previewed",
        verificationMode: "caller_reported",
        sampleGrievanceId: null,
        errors: ["ok", "z".repeat(501)],
        createdBy: "usr_1",
        createdAt: VALID_TS,
      })
    ).toThrow();

    expect(() =>
      ImportJobDocSchema.parse({
        importId: "imp_2",
        fileName: "data.csv",
        totalRecords: 2,
        validRecords: 1,
        rejectedRecords: 1,
        status: "previewed",
        verificationMode: "caller_reported",
        sampleGrievanceId: null,
        errors: ["ok", "   "],
        createdBy: "usr_1",
        createdAt: VALID_TS,
      })
    ).toThrow();
  });

  it("rejects unknown audit actions/metadata keys and invalid status literals", () => {
    expect(() =>
      AuditLogDocSchema.parse({
        logId: "log_bad",
        actorUid: "usr_1",
        action: "arbitrary.forged_event",
        resourceType: "user",
        resourceId: "usr_1",
        trustLevel: "caller_reported",
        timestamp: VALID_TS,
        metadata: {},
      })
    ).toThrow();

    expect(() =>
      AuditLogDocSchema.parse({
        logId: "log_bad_meta",
        actorUid: "usr_1",
        action: "user.role_update",
        resourceType: "user",
        resourceId: "usr_1",
        trustLevel: "caller_reported",
        timestamp: VALID_TS,
        metadata: { injectedKey: "x" },
      })
    ).toThrow();

    expect(() =>
      ImportJobDocSchema.parse({
        importId: "imp_legacy",
        fileName: "a.csv",
        totalRecords: 1,
        validRecords: 1,
        rejectedRecords: 0,
        status: "committed",
        verificationMode: "caller_reported",
        sampleGrievanceId: "grv_1",
        errors: [],
        createdBy: "usr_1",
        createdAt: VALID_TS,
      })
    ).toThrow();
  });
});

describe("Phase 4 Repositories", () => {
  it("ClustersRepository validates every array element on update before sending Firestore PATCH", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    const repo = new ClustersRepository(
      new FirestoreRestClient({ fetchFn: fetchMock as unknown as typeof fetch })
    );

    await expect(
      repo.updateCluster(
        "cls_1",
        { grievanceIds: ["grv_valid_0", "bad/element_1"] },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("GrievancesRepository rejects duplicate grievanceId and enforces status transitions", async () => {
    const calls: Array<{ url: string; method?: string; body?: string }> = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      calls.push({ url: target, method: init?.method, body: init?.body ? String(init.body) : undefined });

      if (target.endsWith("/grievances/grv_dup")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("grievances/grv_dup", {
              grievanceId: { stringValue: "grv_dup" },
              originalDescription: { stringValue: "Paani nahi aa raha hai 4 din se." },
              normalizedDescription: { stringValue: "No water supply for 4 days." },
              language: { stringValue: "hinglish" },
              department: { stringValue: "PHE" },
              category: { stringValue: "Water Shortage" },
              district: { stringValue: "Indore" },
              ward: { stringValue: "Ward 4" },
              submissionDate: { timestampValue: VALID_TS },
              status: { stringValue: "open" },
              resolutionRemarks: { nullValue: null },
              citizenFeedback: { nullValue: null },
              reopened: { integerValue: "0" },
              clusterId: { nullValue: null },
              isSynthetic: { booleanValue: true },
              createdAt: { timestampValue: VALID_TS },
              updatedAt: { timestampValue: VALID_TS },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/grievances/grv_new")) {
        return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
      }
      if (target.endsWith(":commit")) {
        return new Response(
          JSON.stringify({ commitTime: VALID_TS, writeResults: [{ updateTime: VALID_TS }] }),
          { status: 200 }
        );
      }
      if (target.endsWith("/grievances/grv_resolved")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("grievances/grv_resolved", {
              grievanceId: { stringValue: "grv_resolved" },
              originalDescription: { stringValue: "Streetlight kharab hai." },
              normalizedDescription: { stringValue: "Streetlight not working." },
              language: { stringValue: "hinglish" },
              department: { stringValue: "Urban Administration" },
              category: { stringValue: "Streetlight" },
              district: { stringValue: "Jabalpur" },
              ward: { stringValue: "Ward 8" },
              submissionDate: { timestampValue: VALID_TS },
              status: { stringValue: "resolved" },
              resolutionRemarks: { stringValue: "Bulb replaced" },
              citizenFeedback: { nullValue: null },
              reopened: { integerValue: "0" },
              clusterId: { nullValue: null },
              isSynthetic: { booleanValue: true },
              createdAt: { timestampValue: VALID_TS },
              updatedAt: { timestampValue: VALID_TS },
            })
          ),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });

    const repo = new GrievancesRepository(
      new FirestoreRestClient({ fetchFn: fetchMock as unknown as typeof fetch })
    );

    await expect(
      repo.createGrievance(
        {
          grievanceId: "grv_dup",
          originalDescription: "Paani nahi aa raha hai 4 din se.",
          normalizedDescription: "No water supply for 4 days.",
          language: "hinglish",
          department: "PHE",
          category: "Water Shortage",
          district: "Indore",
          ward: "Ward 4",
          submissionDate: VALID_TS,
          status: "open",
          resolutionRemarks: null,
          citizenFeedback: null,
          reopened: 0,
          clusterId: null,
          isSynthetic: true,
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 409, code: "DUPLICATE_GRIEVANCE_ID" });

    const created = await repo.createGrievance(
      {
        grievanceId: "grv_new",
        originalDescription: "सड़क पर स्ट्रीट लाइट बंद है।",
        normalizedDescription: "Streetlight out on main road.",
        language: "hi",
        department: "Urban Administration",
        category: "Streetlight",
        district: "Jabalpur",
        ward: "Ward 8",
        submissionDate: VALID_TS,
        status: "open",
        resolutionRemarks: null,
        citizenFeedback: null,
        reopened: 0,
        clusterId: null,
        isSynthetic: true,
      },
      TEST_TOKEN
    );

    expect(created.data.createdAt).toBe(VALID_TS);
    const commitCall = calls.find((c) => c.url.endsWith(":commit"));
    expect(commitCall?.body).toContain("REQUEST_TIME");

    await expect(
      repo.updateGrievance("grv_resolved", { status: "open" }, TEST_TOKEN)
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_STATUS_TRANSITION" });
  });

  it("InterventionsRepository enforces referential integrity, active officer checks, strict recurrence decrease, and valid evidence IDs", async () => {
    const queryBodies: string[] = [];
    const commitBodies: string[] = [];
    let verifiedCommitted = false;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/clusters/cls_1")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("clusters/cls_1", {
              clusterId: { stringValue: "cls_1" },
              department: { stringValue: "Energy" },
              status: { stringValue: "active" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/clusters/cls_resolved")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("clusters/cls_resolved", {
              clusterId: { stringValue: "cls_resolved" },
              department: { stringValue: "Energy" },
              status: { stringValue: "resolved" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/rootCauseReports/rcr_1")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("rootCauseReports/rcr_1", {
              reportId: { stringValue: "rcr_1" },
              clusterId: { stringValue: "cls_1" },
              validationStatus: { stringValue: "approved" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/rootCauseReports/rcr_other_cluster")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("rootCauseReports/rcr_other_cluster", {
              reportId: { stringValue: "rcr_other_cluster" },
              clusterId: { stringValue: "cls_other" },
              validationStatus: { stringValue: "approved" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/rootCauseReports/rcr_pending")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("rootCauseReports/rcr_pending", {
              reportId: { stringValue: "rcr_pending" },
              clusterId: { stringValue: "cls_1" },
              validationStatus: { stringValue: "pending_review" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/users/usr_analyst_not_officer")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("users/usr_analyst_not_officer", {
              uid: { stringValue: "usr_analyst_not_officer" },
              role: { stringValue: "analyst" },
              status: { stringValue: "active" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/users/usr_suspended_officer")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("users/usr_suspended_officer", {
              uid: { stringValue: "usr_suspended_officer" },
              role: { stringValue: "officer" },
              status: { stringValue: "suspended" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/users/usr_officer_1")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("users/usr_officer_1", {
              uid: { stringValue: "usr_officer_1" },
              role: { stringValue: "officer" },
              status: { stringValue: "active" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/users/usr_officer_pii_denied")) {
        return new Response(
          JSON.stringify({
            error: { code: 403, status: "PERMISSION_DENIED", message: "Denied" },
          }),
          { status: 403 }
        );
      }
      if (target.endsWith("/grievances/grv_before")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("grievances/grv_before", {
              grievanceId: { stringValue: "grv_before" },
              clusterId: { stringValue: "cls_1" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/grievances/grv_other_cluster")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("grievances/grv_other_cluster", {
              grievanceId: { stringValue: "grv_other_cluster" },
              clusterId: { stringValue: "cls_other" },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/interventions/int_1")) {
        return new Response(
          JSON.stringify(makeRestDoc("interventions/int_1", makeInterventionFields())),
          { status: 200 }
        );
      }
      if (target.endsWith("/interventions/int_completed")) {
        return new Response(
          JSON.stringify(
            makeRestDoc(
              "interventions/int_completed",
              verifiedCommitted
                ? makeInterventionFields({
                    interventionId: { stringValue: "int_completed" },
                    status: { stringValue: "verified_effective" },
                    completedBy: { stringValue: "usr_officer_1" },
                    completedAt: { timestampValue: VALID_TS },
                    postInterventionRecurrence: { integerValue: "2" },
                    measurementSource: { stringValue: "caller_reported" },
                    verificationWindowDays: { integerValue: "14" },
                    verificationEvidenceIds: { arrayValue: { values: [{ stringValue: "grv_before" }] } },
                    effectivenessSummary: { stringValue: "Recurrence dropped from 10 to 2 over 14 days." },
                    effectivenessVerifiedBy: { stringValue: "usr_analyst_1" },
                    effectivenessVerifiedAt: { timestampValue: VALID_TS },
                  })
                : makeInterventionFields({
                    interventionId: { stringValue: "int_completed" },
                    status: { stringValue: "completed" },
                    completedBy: { stringValue: "usr_officer_1" },
                    completedAt: { timestampValue: VALID_TS },
                  })
            )
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/interventions/int_zero_baseline")) {
        return new Response(
          JSON.stringify(
            makeRestDoc(
              "interventions/int_zero_baseline",
              makeInterventionFields({
                interventionId: { stringValue: "int_zero_baseline" },
                status: { stringValue: "completed" },
                baselineRecurrence: { integerValue: "0" },
                completedBy: { stringValue: "usr_officer_1" },
                completedAt: { timestampValue: VALID_TS },
              })
            )
          ),
          { status: 200 }
        );
      }
      if (target.endsWith(":runQuery")) {
        queryBodies.push(String(init?.body ?? ""));
        return new Response(
          JSON.stringify([
            {
              document: makeRestDoc("grievances/grv_before", {
                submissionDate: { timestampValue: "2026-11-29T10:00:00.000Z" },
              }),
            },
            {
              document: makeRestDoc("grievances/grv_after", {
                submissionDate: { timestampValue: "2026-12-05T10:00:00.000Z" },
              }),
            },
          ]),
          { status: 200 }
        );
      }
      if (target.endsWith(":commit")) {
        const bodyStr = String(init?.body ?? "");
        commitBodies.push(bodyStr);
        if (bodyStr.includes('"verified_effective"')) {
          verifiedCommitted = true;
        }
        return new Response(
          JSON.stringify({ commitTime: VALID_TS, writeResults: [{ updateTime: VALID_TS }] }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const repo = new InterventionsRepository(
      new FirestoreRestClient({ fetchFn: fetchMock as unknown as typeof fetch })
    );

    const baseInput = {
      interventionId: "int_new",
      clusterId: "cls_1",
      rootCauseReportId: "rcr_1",
      recommendedAction: "Inspect feeder line.",
      department: "Energy",
      deadline: VALID_TS,
      expectedOutcome: "Lower outages.",
      status: "proposed" as const,
      baselineRecurrence: 8,
      completedBy: null,
      completedAt: null,
      postInterventionRecurrence: null,
      measurementSource: "unmeasured" as const,
      verificationWindowDays: null,
      verificationEvidenceIds: [],
      effectivenessSummary: null,
      effectivenessVerifiedBy: null,
      effectivenessVerifiedAt: null,
    };

    // Reject mismatched clusterId between rootCauseReport and intervention
    await expect(
      repo.createIntervention(
        { ...baseInput, rootCauseReportId: "rcr_other_cluster", assignedOfficer: "usr_officer_1" },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_RELATIONSHIP" });

    // Reject unapproved rootCauseReport
    await expect(
      repo.createIntervention(
        { ...baseInput, rootCauseReportId: "rcr_pending", assignedOfficer: "usr_officer_1" },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "UNAPPROVED_ROOT_CAUSE_REPORT" });

    // Reject department mismatch with cluster
    await expect(
      repo.createIntervention(
        { ...baseInput, department: "Water Supply", assignedOfficer: "usr_officer_1" },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_RELATIONSHIP" });

    // Reject resolved cluster
    await expect(
      repo.createIntervention(
        { ...baseInput, clusterId: "cls_resolved", assignedOfficer: "usr_officer_1" },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_RELATIONSHIP" });

    // Reject non-officer user on create
    await expect(
      repo.createIntervention({ ...baseInput, assignedOfficer: "usr_analyst_not_officer" }, TEST_TOKEN)
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_ASSIGNED_OFFICER" });

    // Analyst caller who gets 403 on GET /users/{officer} defers officer check to Firestore Rules on :commit
    const createdByAnalyst = await repo.createIntervention(
      { ...baseInput, assignedOfficer: "usr_officer_pii_denied" },
      TEST_TOKEN
    );
    expect(createdByAnalyst.data.status).toBe("proposed");

    // Reject suspended officer on reassignment
    await expect(
      repo.updateIntervention("int_1", { assignedOfficer: "usr_suspended_officer" }, TEST_TOKEN)
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_ASSIGNED_OFFICER" });

    // Block self-verification by assigned officer
    await expect(
      repo.verifyEffectiveness(
        "int_completed",
        {
          actorUid: "usr_officer_1",
          verificationWindowDays: 14,
          verificationEvidenceIds: ["grv_before"],
          effectivenessSummary: "Recurrence dropped from 10 to 1 over 14 days.",
          postInterventionRecurrence: 1,
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "SELF_VERIFICATION_FORBIDDEN" });

    // Block empty evidence array
    await expect(
      repo.verifyEffectiveness(
        "int_completed",
        {
          actorUid: "usr_analyst_1",
          verificationWindowDays: 14,
          verificationEvidenceIds: [],
          effectivenessSummary: "Recurrence dropped from 10 to 1 over 14 days.",
          postInterventionRecurrence: 1,
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "EVIDENCE_REQUIRED" });

    // Block equal recurrence count (10 === 10 is NOT a demonstrated reduction)
    await expect(
      repo.verifyEffectiveness(
        "int_completed",
        {
          actorUid: "usr_analyst_1",
          verificationWindowDays: 14,
          verificationEvidenceIds: ["grv_before"],
          effectivenessSummary: "Unchanged recurrence count should not pass.",
          postInterventionRecurrence: 10,
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "NOT_EFFECTIVE" });

    // Block fabricated / non-existent verificationEvidenceId
    await expect(
      repo.verifyEffectiveness(
        "int_completed",
        {
          actorUid: "usr_analyst_1",
          verificationWindowDays: 14,
          verificationEvidenceIds: ["grv_before", "grv_fabricated"],
          effectivenessSummary: "Recurrence dropped from 10 to 2 over 14 days.",
          postInterventionRecurrence: 2,
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_EVIDENCE_REFERENCE" });

    // Block evidence grievance belonging to another cluster
    await expect(
      repo.verifyEffectiveness(
        "int_completed",
        {
          actorUid: "usr_analyst_1",
          verificationWindowDays: 14,
          verificationEvidenceIds: ["grv_other_cluster"],
          effectivenessSummary: "Recurrence dropped from 10 to 2 over 14 days.",
          postInterventionRecurrence: 2,
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_EVIDENCE_REFERENCE" });

    // Block zero baselineRecurrence (cannot verify improvement when baseline == 0)
    await expect(
      repo.verifyEffectiveness(
        "int_zero_baseline",
        {
          actorUid: "usr_analyst_1",
          verificationWindowDays: 14,
          verificationEvidenceIds: ["grv_before"],
          effectivenessSummary: "Baseline was zero so reduction is unprovable.",
          postInterventionRecurrence: 0,
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "NOT_EFFECTIVE" });

    // Valid verification sets measurementSource to honest caller_reported
    const verified = await repo.verifyEffectiveness(
      "int_completed",
      {
        actorUid: "usr_analyst_1",
        verificationWindowDays: 14,
        verificationEvidenceIds: ["grv_before"],
        effectivenessSummary: "Recurrence dropped from 10 to 2 over 14 days.",
        postInterventionRecurrence: 2,
      },
      TEST_TOKEN
    );
    const verifyCommit = commitBodies.find((b) => b.includes('"verified_effective"'));
    expect(verifyCommit).toBeDefined();
    expect(verifyCommit).toContain('"measurementSource":{"stringValue":"caller_reported"}');
    expect(verifyCommit).toContain('"postInterventionRecurrence":{"integerValue":"2"}');
    expect(verifyCommit).not.toContain("deterministic_grievance_query");
    expect(verified.data.status).toBe("verified_effective");
    expect(verified.data.measurementSource).toBe("caller_reported");

    // Deterministic query helper includes status IN filter for Firestore Rules compliance
    const measured = await repo.computePostInterventionRecurrence("cls_1", VALID_TS, TEST_TOKEN);
    expect(measured.count).toBe(1);
    expect(measured.evidenceGrievanceIds).toEqual(["grv_before", "grv_after"]);
    expect(queryBodies[0]).toContain('"fieldPath":"status"');
    expect(queryBodies[0]).toContain('"op":"IN"');
  });

  it("GrievancesRepository and ClustersRepository include required status filters on list queries", async () => {
    const runQueryBodies: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith(":runQuery")) {
        runQueryBodies.push(String(init?.body ?? ""));
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const client = new FirestoreRestClient({ fetchFn: fetchMock as unknown as typeof fetch });
    const grievancesRepo = new GrievancesRepository(client);
    const clustersRepo = new ClustersRepository(client);

    await grievancesRepo.listFiltered({}, TEST_TOKEN);
    await clustersRepo.listBounded({ district: "Bhopal" }, TEST_TOKEN);

    expect(runQueryBodies).toHaveLength(2);
    expect(runQueryBodies[0]).toContain('"fieldPath":"status"');
    expect(runQueryBodies[0]).toContain('"reopened"');
    expect(runQueryBodies[1]).toContain('"fieldPath":"status"');
    expect(runQueryBodies[1]).toContain('"mitigating"');
    expect(runQueryBodies[1]).toContain('"Bhopal"');
  });

  it("AuditLogsRepository blocks system_verified trustLevel in Starter Tier and forces caller_reported", async () => {
    const commitBodies: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith(":commit")) {
        commitBodies.push(String(init?.body ?? ""));
        return new Response(
          JSON.stringify({ commitTime: VALID_TS, writeResults: [{ updateTime: VALID_TS }] }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const auditRepo = new AuditLogsRepository(
      new FirestoreRestClient({ fetchFn: fetchMock as unknown as typeof fetch })
    );

    await expect(
      auditRepo.recordAction(
        {
          logId: "log_forged",
          actorUid: "usr_1",
          action: "user.role_update",
          resourceType: "user",
          resourceId: "usr_1",
          trustLevel: "system_verified",
          metadata: {},
        },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "PRIVILEGED_TRUST_LEVEL_FORBIDDEN" });

    const saved = await auditRepo.recordAction(
      {
        logId: "log_ok",
        actorUid: "usr_1",
        action: "cluster.create",
        resourceType: "cluster",
        resourceId: "cls_1",
        metadata: { district: "Bhopal" },
      },
      TEST_TOKEN
    );
    expect(saved.data.trustLevel).toBe("caller_reported");
    expect(commitBodies[0]).toContain("REQUEST_TIME");
  });

  it("ImportsRepository enforces caller_reported commit integrity, sampleGrievanceId check, and count bounds", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith("/importJobs/imp_previewed")) {
        return new Response(
          JSON.stringify(
            makeRestDoc("importJobs/imp_previewed", {
              importId: { stringValue: "imp_previewed" },
              fileName: { stringValue: "data.csv" },
              totalRecords: { integerValue: "10" },
              validRecords: { integerValue: "8" },
              rejectedRecords: { integerValue: "2" },
              status: { stringValue: "previewed" },
              verificationMode: { stringValue: "caller_reported" },
              sampleGrievanceId: { nullValue: null },
              errors: { arrayValue: { values: [{ stringValue: "Row 1" }, { stringValue: "Row 2" }] } },
              createdBy: { stringValue: "usr_1" },
              createdAt: { timestampValue: VALID_TS },
            })
          ),
          { status: 200 }
        );
      }
      if (target.endsWith("/grievances/grv_missing")) {
        return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
      }
      return new Response("{}", { status: 404 });
    });

    const repo = new ImportsRepository(
      new FirestoreRestClient({ fetchFn: fetchMock as unknown as typeof fetch })
    );

    await expect(
      repo.updateImportStatus(
        "imp_previewed",
        { status: "commit_reported", validRecords: 10, rejectedRecords: 0 },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_IMPORT_COUNTS" });

    await expect(
      repo.updateImportStatus(
        "imp_previewed",
        { status: "commit_reported", sampleGrievanceId: "grv_missing" },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_RELATIONSHIP" });

    expect(IMPORT_JOB_STATUS_TRANSITIONS.commit_reported).toEqual(["commit_reported"]);
    expect(ROOT_CAUSE_STATUS_TRANSITIONS.rejected).toEqual(["rejected", "pending_review"]);
  });

  it("UsersRepository and RootCausesRepository enforce pre-write Zod validation", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith(":commit")) {
        return new Response(
          JSON.stringify({ commitTime: VALID_TS, writeResults: [{ updateTime: VALID_TS }] }),
          { status: 200 }
        );
      }
      if (String(url).endsWith("/clusters/cls_existing")) {
        return new Response(JSON.stringify(makeRestDoc("clusters/cls_existing", {})), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const client = new FirestoreRestClient({ fetchFn: fetchMock as unknown as typeof fetch });
    const usersRepo = new UsersRepository(client);
    const rootCausesRepo = new RootCausesRepository(client);

    const user = await usersRepo.createUserProfile(
      {
        uid: "usr_1",
        email: "user@mp.gov.in",
        displayName: "Analyst One",
        role: "viewer",
        status: "pending",
      },
      TEST_TOKEN
    );
    expect(user.data.createdAt).toBe(VALID_TS);

    await expect(
      rootCausesRepo.createReport(
        {
          reportId: "rcr_bad_array",
          clusterId: "cls_existing",
          probableCauses: ["Valid cause", "no"],
          fiveWhys: ["Why 1"],
          supportingEvidence: [],
          contradictoryEvidence: [],
          missingInformation: [],
          confidence: 0.7,
          validationStatus: "pending_review",
          createdBy: "usr_analyst_1",
          validatedBy: null,
          validatedAt: null,
        },
        TEST_TOKEN
      )
    ).rejects.toBeInstanceOf(AppError);

    // Non-zero index array element validation on update (rejected by Zod before Firestore fetch)
    await expect(
      rootCausesRepo.updateContent(
        "rcr_1",
        { fiveWhys: ["Valid Why 1", "x"] },
        TEST_TOKEN
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });

    // ImportJob whitespace error string rejected at non-zero index
    expect(() =>
      ImportJobDocSchema.parse({
        importId: "imp_ws_err",
        fileName: "grievances.csv",
        totalRecords: 2,
        validRecords: 1,
        rejectedRecords: 1,
        status: "previewed",
        verificationMode: "caller_reported",
        sampleGrievanceId: null,
        errors: ["Row 1 invalid", "   "],
        createdBy: "usr_analyst_1",
        createdAt: VALID_TS,
      })
    ).toThrow();
  });
});
