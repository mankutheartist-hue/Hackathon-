export interface FirestoreGeoPoint {
  latitude: number;
  longitude: number;
}

export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { bytesValue: string }
  | { referenceValue: string }
  | { geoPointValue: FirestoreGeoPoint }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export interface FirestoreRestDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export interface FirestoreDocumentRecord<T = Record<string, unknown>> {
  id: string;
  path: string;
  data: T;
  createTime?: string;
  updateTime?: string;
}

export interface FirestoreListResponse {
  documents?: FirestoreRestDocument[];
  nextPageToken?: string;
}

export type FirestoreStructuredQuery = Record<string, unknown>;

export interface FirestoreRunQueryRow {
  document?: FirestoreRestDocument;
  readTime?: string;
  skippedResults?: number;
}

export interface FirestoreWriteOperation {
  type: "create" | "update" | "delete";
  collectionPath: string;
  documentId: string;
  data?: Record<string, unknown>;
  updateMask?: string[];
}
