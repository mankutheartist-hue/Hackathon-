import { z } from "zod";
import { FirestoreRestClient } from "@/lib/firestore";
import { ValidationError } from "@/lib/validation";
import type { FirestoreDocumentRecord, PaginatedResult } from "@/types";

export class BaseFirestoreRepository<TDoc extends Record<string, unknown>> {
  protected readonly collectionPath: string;
  protected readonly schema: z.ZodType<TDoc>;
  protected readonly client: FirestoreRestClient;

  constructor(options: {
    collectionPath: string;
    schema: z.ZodType<TDoc>;
    client?: FirestoreRestClient;
  }) {
    this.collectionPath = options.collectionPath;
    this.schema = options.schema;
    this.client = options.client ?? new FirestoreRestClient();
  }

  protected parseRecord(
    record: FirestoreDocumentRecord<Record<string, unknown>>
  ): FirestoreDocumentRecord<TDoc> {
    const parsed = this.schema.safeParse(record.data);
    if (!parsed.success) {
      throw ValidationError.fromZodError(
        parsed.error,
        `Stored document in '${this.collectionPath}' failed schema validation`
      );
    }
    return {
      ...record,
      data: parsed.data,
    };
  }

  async findById(
    docId: string,
    idToken: string
  ): Promise<FirestoreDocumentRecord<TDoc> | null> {
    const record = await this.client.getDocument<Record<string, unknown>>(
      this.collectionPath,
      docId,
      idToken
    );
    if (!record) return null;
    return this.parseRecord(record);
  }

  async list(
    idToken: string,
    options?: { pageSize?: number; pageToken?: string; orderBy?: string }
  ): Promise<PaginatedResult<FirestoreDocumentRecord<TDoc>>> {
    const result = await this.client.listDocuments<Record<string, unknown>>(
      this.collectionPath,
      idToken,
      options
    );
    return {
      items: result.items.map((item) => this.parseRecord(item)),
      nextPageToken: result.nextPageToken,
    };
  }

  async create(
    docId: string | undefined,
    data: TDoc,
    idToken: string
  ): Promise<FirestoreDocumentRecord<TDoc>> {
    const parsed = this.schema.safeParse(data);
    if (!parsed.success) {
      throw ValidationError.fromZodError(
        parsed.error,
        `Invalid data for '${this.collectionPath}' creation`
      );
    }
    const created = await this.client.createDocument<Record<string, unknown>>(
      this.collectionPath,
      docId,
      parsed.data,
      idToken
    );
    return this.parseRecord(created);
  }

  async update(
    docId: string,
    partialData: Partial<TDoc>,
    idToken: string,
    updateMask?: string[]
  ): Promise<FirestoreDocumentRecord<TDoc>> {
    // Enforce pre-write element-by-element array & field validation on partial updates too
    if (this.schema instanceof z.ZodObject) {
      const partialSchema = this.schema.partial().strict();
      const parsed = partialSchema.safeParse(partialData);
      if (!parsed.success) {
        throw ValidationError.fromZodError(
          parsed.error,
          `Invalid partial update for '${this.collectionPath}'`
        );
      }
    }

    const keys = updateMask ?? Object.keys(partialData);
    const updated = await this.client.patchDocument<Record<string, unknown>>(
      this.collectionPath,
      docId,
      partialData as Record<string, unknown>,
      idToken,
      { updateMask: keys, requireExists: true }
    );
    return this.parseRecord(updated);
  }

  async delete(docId: string, idToken: string): Promise<{ deleted: true; path: string }> {
    return this.client.deleteDocument(this.collectionPath, docId, idToken, {
      requireExists: true,
    });
  }
}
