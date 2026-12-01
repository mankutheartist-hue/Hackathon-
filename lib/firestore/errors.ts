import { AppError } from "@/lib/validation";

export class FirestoreRestError extends AppError {
  public readonly firestoreStatus: string;

  constructor(
    statusCode: number,
    firestoreStatus: string,
    message: string
  ) {
    super(statusCode, `FIRESTORE_${firestoreStatus}`, message);
    this.name = "FirestoreRestError";
    this.firestoreStatus = firestoreStatus;
  }

  static fromHttpResponse(httpStatus: number, rawBody: string): FirestoreRestError {
    let firestoreStatus = "ERROR";
    let message = `Firestore request failed with status ${httpStatus}.`;

    try {
      const parsed = JSON.parse(rawBody) as {
        error?: { status?: string; message?: string; code?: number };
      };
      if (parsed?.error?.status) {
        firestoreStatus = parsed.error.status;
      }
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      // Non-JSON upstream error body; keep safe generic message
    }

    const mappedHttpStatus =
      httpStatus >= 400 && httpStatus < 600 ? httpStatus : 502;

    return new FirestoreRestError(mappedHttpStatus, firestoreStatus, message);
  }
}
