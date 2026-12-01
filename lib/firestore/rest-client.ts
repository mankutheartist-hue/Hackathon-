import { AuthError } from "@/lib/auth";
import { getFirebaseProjectId, getFirestoreDatabaseId } from "@/lib/firebase";
import { AppError } from "@/lib/validation";
import type {
  FirestoreDocumentRecord,
  FirestoreListResponse,
  FirestoreRestDocument,
  FirestoreRunQueryRow,
  FirestoreStructuredQuery,
  FirestoreWriteOperation,
  PaginatedResult,
} from "@/types";
import { FirestoreRestError } from "./errors";
import { fromFirestoreDocument, toFirestoreFields } from "./serializer";

const FIRESTORE_REST_ORIGIN = "https://firestore.googleapis.com/v1";
const MAX_FIRESTORE_BATCH_SIZE = 500;

export interface FirestoreRestClientOptions {
  projectId?: string;
  databaseId?: string;
  fetchFn?: typeof fetch;
}

function normalizePathSegments(path: string): string {
  const trimmed = path.replace(/^\/+|\/+$/g, "");
  if (!trimmed) {
    throw new AppError(400, "INVALID_FIRESTORE_PATH", "Firestore path must not be empty.");
  }
  const segments = trimmed.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || /^__.*__$/.test(seg)) {
      throw new AppError(
        400,
        "INVALID_FIRESTORE_PATH",
        "Firestore path contains an invalid or reserved segment."
      );
    }
  }
  return segments.map((s) => encodeURIComponent(s)).join("/");
}

function assertIdToken(idToken: string): string {
  if (!idToken || typeof idToken !== "string" || idToken.trim().length === 0) {
    throw new AuthError(
      "EMPTY_TOKEN",
      "A verified user Firebase ID token is required for Firestore operations."
    );
  }
  return idToken;
}

export class FirestoreRestClient {
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly fetchFn: typeof fetch;
  private readonly databaseResourceName: string;
  private readonly documentsBaseUrl: string;

  constructor(options: FirestoreRestClientOptions = {}) {
    this.projectId = options.projectId ?? getFirebaseProjectId();
    this.databaseId = options.databaseId ?? getFirestoreDatabaseId();
    this.fetchFn = options.fetchFn ?? fetch;
    this.databaseResourceName = `projects/${this.projectId}/databases/${this.databaseId}`;
    this.documentsBaseUrl = `${FIRESTORE_REST_ORIGIN}/${this.databaseResourceName}/documents`;
  }

  getDatabaseInfo() {
    return {
      projectId: this.projectId,
      databaseId: this.databaseId,
    };
  }

  private async requestJson<T>(
    url: string,
    idToken: string,
    init: RequestInit = {}
  ): Promise<T> {
    const token = assertIdToken(idToken);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await this.fetchFn(url, {
      ...init,
      headers,
    });

    const rawText = await response.text();
    if (!response.ok) {
      throw FirestoreRestError.fromHttpResponse(response.status, rawText);
    }

    if (!rawText) {
      return {} as T;
    }
    return JSON.parse(rawText) as T;
  }

  async getDocument<T = Record<string, unknown>>(
    collectionPath: string,
    docId: string,
    idToken: string
  ): Promise<FirestoreDocumentRecord<T> | null> {
    const safeCollection = normalizePathSegments(collectionPath);
    const safeDocId = normalizePathSegments(docId);
    const url = `${this.documentsBaseUrl}/${safeCollection}/${safeDocId}`;

    try {
      const doc = await this.requestJson<FirestoreRestDocument>(url, idToken, {
        method: "GET",
      });
      return fromFirestoreDocument<T>(doc);
    } catch (error) {
      if (error instanceof FirestoreRestError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  async listDocuments<T = Record<string, unknown>>(
    collectionPath: string,
    idToken: string,
    options: { pageSize?: number; pageToken?: string; orderBy?: string } = {}
  ): Promise<PaginatedResult<FirestoreDocumentRecord<T>>> {
    const safeCollection = normalizePathSegments(collectionPath);
    const params = new URLSearchParams();
    if (options.pageSize !== undefined) {
      params.set("pageSize", String(Math.min(Math.max(1, options.pageSize), 100)));
    }
    if (options.pageToken) {
      params.set("pageToken", options.pageToken);
    }
    if (options.orderBy) {
      params.set("orderBy", options.orderBy);
    }

    const query = params.toString();
    const url = `${this.documentsBaseUrl}/${safeCollection}${query ? `?${query}` : ""}`;
    const res = await this.requestJson<FirestoreListResponse>(url, idToken, {
      method: "GET",
    });

    return {
      items: (res.documents ?? []).map((d) => fromFirestoreDocument<T>(d)),
      nextPageToken: res.nextPageToken,
    };
  }

  async runQuery<T = Record<string, unknown>>(
    structuredQuery: FirestoreStructuredQuery,
    idToken: string
  ): Promise<FirestoreDocumentRecord<T>[]> {
    const url = `${this.documentsBaseUrl}:runQuery`;
    const rows = await this.requestJson<FirestoreRunQueryRow[]>(url, idToken, {
      method: "POST",
      body: JSON.stringify({ structuredQuery }),
    });

    return rows
      .filter((row): row is Required<Pick<FirestoreRunQueryRow, "document">> => Boolean(row.document))
      .map((row) => fromFirestoreDocument<T>(row.document));
  }

  async createDocument<T = Record<string, unknown>>(
    collectionPath: string,
    docId: string | undefined,
    data: Record<string, unknown>,
    idToken: string
  ): Promise<FirestoreDocumentRecord<T>> {
    const safeCollection = normalizePathSegments(collectionPath);
    const params = new URLSearchParams();
    if (docId) {
      normalizePathSegments(docId);
      params.set("documentId", docId);
    }
    const query = params.toString();
    const url = `${this.documentsBaseUrl}/${safeCollection}${query ? `?${query}` : ""}`;

    const doc = await this.requestJson<FirestoreRestDocument>(url, idToken, {
      method: "POST",
      body: JSON.stringify({ fields: toFirestoreFields(data) }),
    });
    return fromFirestoreDocument<T>(doc);
  }

  async patchDocument<T = Record<string, unknown>>(
    collectionPath: string,
    docId: string,
    data: Record<string, unknown>,
    idToken: string,
    options: { updateMask?: string[]; requireExists?: boolean } = {}
  ): Promise<FirestoreDocumentRecord<T>> {
    const safeCollection = normalizePathSegments(collectionPath);
    const safeDocId = normalizePathSegments(docId);

    const fieldPaths = options.updateMask ?? Object.keys(data);
    if (fieldPaths.length === 0) {
      throw new AppError(
        400,
        "EMPTY_UPDATE_MASK",
        "Update operation must specify at least one field."
      );
    }

    const params = new URLSearchParams();
    for (const field of fieldPaths) {
      params.append("updateMask.fieldPaths", field);
    }
    if (options.requireExists !== false) {
      params.set("currentDocument.exists", "true");
    }

    const url = `${this.documentsBaseUrl}/${safeCollection}/${safeDocId}?${params.toString()}`;
    const doc = await this.requestJson<FirestoreRestDocument>(url, idToken, {
      method: "PATCH",
      body: JSON.stringify({ fields: toFirestoreFields(data) }),
    });
    return fromFirestoreDocument<T>(doc);
  }

  async deleteDocument(
    collectionPath: string,
    docId: string,
    idToken: string,
    options: { requireExists?: boolean } = {}
  ): Promise<{ deleted: true; path: string }> {
    const safeCollection = normalizePathSegments(collectionPath);
    const safeDocId = normalizePathSegments(docId);
    const params = new URLSearchParams();
    if (options.requireExists) {
      params.set("currentDocument.exists", "true");
    }
    const query = params.toString();
    const url = `${this.documentsBaseUrl}/${safeCollection}/${safeDocId}${query ? `?${query}` : ""}`;

    await this.requestJson<Record<string, never>>(url, idToken, {
      method: "DELETE",
    });

    return { deleted: true, path: `${collectionPath}/${docId}` };
  }

  async commitWrites(
    operations: FirestoreWriteOperation[],
    idToken: string
  ): Promise<{ writeCount: number }> {
    if (operations.length === 0) {
      return { writeCount: 0 };
    }
    if (operations.length > MAX_FIRESTORE_BATCH_SIZE) {
      throw new AppError(
        400,
        "BATCH_LIMIT_EXCEEDED",
        `Firestore batch commit supports at most ${MAX_FIRESTORE_BATCH_SIZE} operations.`
      );
    }

    const writes = operations.map((op) => {
      const safeCollection = normalizePathSegments(op.collectionPath);
      const safeDocId = normalizePathSegments(op.documentId);
      const name = `${this.databaseResourceName}/documents/${safeCollection}/${safeDocId}`;

      if (op.type === "delete") {
        return { delete: name };
      }

      const data = op.data ?? {};
      if (op.type === "create") {
        return {
          update: {
            name,
            fields: toFirestoreFields(data),
          },
          currentDocument: { exists: false },
        };
      }

      const maskFields = op.updateMask ?? Object.keys(data);
      return {
        update: {
          name,
          fields: toFirestoreFields(data),
        },
        updateMask: { fieldPaths: maskFields },
        currentDocument: { exists: true },
      };
    });

    const url = `${this.documentsBaseUrl}:commit`;
    await this.requestJson<unknown>(url, idToken, {
      method: "POST",
      body: JSON.stringify({ writes }),
    });

    return { writeCount: operations.length };
  }

  async createWithServerTimestamps<T = Record<string, unknown>>(
    collectionPath: string,
    docId: string,
    data: Record<string, unknown>,
    serverTimestampFields: string[],
    idToken: string
  ): Promise<FirestoreDocumentRecord<T>> {
    const safeCollection = normalizePathSegments(collectionPath);
    const safeDocId = normalizePathSegments(docId);
    const name = `${this.databaseResourceName}/documents/${safeCollection}/${safeDocId}`;

    const cleanData: Record<string, unknown> = { ...data };
    for (const field of serverTimestampFields) {
      delete cleanData[field];
    }

    const writePayload = {
      writes: [
        {
          update: {
            name,
            fields: toFirestoreFields(cleanData),
          },
          updateTransforms: serverTimestampFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: "REQUEST_TIME",
          })),
          currentDocument: { exists: false },
        },
      ],
    };

    const url = `${this.documentsBaseUrl}:commit`;
    const commitRes = await this.requestJson<{
      commitTime?: string;
      writeResults?: Array<{ updateTime?: string }>;
    }>(url, idToken, {
      method: "POST",
      body: JSON.stringify(writePayload),
    });

    const commitTime =
      commitRes.writeResults?.[0]?.updateTime ??
      commitRes.commitTime ??
      new Date().toISOString();

    const hydrated: Record<string, unknown> = { ...cleanData };
    for (const field of serverTimestampFields) {
      hydrated[field] = commitTime;
    }

    return {
      id: docId,
      path: `${collectionPath}/${docId}`,
      data: hydrated as T,
      createTime: commitTime,
      updateTime: commitTime,
    };
  }

  async patchWithServerTimestamps<T = Record<string, unknown>>(
    collectionPath: string,
    docId: string,
    data: Record<string, unknown>,
    serverTimestampFields: string[],
    idToken: string,
    updateMask?: string[]
  ): Promise<FirestoreDocumentRecord<T>> {
    const safeCollection = normalizePathSegments(collectionPath);
    const safeDocId = normalizePathSegments(docId);
    const name = `${this.databaseResourceName}/documents/${safeCollection}/${safeDocId}`;

    const cleanData: Record<string, unknown> = { ...data };
    for (const field of serverTimestampFields) {
      delete cleanData[field];
    }

    const maskFields = updateMask ?? Object.keys(cleanData);
    if (maskFields.length === 0 && serverTimestampFields.length === 0) {
      throw new AppError(
        400,
        "EMPTY_UPDATE_MASK",
        "Update operation must specify at least one field."
      );
    }

    const writePayload = {
      writes: [
        {
          update: {
            name,
            fields: toFirestoreFields(cleanData),
          },
          updateMask: { fieldPaths: maskFields },
          updateTransforms: serverTimestampFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: "REQUEST_TIME",
          })),
          currentDocument: { exists: true },
        },
      ],
    };

    const url = `${this.documentsBaseUrl}:commit`;
    const commitRes = await this.requestJson<{
      commitTime?: string;
      writeResults?: Array<{ updateTime?: string }>;
    }>(url, idToken, {
      method: "POST",
      body: JSON.stringify(writePayload),
    });

    const commitTime =
      commitRes.writeResults?.[0]?.updateTime ??
      commitRes.commitTime ??
      new Date().toISOString();

    const hydrated: Record<string, unknown> = { ...cleanData };
    for (const field of serverTimestampFields) {
      hydrated[field] = commitTime;
    }

    return {
      id: docId,
      path: `${collectionPath}/${docId}`,
      data: hydrated as T,
      updateTime: commitTime,
    };
  }
}

export function createFirestoreRestClient(
  options: FirestoreRestClientOptions = {}
): FirestoreRestClient {
  return new FirestoreRestClient(options);
}
