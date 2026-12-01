import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, type RbacGuardOptions } from "@/lib/auth";
import {
  AppError,
  errorToHttpResponse,
  parseJsonBody,
} from "@/lib/validation";
import {
  AuditLogsRepository,
  GrievancesRepository,
  ImportsRepository,
} from "@/repositories";
import {
  FirestoreIdSchema,
  GrievanceDocSchema,
  GrievanceLanguageSchema,
  GrievanceStatusSchema,
  type GrievanceDoc,
  type ImportJobDoc,
} from "@/schemas";
import type { ApiSuccessResponse } from "@/types";
import {
  detectGrievanceLanguage,
  generateGrievanceId,
  normalizeGrievanceText,
} from "./grievances.service";

const ImportCsvRequestSchema = z
  .object({
    action: z.enum(["preview", "commit"]),
    fileName: z.string().trim().min(1).max(255),
    csvText: z.string().min(1).max(1_500_000),
    importId: FirestoreIdSchema.optional(),
    defaultIsSynthetic: z.boolean().default(false),
  })
  .strict();

const GrievanceCsvCreateSchema = GrievanceDocSchema.omit({
  createdAt: true,
  updatedAt: true,
}).strict();

export type ValidatedCsvRow = Omit<GrievanceDoc, "createdAt" | "updatedAt">;

export interface ParsedCsvImportResult {
  totalRecords: number;
  validRows: ValidatedCsvRow[];
  errors: string[];
}

export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  const input = csvText.replace(/^\uFEFF/, "");

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
    } else if (ch === "\n") {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim().length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pickCell(
  rowObj: Record<string, string>,
  aliases: string[]
): string | undefined {
  for (const alias of aliases) {
    const val = rowObj[normalizeHeaderKey(alias)];
    if (val !== undefined && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function parseDateIsoOrFail(raw?: string): string | null {
  if (!raw) return new Date().toISOString();
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function validateCsvGrievanceRows(
  csvText: string,
  defaultIsSynthetic = false
): ParsedCsvImportResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    return {
      totalRecords: 0,
      validRows: [],
      errors: ["CSV must contain a header row and at least one data row."],
    };
  }

  const headers = matrix[0].map((h) => normalizeHeaderKey(h));
  const dataRows = matrix.slice(1);
  const validRows: ValidatedCsvRow[] = [];
  const errors: string[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < dataRows.length; i += 1) {
    const rowNum = i + 2; // 1-indexed including header
    const cells = dataRows[i];
    const rowObj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      if (headers[c]) {
        rowObj[headers[c]] = (cells[c] ?? "").trim();
      }
    }

    const rawId = pickCell(rowObj, ["grievanceId", "id", "complaintId"]);
    const grievanceId = rawId ?? generateGrievanceId(`IMP-${rowNum}`);

    if (seenIds.has(grievanceId)) {
      errors.push(`Row ${rowNum}: Duplicate grievanceId '${grievanceId}' within CSV.`);
      continue;
    }

    const originalDescription =
      pickCell(rowObj, [
        "originalDescription",
        "description",
        "complaintText",
        "complaint",
      ]) ?? "";

    const rawLang = pickCell(rowObj, ["language", "originalLanguage"]);
    const langParse = rawLang ? GrievanceLanguageSchema.safeParse(rawLang.toLowerCase()) : null;
    const language =
      langParse && langParse.success && langParse.data !== "unknown"
        ? langParse.data
        : detectGrievanceLanguage(originalDescription);

    const normalizedDescription = normalizeGrievanceText(
      originalDescription,
      language,
      pickCell(rowObj, ["normalizedDescription", "summary", "englishSummary"])
    );

    const submissionDate = parseDateIsoOrFail(
      pickCell(rowObj, ["submissionDate", "submittedAt", "date"])
    );
    if (!submissionDate) {
      errors.push(`Row ${rowNum}: Invalid submissionDate format.`);
      continue;
    }

    const rawStatus = (pickCell(rowObj, ["status"]) ?? "open").toLowerCase();
    const statusParse = GrievanceStatusSchema.safeParse(rawStatus);
    if (!statusParse.success) {
      errors.push(
        `Row ${rowNum}: Invalid status '${rawStatus}' (expected open, in_progress, resolved, or reopened).`
      );
      continue;
    }

    const rawReopened = pickCell(rowObj, ["reopened", "reopenedCount"]);
    const reopened = rawReopened !== undefined ? Number(rawReopened) : 0;
    if (!Number.isInteger(reopened) || reopened < 0 || reopened > 100) {
      errors.push(`Row ${rowNum}: Invalid reopened count '${rawReopened ?? ""}'.`);
      continue;
    }

    const rawSynthetic = pickCell(rowObj, ["isSynthetic", "synthetic"]);
    const isSynthetic =
      rawSynthetic !== undefined
        ? ["true", "1", "yes"].includes(rawSynthetic.toLowerCase())
        : defaultIsSynthetic;

    const candidate: ValidatedCsvRow = {
      grievanceId,
      originalDescription,
      normalizedDescription,
      language,
      department: pickCell(rowObj, ["department", "departmentName"]) ?? "",
      category: pickCell(rowObj, ["category", "issueCategory", "serviceCategory"]) ?? "",
      district: pickCell(rowObj, ["district"]) ?? "",
      ward: pickCell(rowObj, ["ward", "location", "wardName"]) ?? "",
      submissionDate,
      status: statusParse.data,
      resolutionRemarks: pickCell(rowObj, ["resolutionRemarks", "remarks"]) ?? null,
      citizenFeedback: pickCell(rowObj, ["citizenFeedback", "feedback"]) ?? null,
      reopened,
      clusterId: pickCell(rowObj, ["clusterId"]) ?? null,
      isSynthetic,
    };

    const parsed = GrievanceCsvCreateSchema.safeParse(candidate);
    if (!parsed.success) {
      const issueSummary = parsed.error.issues
        .map((iss) => `${iss.path.join(".") || "row"}: ${iss.message}`)
        .join("; ");
      errors.push(`Row ${rowNum} (${grievanceId}): ${issueSummary}`.slice(0, 500));
      continue;
    }

    seenIds.add(grievanceId);
    validRows.push(parsed.data);
  }

  return {
    totalRecords: dataRows.length,
    validRows,
    errors: errors.slice(0, 100),
  };
}

export async function handleListImportJobs(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    importsRepository?: ImportsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const repo = options.importsRepository ?? new ImportsRepository();
    const result = await repo.listFiltered({ limit: 30 }, authResult.auth.idToken);
    const jobs = result.items
      .map((item) => item.data)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const payload: ApiSuccessResponse<{ importJobs: ImportJobDoc[] }> = {
      success: true,
      data: { importJobs: jobs },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}

export async function handleImportCsv(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    importsRepository?: ImportsRepository;
    grievancesRepository?: GrievancesRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin", "analyst"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const body = await parseJsonBody(req, ImportCsvRequestSchema, {
      maxBytes: 2 * 1024 * 1024,
    });

    const parsed = validateCsvGrievanceRows(body.csvText, body.defaultIsSynthetic);
    if (parsed.totalRecords === 0) {
      throw new AppError(
        400,
        "EMPTY_CSV_IMPORT",
        parsed.errors[0] ?? "CSV file contains no data rows."
      );
    }

    const importsRepo = options.importsRepository ?? new ImportsRepository();
    const grievancesRepo = options.grievancesRepository ?? new GrievancesRepository();
    const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();

    const importId =
      body.importId ??
      `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    if (body.action === "preview") {
      const job = await importsRepo.createImportJob(
        {
          importId,
          fileName: body.fileName,
          totalRecords: parsed.totalRecords,
          validRecords: parsed.validRows.length,
          rejectedRecords: parsed.totalRecords - parsed.validRows.length,
          status: parsed.validRows.length > 0 ? "previewed" : "failed",
          verificationMode: "caller_reported",
          sampleGrievanceId: null,
          errors: parsed.errors.slice(0, 100),
          createdBy: authResult.auth.user.uid,
        },
        authResult.auth.idToken
      );

      try {
        await auditRepo.recordAction(
          {
            logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            actorUid: authResult.auth.user.uid,
            action: "importJob.preview",
            resourceType: "importJob",
            resourceId: importId,
            metadata: {
              source: "api/imports",
              importId,
              count: parsed.validRows.length,
            },
          },
          authResult.auth.idToken
        );
      } catch {
        // Best-effort caller-reported audit
      }

      const payload: ApiSuccessResponse<{
        importJob: ImportJobDoc;
        previewRows: ValidatedCsvRow[];
        errors: string[];
      }> = {
        success: true,
        data: {
          importJob: job.data,
          previewRows: parsed.validRows.slice(0, 50),
          errors: parsed.errors,
        },
        timestamp: new Date().toISOString(),
      };

      return NextResponse.json(payload, {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      });
    }

    // Commit workflow
    if (parsed.validRows.length === 0) {
      throw new AppError(
        400,
        "NO_VALID_ROWS",
        "No valid rows found in CSV to commit."
      );
    }

    let existingJob = await importsRepo.findById(importId, authResult.auth.idToken);
    if (!existingJob) {
      existingJob = await importsRepo.createImportJob(
        {
          importId,
          fileName: body.fileName,
          totalRecords: parsed.totalRecords,
          validRecords: parsed.validRows.length,
          rejectedRecords: parsed.totalRecords - parsed.validRows.length,
          status: "previewed",
          verificationMode: "caller_reported",
          sampleGrievanceId: null,
          errors: parsed.errors.slice(0, 100),
          createdBy: authResult.auth.user.uid,
        },
        authResult.auth.idToken
      );
    }

    let committedCount = 0;
    let sampleGrievanceId: string | null = null;
    const commitErrors = [...parsed.errors];
    const createdIds: string[] = [];

    for (const row of parsed.validRows) {
      try {
        const created = await grievancesRepo.createGrievance(
          row,
          authResult.auth.idToken
        );
        committedCount += 1;
        createdIds.push(created.data.grievanceId);
        if (!sampleGrievanceId) {
          sampleGrievanceId = created.data.grievanceId;
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to write grievance row.";
        commitErrors.push(`${row.grievanceId}: ${msg}`.slice(0, 500));
      }
    }

    const totalRejected = parsed.totalRecords - committedCount;
    const nextStatus =
      committedCount === 0
        ? "failed"
        : commitErrors.length > parsed.errors.length || totalRejected > existingJob.data.rejectedRecords
          ? "partial_failure_reported"
          : "commit_reported";

    const updatedJob = await importsRepo.updateImportStatus(
      importId,
      {
        status: nextStatus,
        sampleGrievanceId,
        validRecords: committedCount,
        rejectedRecords: totalRejected,
        errors: commitErrors.slice(0, 100),
      },
      authResult.auth.idToken
    );

    try {
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action: "importJob.commit_report",
          resourceType: "importJob",
          resourceId: importId,
          metadata: {
            source: "api/imports",
            importId,
            nextStatus,
            count: committedCount,
          },
        },
        authResult.auth.idToken
      );
    } catch {
      // Best-effort caller-reported audit
    }

    const payload: ApiSuccessResponse<{
      importJob: ImportJobDoc;
      committedCount: number;
      createdGrievanceIds: string[];
      errors: string[];
    }> = {
      success: true,
      data: {
        importJob: updatedJob.data,
        committedCount,
        createdGrievanceIds: createdIds,
        errors: commitErrors.slice(0, 100),
      },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}
