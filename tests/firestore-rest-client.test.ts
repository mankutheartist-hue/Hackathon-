import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthError } from "@/lib/auth";
import { FirestoreRestClient, FirestoreRestError } from "@/lib/firestore";
import { BaseFirestoreRepository } from "@/repositories";

const PROJECT_ID = "composite-bonito-k53bd";
const DATABASE_ID = "ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349";

describe("Firestore REST client & BaseFirestoreRepository", () => {
  it("forwards the verified user's Firebase ID token and targets the exact database ID", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/testItems/item1`,
          fields: {
            label: { stringValue: "Sample Item" },
            count: { integerValue: "5" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const client = new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const record = await client.getDocument("testItems", "item1", "user-id-token-xyz");
    expect(record?.id).toBe("item1");
    expect(record?.data).toEqual({ label: "Sample Item", count: 5 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe(
      `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/testItems/item1`
    );
    const authHeader = new Headers(calledInit.headers).get("Authorization");
    expect(authHeader).toBe("Bearer user-id-token-xyz");
  });

  it("returns null on 404 NOT_FOUND and throws FirestoreRestError on 403 PERMISSION_DENIED", async () => {
    const notFoundFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 404, status: "NOT_FOUND", message: "Not found" } }),
          { status: 404 }
        )
    );
    const client404 = new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn: notFoundFetch as unknown as typeof fetch,
    });
    expect(await client404.getDocument("testItems", "missing", "tok")).toBeNull();

    const deniedFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 403,
              status: "PERMISSION_DENIED",
              message: "Missing or insufficient permissions.",
            },
          }),
          { status: 403 }
        )
    );
    const client403 = new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn: deniedFetch as unknown as typeof fetch,
    });

    await expect(
      client403.getDocument("testItems", "restricted", "secret-token-value")
    ).rejects.toMatchObject({
      statusCode: 403,
      firestoreStatus: "PERMISSION_DENIED",
    });
  });

  it("rejects missing ID tokens, invalid paths, and batches exceeding 500 writes", async () => {
    const client = new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn: vi.fn() as unknown as typeof fetch,
    });

    await expect(client.getDocument("testItems", "item1", "")).rejects.toBeInstanceOf(
      AuthError
    );

    await expect(
      client.getDocument("__reserved__", "item1", "tok")
    ).rejects.toMatchObject({ code: "INVALID_FIRESTORE_PATH", statusCode: 400 });

    const ops = Array.from({ length: 501 }, (_, i) => ({
      type: "create" as const,
      collectionPath: "items",
      documentId: `id_${i}`,
      data: { i },
    }));
    await expect(client.commitWrites(ops, "tok")).rejects.toMatchObject({
      code: "BATCH_LIMIT_EXCEEDED",
      statusCode: 400,
    });
  });

  it("validates documents through Zod in BaseFirestoreRepository", async () => {
    const ItemSchema = z.object({
      title: z.string().min(1),
      priority: z.number().int().min(1).max(5),
    });

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      return new Response(
        JSON.stringify({
          name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/items/doc1`,
          fields: body.fields,
        }),
        { status: 200 }
      );
    });

    const client = new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const repo = new BaseFirestoreRepository({
      collectionPath: "items",
      schema: ItemSchema,
      client,
    });

    const created = await repo.create(
      "doc1",
      { title: "Check", priority: 2 },
      "user-token"
    );
    expect(created.id).toBe("doc1");
    expect(created.data).toEqual({ title: "Check", priority: 2 });

    await expect(
      repo.create("doc2", { title: "", priority: 99 }, "user-token")
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400,
    });
  });

  it("handles patchDocument updateMask and deleteDocument cleanly", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/items/doc1`,
          fields: { status: { stringValue: "resolved" } },
        }),
        { status: 200 }
      );
    });

    const client = new FirestoreRestClient({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const updated = await client.patchDocument(
      "items",
      "doc1",
      { status: "resolved" },
      "tok"
    );
    expect(updated.data).toEqual({ status: "resolved" });
    const patchUrl = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(patchUrl).toContain("updateMask.fieldPaths=status");
    expect(patchUrl).toContain("currentDocument.exists=true");

    const delRes = await client.deleteDocument("items", "doc1", "tok");
    expect(delRes).toEqual({ deleted: true, path: "items/doc1" });
  });
});
