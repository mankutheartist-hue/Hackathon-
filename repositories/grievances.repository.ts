import { FirestoreRestClient } from "@/lib/firestore";
import { AppError, ValidationError } from "@/lib/validation";
import {
  GRIEVANCE_STATUS_TRANSITIONS,
  GrievanceDocSchema,
  type GrievanceDoc,
  type GrievanceStatus,
} from "@/schemas";
import type { FirestoreDocumentRecord, PaginatedResult } from "@/types";
import { BaseFirestoreRepository } from "./base.repository";

const GrievanceCreateInputSchema = GrievanceDocSchema.omit({
  createdAt: true,
  updatedAt: true,
}).strict();

const GrievanceUpdateInputSchema = GrievanceDocSchema.pick({
  normalizedDescription: true,
  language: true,
  department: true,
  category: true,
  status: true,
  resolutionRemarks: true,
  citizenFeedback: true,
  reopened: true,
  clusterId: true,
})
  .partial()
  .strict();

export interface GrievanceListFilters {
  department?: string;
  district?: string;
  status?: GrievanceStatus;
  clusterId?: string;
  limit?: number;
  pageToken?: string;
}

export class GrievancesRepository extends BaseFirestoreRepository<GrievanceDoc> {
  constructor(client?: FirestoreRestClient) {
    super({
      collectionPath: "grievances",
      schema: GrievanceDocSchema,
      client,
    });
  }

  async createGrievance(
    input: Omit<GrievanceDoc, "createdAt" | "updatedAt">,
    idToken: string
  ): Promise<FirestoreDocumentRecord<GrievanceDoc>> {
    const parsed = GrievanceCreateInputSchema.safeParse(input);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid grievance creation payload");
    }

    const existing = await this.findById(parsed.data.grievanceId, idToken);
    if (existing) {
      throw new AppError(
        409,
        "DUPLICATE_GRIEVANCE_ID",
        `Grievance '${parsed.data.grievanceId}' already exists.`
      );
    }

    const payload = {
      ...parsed.data,
      submissionDate: new Date(parsed.data.submissionDate),
    };

    const created = await this.client.createWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      parsed.data.grievanceId,
      payload,
      ["createdAt", "updatedAt"],
      idToken
    );
    return this.parseRecord({
      ...created,
      data: {
        ...created.data,
        submissionDate: parsed.data.submissionDate,
      },
    });
  }

  async listFiltered(
    filters: GrievanceListFilters,
    idToken: string
  ): Promise<PaginatedResult<FirestoreDocumentRecord<GrievanceDoc>>> {
    const limit = Math.min(Math.max(1, filters.limit ?? 20), 250);
    const whereFilters: Record<string, unknown>[] = [];

    if (filters.status) {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "status" },
          op: "EQUAL",
          value: { stringValue: filters.status },
        },
      });
    } else {
      // Required so Firestore's query analyzer can prove allow list (existing().status in [...])
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "status" },
          op: "IN",
          value: {
            arrayValue: {
              values: [
                { stringValue: "open" },
                { stringValue: "in_progress" },
                { stringValue: "resolved" },
                { stringValue: "reopened" },
              ],
            },
          },
        },
      });
    }

    if (filters.department) {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "department" },
          op: "EQUAL",
          value: { stringValue: filters.department },
        },
      });
    }
    if (filters.district) {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "district" },
          op: "EQUAL",
          value: { stringValue: filters.district },
        },
      });
    }
    if (filters.clusterId) {
      whereFilters.push({
        fieldFilter: {
          field: { fieldPath: "clusterId" },
          op: "EQUAL",
          value: { stringValue: filters.clusterId },
        },
      });
    }

    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: this.collectionPath }],
      where:
        whereFilters.length === 1
          ? whereFilters[0]
          : { compositeFilter: { op: "AND", filters: whereFilters } },
      limit,
    };

    const items = await this.client.runQuery<Record<string, unknown>>(
      structuredQuery,
      idToken
    );
    return {
      items: items.map((r) => this.parseRecord(r)),
    };
  }

  async updateGrievance(
    grievanceId: string,
    updates: Partial<
      Pick<
        GrievanceDoc,
        | "normalizedDescription"
        | "language"
        | "department"
        | "category"
        | "status"
        | "resolutionRemarks"
        | "citizenFeedback"
        | "reopened"
        | "clusterId"
      >
    >,
    idToken: string
  ): Promise<FirestoreDocumentRecord<GrievanceDoc>> {
    const parsed = GrievanceUpdateInputSchema.safeParse(updates);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid grievance update payload");
    }

    const existing = await this.findById(grievanceId, idToken);
    if (!existing) {
      throw new AppError(
        404,
        "GRIEVANCE_NOT_FOUND",
        `Grievance '${grievanceId}' was not found.`
      );
    }

    if (parsed.data.status) {
      const allowedNext = GRIEVANCE_STATUS_TRANSITIONS[existing.data.status];
      if (!allowedNext.includes(parsed.data.status)) {
        throw new AppError(
          400,
          "INVALID_STATUS_TRANSITION",
          `Cannot transition grievance from '${existing.data.status}' to '${parsed.data.status}'.`
        );
      }
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      grievanceId,
      parsed.data,
      ["updatedAt"],
      idToken
    );

    const refreshed = await this.findById(grievanceId, idToken);
    if (!refreshed) {
      throw new AppError(404, "GRIEVANCE_NOT_FOUND", "Grievance not found after update.");
    }
    return refreshed;
  }
}
