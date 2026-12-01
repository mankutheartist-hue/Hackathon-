import { FirestoreRestClient } from "@/lib/firestore";
import { AppError, ValidationError } from "@/lib/validation";
import {
  ClusterDocSchema,
  type ClusterDoc,
  type ClusterRiskLevel,
  type ClusterStatus,
} from "@/schemas";
import type { FirestoreDocumentRecord, PaginatedResult } from "@/types";
import { BaseFirestoreRepository } from "./base.repository";

const ClusterCreateInputSchema = ClusterDocSchema.omit({
  createdAt: true,
  updatedAt: true,
}).strict();

const ClusterUpdateInputSchema = ClusterDocSchema.pick({
  title: true,
  grievanceIds: true,
  complaintCount: true,
  recurrenceRate: true,
  growthRate: true,
  riskScore: true,
  riskLevel: true,
  status: true,
})
  .partial()
  .strict();

export class ClustersRepository extends BaseFirestoreRepository<ClusterDoc> {
  constructor(client?: FirestoreRestClient) {
    super({
      collectionPath: "clusters",
      schema: ClusterDocSchema,
      client,
    });
  }

  async createCluster(
    input: Omit<ClusterDoc, "createdAt" | "updatedAt">,
    idToken: string
  ): Promise<FirestoreDocumentRecord<ClusterDoc>> {
    // Validates every element of grievanceIds and enforces uniqueness before Firestore write
    const parsed = ClusterCreateInputSchema.safeParse(input);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid cluster creation payload");
    }

    const existing = await this.findById(parsed.data.clusterId, idToken);
    if (existing) {
      throw new AppError(
        409,
        "DUPLICATE_CLUSTER_ID",
        `Cluster '${parsed.data.clusterId}' already exists.`
      );
    }

    const created = await this.client.createWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      parsed.data.clusterId,
      parsed.data,
      ["createdAt", "updatedAt"],
      idToken
    );
    return this.parseRecord(created);
  }

  async updateCluster(
    clusterId: string,
    updates: Partial<{
      title: string;
      grievanceIds: string[];
      complaintCount: number;
      recurrenceRate: number;
      growthRate: number;
      riskScore: number;
      riskLevel: ClusterRiskLevel;
      status: ClusterStatus;
    }>,
    idToken: string
  ): Promise<FirestoreDocumentRecord<ClusterDoc>> {
    // Validates every element of grievanceIds (if present) before writing to Firestore
    const parsed = ClusterUpdateInputSchema.safeParse(updates);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid cluster update payload");
    }

    const existing = await this.findById(clusterId, idToken);
    if (!existing) {
      throw new AppError(404, "CLUSTER_NOT_FOUND", `Cluster '${clusterId}' was not found.`);
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      clusterId,
      parsed.data,
      ["updatedAt"],
      idToken
    );

    const refreshed = await this.findById(clusterId, idToken);
    if (!refreshed) {
      throw new AppError(404, "CLUSTER_NOT_FOUND", "Cluster not found after update.");
    }
    return refreshed;
  }

  async listBounded(
    options: {
      department?: string;
      district?: string;
      riskLevel?: string;
      status?: ClusterStatus;
      limit?: number;
      pageToken?: string;
    },
    idToken: string
  ): Promise<PaginatedResult<FirestoreDocumentRecord<ClusterDoc>>> {
    const limit = Math.min(Math.max(1, options.limit ?? 20), 100);
    const filters: Record<string, unknown>[] = [];

    if (options.status) {
      filters.push({
        fieldFilter: {
          field: { fieldPath: "status" },
          op: "EQUAL",
          value: { stringValue: options.status },
        },
      });
    } else {
      // Required so Firestore's query analyzer can prove allow list (existing().status in [...])
      filters.push({
        fieldFilter: {
          field: { fieldPath: "status" },
          op: "IN",
          value: {
            arrayValue: {
              values: [
                { stringValue: "active" },
                { stringValue: "under_investigation" },
                { stringValue: "mitigating" },
                { stringValue: "resolved" },
              ],
            },
          },
        },
      });
    }

    if (options.department) {
      filters.push({
        fieldFilter: {
          field: { fieldPath: "department" },
          op: "EQUAL",
          value: { stringValue: options.department },
        },
      });
    }
    if (options.district) {
      filters.push({
        fieldFilter: {
          field: { fieldPath: "district" },
          op: "EQUAL",
          value: { stringValue: options.district },
        },
      });
    }
    if (options.riskLevel) {
      filters.push({
        fieldFilter: {
          field: { fieldPath: "riskLevel" },
          op: "EQUAL",
          value: { stringValue: options.riskLevel },
        },
      });
    }

    const rows = await this.client.runQuery<Record<string, unknown>>(
      {
        from: [{ collectionId: this.collectionPath }],
        where:
          filters.length === 1
            ? filters[0]
            : { compositeFilter: { op: "AND", filters } },
        limit,
      },
      idToken
    );

    return { items: rows.map((r) => this.parseRecord(r)) };
  }
}
