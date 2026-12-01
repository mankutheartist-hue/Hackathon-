import type {
  FirestoreDocumentRecord,
  FirestoreGeoPoint,
  FirestoreRestDocument,
  FirestoreValue,
} from "@/types";

export class FirestoreGeoPointValue implements FirestoreGeoPoint {
  constructor(
    public readonly latitude: number,
    public readonly longitude: number
  ) {}
}

export class FirestoreReferenceValue {
  constructor(public readonly path: string) {}
}

export function isIsoTimestampString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
    value
  );
}

export function toFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === "boolean") {
    return { booleanValue: value };
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Cannot serialize non-finite number to Firestore value.");
    }
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (value instanceof FirestoreGeoPointValue) {
    return {
      geoPointValue: {
        latitude: value.latitude,
        longitude: value.longitude,
      },
    };
  }
  if (value instanceof FirestoreReferenceValue) {
    return { referenceValue: value.path };
  }
  if (typeof value === "string") {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value
          .filter((item) => item !== undefined)
          .map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof value === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        fields[key] = toFirestoreValue(val);
      }
    }
    return { mapValue: { fields } };
  }
  throw new Error(`Unsupported value type for Firestore serialization: ${typeof value}`);
}

export function toFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      fields[key] = toFirestoreValue(val);
    }
  }
  return fields;
}

export function fromFirestoreValue(value: FirestoreValue): unknown {
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) {
    const num = Number(value.integerValue);
    return Number.isSafeInteger(num) ? num : value.integerValue;
  }
  if ("doubleValue" in value) return value.doubleValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("stringValue" in value) return value.stringValue;
  if ("bytesValue" in value) return value.bytesValue;
  if ("referenceValue" in value) return value.referenceValue;
  if ("geoPointValue" in value) {
    return {
      latitude: value.geoPointValue.latitude ?? 0,
      longitude: value.geoPointValue.longitude ?? 0,
    };
  }
  if ("arrayValue" in value) {
    const values = value.arrayValue?.values ?? [];
    return values.map((item) => fromFirestoreValue(item));
  }
  if ("mapValue" in value) {
    const fields = value.mapValue?.fields ?? {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function extractDocumentId(documentName: string): string {
  const segments = documentName.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? "";
}

export function extractRelativeDocumentPath(documentName: string): string {
  const marker = "/documents/";
  const idx = documentName.indexOf(marker);
  if (idx === -1) return documentName;
  return documentName.slice(idx + marker.length);
}

export function fromFirestoreDocument<T = Record<string, unknown>>(
  doc: FirestoreRestDocument
): FirestoreDocumentRecord<T> {
  const data: Record<string, unknown> = {};
  if (doc.fields) {
    for (const [key, val] of Object.entries(doc.fields)) {
      data[key] = fromFirestoreValue(val);
    }
  }

  return {
    id: extractDocumentId(doc.name),
    path: extractRelativeDocumentPath(doc.name),
    data: data as T,
    createTime: doc.createTime,
    updateTime: doc.updateTime,
  };
}
