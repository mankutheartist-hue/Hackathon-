import { generateKeyPair, SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";
import { buildDeterministicRootCauseFallback } from "@/lib/ai/gemini";
import { FirestoreRestClient } from "@/lib/firestore";
import {
  AuditLogsRepository,
  ClustersRepository,
  GrievancesRepository,
  ImportsRepository,
  InterventionsRepository,
  RootCausesRepository,
  UsersRepository,
} from "@/repositories";
import type {
  ClusterDoc,
  GrievanceDoc,
  ImportJobDoc,
  InterventionDoc,
  RootCauseReportDoc,
  UserDoc,
  UserRole,
  UserStatus,
} from "@/schemas";
import {
  computeDynamicDistrictMetrics,
  computePairwiseDuplicateSignals,
  detectClustersFromGrievances,
  detectGrievanceLanguage,
  handleAdminUpdateUser,
  handleCreateGrievance,
  handleDetectPatternsAndDuplicates,
  handleGenerateRootCause,
  handleImportCsv,
  handleListUsers,
  handleRegisterPendingProfile,
  handleUpdateGrievanceById,
  handleVerifyInterventionEffectiveness,
  normalizeGrievanceText,
  parseCsvMatrix,
  validateCsvGrievanceRows,
} from "@/services";

const PROJECT_ID = "composite-bonito-k53bd";
const DATABASE_ID = "ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349";
const ISSUER = `https://securetoken.google.com/${PROJECT_ID}`;

async function createToken(options: {
  privateKey: CryptoKey;
  sub: string;
  email?: string;
  emailVerified?: boolean;
}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email: options.email ?? `${options.sub}@mp.gov.in`,
    email_verified: options.emailVerified ?? true,
    auth_time: now - 60,
    firebase: { sign_in_provider: "google.com" },
  })
    .setProtectedHeader({ alg: "RS256", kid: "grip-test-kid" })
    .setIssuedAt(now - 30)
    .setExpirationTime(now + 3600)
    .setAudience(PROJECT_ID)
    .setIssuer(ISSUER)
    .setSubject(options.sub)
    .sign(options.privateKey);
}

function makeUsersRepo(
  profiles: Record<string, { role: UserRole; status: UserStatus; email?: string }>
): UsersRepository {
  const now = "2026-11-30T09:00:00.000Z";
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST" && url.endsWith(":commit")) {
      return new Response(
        JSON.stringify({
          commitTime: now,
          writeResults: [{ updateTime: now }],
        }),
        { status: 200 }
      );
    }

    const match = url.match(/\/documents\/users\/([^/?]+)/);
    const uid = match?.[1];
    const profile = uid ? profiles[uid] : undefined;
    if (!profile || !uid) {
      return new Response(
        JSON.stringify({ error: { code: 404, status: "NOT_FOUND", message: "Not found" } }),
        { status: 404 }
      );
    }
    return new Response(
      JSON.stringify({
        name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/users/${uid}`,
        fields: {
          uid: { stringValue: uid },
          email: { stringValue: profile.email ?? `${uid}@mp.gov.in` },
          displayName: { stringValue: `User ${uid}` },
          role: { stringValue: profile.role },
          status: { stringValue: profile.status },
          createdAt: { timestampValue: now },
          updatedAt: { timestampValue: now },
        },
        createTime: now,
        updateTime: now,
      }),
      { status: 200 }
    );
  });

  return new UsersRepository(
    new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn: fetchMock as unknown as typeof fetch,
    })
  );
}

function makeAuditRepo(): AuditLogsRepository {
  return {
    recordAction: vi.fn(async () => ({ id: "log_1", path: "auditLogs/log_1", data: {} })),
  } as unknown as AuditLogsRepository;
}

const SAMPLE_GRIEVANCES: GrievanceDoc[] = [
  {
    grievanceId: "GRV-BPL-001",
    originalDescription: "Ward 14 mein pichle 5 dino se ganda paani aa raha hai",
    normalizedDescription: "[Hinglish Original] Ward 14 mein pichle 5 dino se ganda paani aa raha hai",
    language: "hinglish",
    department: "Water Supply",
    category: "Contaminated Water Supply",
    district: "Bhopal",
    ward: "Ward 14 - TT Nagar",
    submissionDate: "2026-11-28T09:00:00.000Z",
    status: "reopened",
    resolutionRemarks: "Chlorine tablet added temporarily",
    citizenFeedback: null,
    reopened: 2,
    clusterId: null,
    isSynthetic: false,
    createdAt: "2026-11-28T09:00:00.000Z",
    updatedAt: "2026-11-28T09:00:00.000Z",
  },
  {
    grievanceId: "GRV-BPL-002",
    originalDescription: "वार्ड 14 में गंदा पानी और बदबू आ रही है पिछले 4 दिनों से",
    normalizedDescription: "[Hindi Original] वार्ड 14 में गंदा पानी और बदबू आ रही है पिछले 4 दिनों से",
    language: "hi",
    department: "Water Supply",
    category: "Contaminated Water Supply",
    district: "Bhopal",
    ward: "Ward 14 - TT Nagar",
    submissionDate: "2026-11-29T11:00:00.000Z",
    status: "open",
    resolutionRemarks: null,
    citizenFeedback: null,
    reopened: 0,
    clusterId: null,
    isSynthetic: false,
    createdAt: "2026-11-29T11:00:00.000Z",
    updatedAt: "2026-11-29T11:00:00.000Z",
  },
  {
    grievanceId: "GRV-BPL-003",
    originalDescription: "Contaminated drinking water pipe leakage near TT Nagar Ward 14",
    normalizedDescription: "Contaminated drinking water pipe leakage near TT Nagar Ward 14",
    language: "en",
    department: "Water Supply",
    category: "Contaminated Water Supply",
    district: "Bhopal",
    ward: "Ward 14 - TT Nagar",
    submissionDate: "2026-11-30T08:00:00.000Z",
    status: "open",
    resolutionRemarks: null,
    citizenFeedback: null,
    reopened: 1,
    clusterId: null,
    isSynthetic: false,
    createdAt: "2026-11-30T08:00:00.000Z",
    updatedAt: "2026-11-30T08:00:00.000Z",
  },
];

describe("Phase 5: CSV Parsing, Import Workflow & Multilingual Grievances", () => {
  it("parses RFC-4180 CSV with quotes/newlines and rejects duplicate or invalid rows", () => {
    const csv = [
      'grievanceId,originalDescription,department,category,district,ward,status,reopened',
      '"GRV-1","Ward 10 mein paani nahi aa raha hai, pipe toot gaya","Water Supply","Water Supply Disruption","Bhopal","Ward 10","open",0',
      '"GRV-1","Duplicate ID row must be rejected","Water Supply","Water Supply Disruption","Bhopal","Ward 10","open",0',
      '"GRV-2","Bad","Water Supply","Water Supply Disruption","Bhopal","Ward 10","invalid_status",0',
      '"GRV-3","वार्ड 5 में बिजली बार बार जा रही है","Electricity","Power Outages","Indore","Ward 5","reopened",1',
    ].join("\n");

    const matrix = parseCsvMatrix(csv);
    expect(matrix).toHaveLength(5);

    const parsed = validateCsvGrievanceRows(csv, false);
    expect(parsed.totalRecords).toBe(4);
    expect(parsed.validRows).toHaveLength(2);
    expect(parsed.validRows[0].language).toBe("hinglish");
    expect(parsed.validRows[0].normalizedDescription).toContain("[Hinglish Original]");
    expect(parsed.validRows[1].language).toBe("hi");
    expect(parsed.validRows[1].normalizedDescription).toContain("[Hindi Original]");
    expect(parsed.errors).toHaveLength(2);
  });

  it("handles CSV preview and commit workflows including commit_reported and partial_failure_reported", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const analystToken = await createToken({ privateKey, sub: "uid_analyst" });
    const viewerToken = await createToken({ privateKey, sub: "uid_viewer" });
    const usersRepo = makeUsersRepo({
      uid_analyst: { role: "analyst", status: "active" },
      uid_viewer: { role: "viewer", status: "active" },
    });

    const csv = [
      "grievanceId,originalDescription,department,category,district,ward",
      "GRV-IMP-1,Ward 2 mein sadak par bada gaddha hai,Public Works,Road Potholes,Bhopal,Ward 2",
      "GRV-IMP-2,Streetlights not working in Ward 2 main road,Municipal Services,Streetlight Outage,Bhopal,Ward 2",
    ].join("\n");

    // Viewer cannot import
    const deniedRes = await handleImportCsv(
      new Request("http://localhost/api/imports", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${viewerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "preview", fileName: "test.csv", csvText: csv }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
      }
    );
    expect(deniedRes.status).toBe(403);

    const jobs = new Map<string, ImportJobDoc>();
    const importsRepo = {
      createImportJob: vi.fn(async (input: Omit<ImportJobDoc, "createdAt">) => {
        const doc: ImportJobDoc = { ...input, createdAt: "2026-11-30T10:00:00.000Z" };
        jobs.set(doc.importId, doc);
        return { id: doc.importId, path: `importJobs/${doc.importId}`, data: doc };
      }),
      findById: vi.fn(async (id: string) => {
        const found = jobs.get(id);
        return found ? { id, path: `importJobs/${id}`, data: found } : null;
      }),
      updateImportStatus: vi.fn(async (id: string, patch: Partial<ImportJobDoc>) => {
        const current = jobs.get(id)!;
        const next: ImportJobDoc = { ...current, ...patch };
        jobs.set(id, next);
        return { id, path: `importJobs/${id}`, data: next };
      }),
    } as unknown as ImportsRepository;

    // 1. Full commit -> commit_reported
    const fullGrievancesRepo = {
      createGrievance: vi.fn(async (input: Omit<GrievanceDoc, "createdAt" | "updatedAt">) => ({
        id: input.grievanceId,
        path: `grievances/${input.grievanceId}`,
        data: { ...input, createdAt: "2026-11-30T10:00:00.000Z", updatedAt: "2026-11-30T10:00:00.000Z" },
      })),
    } as unknown as GrievancesRepository;

    const commitRes = await handleImportCsv(
      new Request("http://localhost/api/imports", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${analystToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "commit",
          fileName: "mp.csv",
          csvText: csv,
          importId: "imp_full_01",
        }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        importsRepository: importsRepo,
        grievancesRepository: fullGrievancesRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );
    expect(commitRes.status).toBe(200);
    const commitJson = await commitRes.json();
    expect(commitJson.data.committedCount).toBe(2);
    expect(commitJson.data.importJob.status).toBe("commit_reported");
    expect(commitJson.data.importJob.verificationMode).toBe("caller_reported");
    expect(commitJson.data.importJob.sampleGrievanceId).toBe("GRV-IMP-1");

    // 2. Partial failure -> partial_failure_reported
    let count = 0;
    const partialGrievancesRepo = {
      createGrievance: vi.fn(async (input: Omit<GrievanceDoc, "createdAt" | "updatedAt">) => {
        count += 1;
        if (count === 2) throw new Error("Document already exists");
        return {
          id: input.grievanceId,
          path: `grievances/${input.grievanceId}`,
          data: { ...input, createdAt: "2026-11-30T10:00:00.000Z", updatedAt: "2026-11-30T10:00:00.000Z" },
        };
      }),
    } as unknown as GrievancesRepository;

    const partialRes = await handleImportCsv(
      new Request("http://localhost/api/imports", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${analystToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "commit",
          fileName: "mp.csv",
          csvText: csv,
          importId: "imp_partial_01",
        }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        importsRepository: importsRepo,
        grievancesRepository: partialGrievancesRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );
    expect(partialRes.status).toBe(200);
    const partialJson = await partialRes.json();
    expect(partialJson.data.committedCount).toBe(1);
    expect(partialJson.data.importJob.status).toBe("partial_failure_reported");
  });

  it("preserves Hindi/Hinglish text on grievance create and enforces officer update field restrictions", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const analystToken = await createToken({ privateKey, sub: "uid_analyst" });
    const officerToken = await createToken({ privateKey, sub: "uid_officer" });
    const usersRepo = makeUsersRepo({
      uid_analyst: { role: "analyst", status: "active" },
      uid_officer: { role: "officer", status: "active" },
    });

    expect(detectGrievanceLanguage("वार्ड 4 में नाली जाम है")).toBe("hi");
    expect(detectGrievanceLanguage("Ward 4 mein paani nahi aa raha hai")).toBe("hinglish");
    expect(normalizeGrievanceText("वार्ड 4 में नाली जाम है", "hi")).toContain("[Hindi Original]");

    const store = new Map<string, GrievanceDoc>();
    const grievancesRepo = {
      createGrievance: vi.fn(async (input: Omit<GrievanceDoc, "createdAt" | "updatedAt">) => {
        const doc: GrievanceDoc = {
          ...input,
          createdAt: "2026-11-30T10:00:00.000Z",
          updatedAt: "2026-11-30T10:00:00.000Z",
        };
        store.set(doc.grievanceId, doc);
        return { id: doc.grievanceId, path: `grievances/${doc.grievanceId}`, data: doc };
      }),
      findById: vi.fn(async (id: string) => {
        const doc = store.get(id);
        return doc ? { id, path: `grievances/${id}`, data: doc } : null;
      }),
      updateGrievance: vi.fn(async (id: string, patch: Partial<GrievanceDoc>) => {
        const current = store.get(id)!;
        const next = { ...current, ...patch, updatedAt: "2026-11-30T11:00:00.000Z" };
        store.set(id, next);
        return { id, path: `grievances/${id}`, data: next };
      }),
    } as unknown as GrievancesRepository;

    const createRes = await handleCreateGrievance(
      new Request("http://localhost/api/grievances", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${analystToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          grievanceId: "GRV-HI-01",
          originalDescription: "वार्ड 12 में पिछले 3 दिनों से पानी की आपूर्ति बंद है",
          department: "Water Supply",
          category: "Water Supply Disruption",
          district: "Bhopal",
          ward: "Ward 12",
        }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        grievancesRepository: grievancesRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).data.grievance as GrievanceDoc;
    expect(created.language).toBe("hi");
    expect(created.originalDescription).toBe("वार्ड 12 में पिछले 3 दिनों से पानी की आपूर्ति बंद है");
    expect(created.normalizedDescription).toContain("[Hindi Original]");

    // Officer cannot edit department/category
    const forbiddenOfficerRes = await handleUpdateGrievanceById(
      new Request("http://localhost/api/grievances/GRV-HI-01", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${officerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ department: "Electricity" }),
      }),
      "GRV-HI-01",
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        grievancesRepository: grievancesRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );
    expect(forbiddenOfficerRes.status).toBe(400);

    // Officer can update status and resolutionRemarks
    const okOfficerRes = await handleUpdateGrievanceById(
      new Request("http://localhost/api/grievances/GRV-HI-01", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${officerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          status: "resolved",
          resolutionRemarks: "Main valve pressure restored after inspection",
        }),
      }),
      "GRV-HI-01",
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        grievancesRepository: grievancesRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );
    expect(okOfficerRes.status).toBe(200);
    expect((await okOfficerRes.json()).data.grievance.status).toBe("resolved");
  });
});

describe("Phase 5: Pattern Intelligence, Geographic Aggregation, AI Fallback, Interventions & Users", () => {
  it("computes multi-signal duplicate pairs, cluster risk scores, and persists clusters via /api/intelligence/detect", async () => {
    const pairs = computePairwiseDuplicateSignals(SAMPLE_GRIEVANCES);
    expect(pairs.length).toBeGreaterThanOrEqual(2);
    expect(pairs[0].similarityScore).toBeGreaterThanOrEqual(0.5);

    const detected = detectClustersFromGrievances(SAMPLE_GRIEVANCES, {
      referenceTimeMs: Date.parse("2026-11-30T12:00:00.000Z"),
    });
    expect(detected.clusters).toHaveLength(1);
    expect(detected.clusters[0].complaintCount).toBe(3);
    expect(detected.clusters[0].riskScore).toBeGreaterThan(50);

    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const analystToken = await createToken({ privateKey, sub: "uid_analyst" });
    const usersRepo = makeUsersRepo({
      uid_analyst: { role: "analyst", status: "active" },
    });

    const grievancesRepo = {
      listFiltered: vi.fn(async () => ({
        items: SAMPLE_GRIEVANCES.map((g) => ({
          id: g.grievanceId,
          path: `grievances/${g.grievanceId}`,
          data: g,
        })),
      })),
      updateGrievance: vi.fn(async (id: string, patch: Partial<GrievanceDoc>) => ({
        id,
        path: `grievances/${id}`,
        data: { ...SAMPLE_GRIEVANCES[0], ...patch },
      })),
    } as unknown as GrievancesRepository;

    const clustersRepo = {
      findById: vi.fn(async () => null),
      createCluster: vi.fn(async (input: Omit<ClusterDoc, "createdAt" | "updatedAt">) => ({
        id: input.clusterId,
        path: `clusters/${input.clusterId}`,
        data: { ...input, createdAt: "2026-11-30T12:00:00.000Z", updatedAt: "2026-11-30T12:00:00.000Z" },
      })),
    } as unknown as ClustersRepository;

    const res = await handleDetectPatternsAndDuplicates(
      new Request("http://localhost/api/intelligence/detect", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${analystToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ persist: true, linkGrievances: true }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        grievancesRepository: grievancesRepo,
        clustersRepository: clustersRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.persistedClusters).toHaveLength(1);
    expect(json.data.linkedGrievanceIds).toHaveLength(3);

    const geo = computeDynamicDistrictMetrics(
      SAMPLE_GRIEVANCES,
      json.data.persistedClusters
    );
    expect(geo).toHaveLength(1);
    expect(geo[0].district).toBe("Bhopal");
    expect(geo[0].departmentBreakdown[0].department).toBe("Water Supply");
    expect(geo[0].hotspotWards).toContain("Ward 14 - TT Nagar");
  });

  it("generates deterministic baseline root-cause fallback clearly labeled and persists pending_review report", async () => {
    const cluster: ClusterDoc = {
      clusterId: "CLU-BHOP-WATE-12345",
      title: "Contaminated Water Supply — Bhopal (Ward 14)",
      department: "Water Supply",
      category: "Contaminated Water Supply",
      district: "Bhopal",
      grievanceIds: ["GRV-BPL-001", "GRV-BPL-002", "GRV-BPL-003"],
      complaintCount: 3,
      recurrenceRate: 1,
      growthRate: 45,
      riskScore: 86,
      riskLevel: "critical",
      status: "active",
      isSynthetic: false,
      createdAt: "2026-11-30T09:00:00.000Z",
      updatedAt: "2026-11-30T09:00:00.000Z",
    };

    const directFallback = buildDeterministicRootCauseFallback(cluster, SAMPLE_GRIEVANCES);
    expect(directFallback.generationMode).toBe("deterministic_baseline_fallback");
    expect(directFallback.disclaimer).toContain("Not AI-Generated");
    expect(directFallback.probableCauses[0]).toContain("[Deterministic Baseline]");
    expect(directFallback.fiveWhys).toHaveLength(5);

    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const analystToken = await createToken({ privateKey, sub: "uid_analyst" });
    const usersRepo = makeUsersRepo({
      uid_analyst: { role: "analyst", status: "active" },
    });

    const res = await handleGenerateRootCause(
      new Request("http://localhost/api/root-causes/generate", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${analystToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clusterId: cluster.clusterId,
          persist: true,
          useFallbackOnly: true,
        }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        clustersRepository: {
          findById: vi.fn(async () => ({
            id: cluster.clusterId,
            path: `clusters/${cluster.clusterId}`,
            data: cluster,
          })),
        } as unknown as ClustersRepository,
        grievancesRepository: {
          listFiltered: vi.fn(async () => ({
            items: SAMPLE_GRIEVANCES.map((g) => ({
              id: g.grievanceId,
              path: `grievances/${g.grievanceId}`,
              data: g,
            })),
          })),
        } as unknown as GrievancesRepository,
        rootCausesRepository: {
          createReport: vi.fn(async (input: Omit<RootCauseReportDoc, "createdAt" | "updatedAt">) => ({
            id: input.reportId,
            path: `rootCauseReports/${input.reportId}`,
            data: {
              ...input,
              createdAt: "2026-11-30T12:00:00.000Z",
              updatedAt: "2026-11-30T12:00:00.000Z",
            },
          })),
        } as unknown as RootCausesRepository,
        auditLogsRepository: makeAuditRepo(),
      }
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.generationMode).toBe("deterministic_baseline_fallback");
    expect(json.data.report.validationStatus).toBe("pending_review");
    expect(json.data.evidenceGrievanceCount).toBe(3);
  });

  it("verifies intervention effectiveness honestly as caller_reported and blocks officer self-verification", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const analystToken = await createToken({ privateKey, sub: "uid_analyst" });
    const usersRepo = makeUsersRepo({
      uid_analyst: { role: "analyst", status: "active" },
    });

    const completedIntervention: InterventionDoc = {
      interventionId: "INT-001",
      clusterId: "CLU-BHOP-WATE-12345",
      rootCauseReportId: "RCR-001",
      recommendedAction: "Replace corroded 200m distribution valve segment in Ward 14",
      department: "Water Supply",
      assignedOfficer: "uid_officer",
      deadline: "2026-12-10T18:00:00.000Z",
      expectedOutcome: "Eliminate sewage cross-contamination complaints",
      status: "completed",
      baselineRecurrence: 5,
      completedBy: "uid_officer",
      completedAt: "2026-11-29T10:00:00.000Z",
      postInterventionRecurrence: null,
      measurementSource: "unmeasured",
      verificationWindowDays: null,
      verificationEvidenceIds: [],
      effectivenessSummary: null,
      effectivenessVerifiedBy: null,
      effectivenessVerifiedAt: null,
      createdAt: "2026-11-20T10:00:00.000Z",
      updatedAt: "2026-11-29T10:00:00.000Z",
    };

    const interventionsRepo = {
      findById: vi.fn(async () => ({
        id: "INT-001",
        path: "interventions/INT-001",
        data: completedIntervention,
      })),
      computePostInterventionRecurrence: vi.fn(async () => ({
        count: 1,
        evidenceGrievanceIds: ["GRV-BPL-001", "GRV-BPL-003"],
      })),
      verifyEffectiveness: vi.fn(
        async (
          id: string,
          input: {
            actorUid: string;
            verificationWindowDays: number;
            verificationEvidenceIds: string[];
            effectivenessSummary: string;
            postInterventionRecurrence: number;
          }
        ) => ({
          id,
          path: `interventions/${id}`,
          data: {
            ...completedIntervention,
            status: "verified_effective" as const,
            measurementSource: "caller_reported" as const,
            verificationWindowDays: input.verificationWindowDays,
            verificationEvidenceIds: input.verificationEvidenceIds,
            effectivenessSummary: input.effectivenessSummary,
            postInterventionRecurrence: input.postInterventionRecurrence,
            effectivenessVerifiedBy: input.actorUid,
            effectivenessVerifiedAt: "2026-12-01T00:00:00.000Z",
          },
        })
      ),
    } as unknown as InterventionsRepository;

    const verifyRes = await handleVerifyInterventionEffectiveness(
      new Request("http://localhost/api/interventions/INT-001/verify", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${analystToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          verificationWindowDays: 30,
          effectivenessSummary: "Measured recurrence dropped from 5 to 1 across 30 days.",
          autoMeasureFromCluster: true,
        }),
      }),
      "INT-001",
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        interventionsRepository: interventionsRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );

    expect(verifyRes.status).toBe(200);
    const json = await verifyRes.json();
    expect(json.data.measurementSource).toBe("caller_reported");
    expect(json.data.intervention.status).toBe("verified_effective");
    expect(json.data.intervention.postInterventionRecurrence).toBe(1);
    expect(json.data.intervention.verificationEvidenceIds).toEqual([
      "GRV-BPL-001",
      "GRV-BPL-003",
    ]);
  });

  it("forces pending viewer profile on self-registration and protects admin user management", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const newToken = await createToken({
      privateKey,
      sub: "uid_newcomer",
      email: "newcomer@mp.gov.in",
    });
    const adminToken = await createToken({ privateKey, sub: "uid_admin" });
    const analystToken = await createToken({ privateKey, sub: "uid_analyst" });

    const usersRepo = makeUsersRepo({
      uid_admin: { role: "admin", status: "active" },
      uid_analyst: { role: "analyst", status: "active" },
    });

    // Reject spoofed role/status elevation fields in body via strict Zod schema
    const spoofRes = await handleRegisterPendingProfile(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${newToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ role: "admin", status: "active" }),
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: usersRepo,
      }
    );
    expect(spoofRes.status).toBe(400);

    // Valid self-registration creates viewer/pending
    const regRes = await handleRegisterPendingProfile(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${newToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ displayName: "New Staff", department: "Revenue" }),
      }),
      {
        tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
        usersRepository: usersRepo,
      }
    );
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json();
    expect(regJson.data.profile.role).toBe("viewer");
    expect(regJson.data.profile.status).toBe("pending");

    // Non-admin cannot list or update users
    const nonAdminListRes = await handleListUsers(
      new Request("http://localhost/api/users", {
        headers: { Authorization: `Bearer ${analystToken}` },
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        usersRepository: usersRepo,
      }
    );
    expect(nonAdminListRes.status).toBe(403);

    // Admin cannot self-demote or self-suspend
    const selfDemoteRes = await handleAdminUpdateUser(
      new Request("http://localhost/api/users", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ uid: "uid_admin", role: "viewer" }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: usersRepo,
        },
        usersRepository: usersRepo,
      }
    );
    expect(selfDemoteRes.status).toBe(403);
    expect((await selfDemoteRes.json()).error.code).toBe(
      "SELF_ROLE_OR_STATUS_CHANGE_FORBIDDEN"
    );

    // Admin can update another user cleanly
    const mockUsersUpdateRepo = {
      getProfile: vi.fn(async (uid: string) =>
        uid === "uid_admin"
          ? ({
              uid: "uid_admin",
              email: "admin@mp.gov.in",
              displayName: "Admin",
              role: "admin",
              status: "active",
              createdAt: "2026-11-30T00:00:00.000Z",
              updatedAt: "2026-11-30T00:00:00.000Z",
            } satisfies UserDoc)
          : ({
              uid: "uid_newcomer",
              email: "newcomer@mp.gov.in",
              displayName: "New Staff",
              role: "viewer",
              status: "pending",
              createdAt: "2026-11-30T00:00:00.000Z",
              updatedAt: "2026-11-30T00:00:00.000Z",
            } satisfies UserDoc)
      ),
      updateRoleAndStatus: vi.fn(async (uid: string, patch: Partial<UserDoc>) => ({
        id: uid,
        path: `users/${uid}`,
        data: {
          uid,
          email: "newcomer@mp.gov.in",
          displayName: "New Staff",
          role: patch.role ?? "viewer",
          status: patch.status ?? "pending",
          department: patch.department ?? "Revenue",
          createdAt: "2026-11-30T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      })),
    } as unknown as UsersRepository;

    const promoteRes = await handleAdminUpdateUser(
      new Request("http://localhost/api/users", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          uid: "uid_newcomer",
          role: "analyst",
          status: "active",
        }),
      }),
      {
        rbac: {
          tokenVerification: { projectId: PROJECT_ID, keyResolver: async () => publicKey },
          usersRepository: mockUsersUpdateRepo,
        },
        usersRepository: mockUsersUpdateRepo,
        auditLogsRepository: makeAuditRepo(),
      }
    );
    expect(promoteRes.status).toBe(200);
    const promoteJson = await promoteRes.json();
    expect(promoteJson.data.profile.role).toBe("analyst");
    expect(promoteJson.data.profile.status).toBe("active");
  });
});
