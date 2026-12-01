import { GoogleGenAI, Type } from "@google/genai";
import { hasGeminiApiKey } from "@/lib/utils";
import type { ClusterDoc, GrievanceDoc } from "@/schemas";

export type RootCauseGenerationMode =
  | "gemini_3_1_flash_lite"
  | "deterministic_baseline_fallback";

export interface GeneratedRootCauseOutput {
  probableCauses: string[];
  fiveWhys: string[];
  supportingEvidence: string[];
  contradictoryEvidence: string[];
  missingInformation: string[];
  confidence: number;
  generationMode: RootCauseGenerationMode;
  modelUsed: string;
  disclaimer: string;
}

function clampStringList(
  items: unknown,
  minItems: number,
  maxItems: number,
  fallback: string[]
): string[] {
  const cleaned = Array.isArray(items)
    ? items
        .map((v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""))
        .filter((v) => v.length >= 3)
        .map((v) => v.slice(0, 500))
    : [];

  const unique = Array.from(new Set(cleaned)).slice(0, maxItems);
  if (unique.length >= minItems) {
    return unique;
  }
  const merged = Array.from(new Set([...unique, ...fallback])).slice(0, maxItems);
  return merged;
}

export function buildDeterministicRootCauseFallback(
  cluster: ClusterDoc,
  grievances: readonly GrievanceDoc[],
  reason?: string
): GeneratedRootCauseOutput {
  const sampleIds = grievances.slice(0, 5).map((g) => g.grievanceId);
  const wards = Array.from(new Set(grievances.map((g) => g.ward))).slice(0, 4);
  const reopenedCount = grievances.filter(
    (g) => g.reopened > 0 || g.status === "reopened"
  ).length;
  const languages = Array.from(new Set(grievances.map((g) => g.language))).join(", ");
  const hasRemarks = grievances.filter((g) => Boolean(g.resolutionRemarks)).length;

  const probableCauses = [
    `[Deterministic Baseline] Recurring operational bottleneck in ${cluster.department} for '${cluster.category}' concentrated in ${cluster.district}${wards.length > 0 ? ` (${wards.join(", ")})` : ""}.`,
    reopenedCount > 0
      ? `[Deterministic Baseline] Premature ticket closure or temporary field workarounds indicated by ${reopenedCount} reopened grievance(s) in this cluster.`
      : `[Deterministic Baseline] Shared ward-level service delivery failure across ${cluster.complaintCount} clustered grievances requiring preventive root-cause audit.`,
  ];

  const fiveWhys = [
    `Why 1: Why are ${cluster.complaintCount} citizens reporting '${cluster.category}' in ${cluster.district}? Evidence: cluster ${cluster.clusterId} (${sampleIds.join(", ") || "no linked IDs"}).`,
    `Why 2: Why is recurrence at ${Math.round(cluster.recurrenceRate * 100)}%? Repeated filings occur across ${wards.join(", ") || cluster.district} within the same department (${cluster.department}).`,
    `Why 3: Why have field resolutions not prevented repeat complaints? ${reopenedCount} ticket(s) were reopened and ${hasRemarks} had prior remarks indicating incomplete remediation.`,
    `Why 4: Why does the issue persist across multiple wards/cycles? Standard preventive inspection logs and SLA verification checks are not attached to existing grievance records.`,
    `Why 5: What systemic gap requires officer verification? Missing field root-cause audit, asset maintenance schedule, or contractor quality sign-off in ${cluster.department}.`,
  ];

  const supportingEvidence = [
    `Cluster ${cluster.clusterId}: ${cluster.complaintCount} grievances in ${cluster.district} / ${cluster.department} (risk score ${cluster.riskScore}/100, risk level ${cluster.riskLevel}).`,
    sampleIds.length > 0
      ? `Linked citizen grievance records (${languages || "en"}): ${sampleIds.join(", ")}.`
      : `Cluster tracks grievance IDs: ${cluster.grievanceIds.slice(0, 5).join(", ")}.`,
    `Recurrence rate measured at ${Math.round(cluster.recurrenceRate * 100)}% with growth delta ${cluster.growthRate >= 0 ? `+${cluster.growthRate}%` : `${cluster.growthRate}%`}.`,
  ];

  const contradictoryEvidence: string[] = [];
  const resolvedWithoutReopen = grievances.filter(
    (g) => g.status === "resolved" && g.reopened === 0
  ).length;
  if (resolvedWithoutReopen > 0) {
    contradictoryEvidence.push(
      `${resolvedWithoutReopen} grievance(s) in this cluster are currently marked resolved with 0 reopens, suggesting partial or localized fixes.`
    );
  }

  const missingInformation = [
    `Field engineering inspection report and contractor work-order audit for ${cluster.department} in ${cluster.district}.`,
    `Asset age, scheduled maintenance logs, and post-repair citizen confirmation beyond ${grievances.length} stored grievance text record(s).`,
  ];

  const confidence = Number(
    Math.min(0.75, 0.35 + Math.min(0.3, grievances.length * 0.05) + (reopenedCount > 0 ? 0.1 : 0)).toFixed(2)
  );

  return {
    probableCauses,
    fiveWhys,
    supportingEvidence,
    contradictoryEvidence,
    missingInformation,
    confidence,
    generationMode: "deterministic_baseline_fallback",
    modelUsed: "deterministic-rules-v1",
    disclaimer: reason
      ? `Deterministic Baseline Fallback (Not AI-Generated): ${reason} All causes remain unverified hypotheses until human officer approval.`
      : "Deterministic Baseline Fallback (Not AI-Generated). All causes remain unverified hypotheses until human officer approval.",
  };
}

export async function generateRootCauseAnalysis(
  cluster: ClusterDoc,
  grievances: readonly GrievanceDoc[],
  options: { useFallbackOnly?: boolean } = {}
): Promise<GeneratedRootCauseOutput> {
  if (options.useFallbackOnly || !hasGeminiApiKey()) {
    return buildDeterministicRootCauseFallback(
      cluster,
      grievances,
      options.useFallbackOnly
        ? "Fallback explicitly requested."
        : "GEMINI_API_KEY is not configured in server environment."
    );
  }

  const apiKey = process.env.GEMINI_API_KEY!;
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const evidenceBlock = grievances.slice(0, 15).map((g) => ({
    grievanceId: g.grievanceId,
    language: g.language,
    ward: g.ward,
    status: g.status,
    reopened: g.reopened,
    submissionDate: g.submissionDate,
    originalDescription: g.originalDescription,
    normalizedDescription: g.normalizedDescription,
    resolutionRemarks: g.resolutionRemarks,
  }));

  const prompt = [
    "You are an analytical assistant for GRIP (Grievance Root-Cause Intelligence & Prevention) analyzing Madhya Pradesh public-service grievances.",
    "Analyze the cluster and multilingual grievances below (Hindi, English, and Hinglish).",
    "Rules:",
    "1. Preserve factual fidelity: cite real grievanceIds from the input as evidence. Never invent complaint IDs, numbers, or field inspections.",
    "2. Distinguish probable hypotheses from verified facts. Use tentative, evidence-backed language ('probable', 'indicates', 'requires verification').",
    "3. Explicitly list contradictory signals (e.g., resolved tickets without reopen) and missing field information.",
    "4. Keep every array item between 10 and 450 characters.",
    "",
    `Cluster: ${JSON.stringify({
      clusterId: cluster.clusterId,
      title: cluster.title,
      department: cluster.department,
      category: cluster.category,
      district: cluster.district,
      complaintCount: cluster.complaintCount,
      recurrenceRate: cluster.recurrenceRate,
      growthRate: cluster.growthRate,
      riskScore: cluster.riskScore,
      riskLevel: cluster.riskLevel,
    })}`,
    "",
    `Grievances (${evidenceBlock.length} records): ${JSON.stringify(evidenceBlock)}`,
  ].join("\n");

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: prompt,
      config: {
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            probableCauses: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            fiveWhys: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            supportingEvidence: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            contradictoryEvidence: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            missingInformation: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            confidence: {
              type: Type.NUMBER,
            },
          },
          required: [
            "probableCauses",
            "fiveWhys",
            "supportingEvidence",
            "contradictoryEvidence",
            "missingInformation",
            "confidence",
          ],
        },
      },
    });

    const rawText = response.text;
    if (!rawText) {
      return buildDeterministicRootCauseFallback(
        cluster,
        grievances,
        "Gemini returned an empty response."
      );
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const fallback = buildDeterministicRootCauseFallback(cluster, grievances);

    const confidenceNum =
      typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(1, Number(parsed.confidence.toFixed(2))))
        : fallback.confidence;

    return {
      probableCauses: clampStringList(parsed.probableCauses, 1, 10, fallback.probableCauses),
      fiveWhys: clampStringList(parsed.fiveWhys, 1, 5, fallback.fiveWhys),
      supportingEvidence: clampStringList(
        parsed.supportingEvidence,
        0,
        20,
        fallback.supportingEvidence
      ),
      contradictoryEvidence: clampStringList(
        parsed.contradictoryEvidence,
        0,
        20,
        fallback.contradictoryEvidence
      ),
      missingInformation: clampStringList(
        parsed.missingInformation,
        0,
        20,
        fallback.missingInformation
      ),
      confidence: confidenceNum,
      generationMode: "gemini_3_1_flash_lite",
      modelUsed: "gemini-3.1-flash-lite",
      disclaimer:
        "AI Hypothesis (Unverified): Generated via Gemini 3.1 Flash Lite from stored grievance evidence. Requires human officer review and approval before preventive interventions.",
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Gemini request failed";
    return buildDeterministicRootCauseFallback(
      cluster,
      grievances,
      `Gemini fallback triggered (${msg.slice(0, 120)}).`
    );
  }
}
