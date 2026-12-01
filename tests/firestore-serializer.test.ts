import { describe, expect, it } from "vitest";
import {
  FirestoreGeoPointValue,
  FirestoreReferenceValue,
  extractDocumentId,
  fromFirestoreDocument,
  fromFirestoreValue,
  toFirestoreFields,
  toFirestoreValue,
} from "@/lib/firestore";

describe("Firestore REST serialization", () => {
  it("serializes and deserializes scalar, temporal, geo, reference, array, and nested map values", () => {
    const createdAt = new Date("2026-11-30T10:15:00.000Z");
    const input = {
      title: "नर्मदा जल लाइन रिसाव (Leakage)",
      reopenedCount: 3,
      riskScore: 0.84,
      isRepeated: true,
      remarks: null,
      createdAt,
      location: new FirestoreGeoPointValue(23.2599, 77.4126),
      parentRef: new FirestoreReferenceValue(
        "projects/composite-bonito-k53bd/databases/ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349/documents/clusters/c1"
      ),
      tags: ["water", "ward-12"],
      meta: {
        district: "Bhopal",
        emptyList: [],
      },
    };

    const fields = toFirestoreFields(input);
    expect(fields.title).toEqual({ stringValue: "नर्मदा जल लाइन रिसाव (Leakage)" });
    expect(fields.reopenedCount).toEqual({ integerValue: "3" });
    expect(fields.riskScore).toEqual({ doubleValue: 0.84 });
    expect(fields.isRepeated).toEqual({ booleanValue: true });
    expect(fields.remarks).toEqual({ nullValue: null });
    expect(fields.createdAt).toEqual({ timestampValue: "2026-11-30T10:15:00.000Z" });

    const doc = fromFirestoreDocument({
      name: "projects/composite-bonito-k53bd/databases/ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349/documents/grievances/grv_101",
      fields,
      createTime: "2026-11-30T10:15:01Z",
      updateTime: "2026-11-30T10:15:01Z",
    });

    expect(doc.id).toBe("grv_101");
    expect(doc.path).toBe("grievances/grv_101");
    expect(doc.data).toEqual({
      title: "नर्मदा जल लाइन रिसाव (Leakage)",
      reopenedCount: 3,
      riskScore: 0.84,
      isRepeated: true,
      remarks: null,
      createdAt: "2026-11-30T10:15:00.000Z",
      location: { latitude: 23.2599, longitude: 77.4126 },
      parentRef:
        "projects/composite-bonito-k53bd/databases/ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349/documents/clusters/c1",
      tags: ["water", "ward-12"],
      meta: {
        district: "Bhopal",
        emptyList: [],
      },
    });
  });

  it("handles empty arrays, empty maps, and document ID extraction", () => {
    expect(fromFirestoreValue(toFirestoreValue([]))).toEqual([]);
    expect(fromFirestoreValue(toFirestoreValue({}))).toEqual({});
    expect(extractDocumentId("projects/p/databases/d/documents/users/u123")).toBe(
      "u123"
    );
  });
});
