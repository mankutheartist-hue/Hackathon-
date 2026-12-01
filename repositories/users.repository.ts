import { FirestoreRestClient } from "@/lib/firestore";
import { ValidationError } from "@/lib/validation";
import { UserDocSchema, type UserDoc, type UserRole, type UserStatus } from "@/schemas";
import type { FirestoreDocumentRecord } from "@/types";
import { BaseFirestoreRepository } from "./base.repository";

const UserCreateInputSchema = UserDocSchema.omit({
  createdAt: true,
  updatedAt: true,
}).strict();

const UserUpdateInputSchema = UserDocSchema.pick({
  role: true,
  status: true,
  displayName: true,
  department: true,
})
  .partial()
  .strict();

export class UsersRepository extends BaseFirestoreRepository<UserDoc> {
  constructor(client?: FirestoreRestClient) {
    super({
      collectionPath: "users",
      schema: UserDocSchema,
      client,
    });
  }

  async getProfile(uid: string, idToken: string): Promise<UserDoc | null> {
    const rec = await this.findById(uid, idToken);
    return rec?.data ?? null;
  }

  async createUserProfile(
    input: Omit<UserDoc, "createdAt" | "updatedAt">,
    idToken: string
  ): Promise<FirestoreDocumentRecord<UserDoc>> {
    const parsed = UserCreateInputSchema.safeParse(input);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid user profile payload");
    }

    const created = await this.client.createWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      parsed.data.uid,
      parsed.data,
      ["createdAt", "updatedAt"],
      idToken
    );
    return this.parseRecord(created);
  }

  async updateRoleAndStatus(
    uid: string,
    updates: { role?: UserRole; status?: UserStatus; displayName?: string; department?: string },
    idToken: string
  ): Promise<FirestoreDocumentRecord<UserDoc>> {
    const parsed = UserUpdateInputSchema.safeParse(updates);
    if (!parsed.success) {
      throw ValidationError.fromZodError(parsed.error, "Invalid user update payload");
    }

    await this.client.patchWithServerTimestamps<Record<string, unknown>>(
      this.collectionPath,
      uid,
      parsed.data,
      ["updatedAt"],
      idToken
    );
    const updated = await this.findById(uid, idToken);
    if (!updated) {
      throw new Error(`User '${uid}' disappeared after update.`);
    }
    return updated;
  }
}
