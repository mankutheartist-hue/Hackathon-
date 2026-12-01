import { z } from "zod";

export const FirestoreIdSchema = z
  .string()
  .trim()
  .min(1, "ID must not be empty")
  .max(128, "ID must be at most 128 characters")
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    "ID may only contain alphanumeric characters, underscores, and hyphens"
  );

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  pageToken: z.string().trim().min(1).max(1024).optional(),
});

export const IsoTimestampSchema = z
  .string()
  .datetime({ offset: true })
  .or(z.string().datetime());

export function boundedTextSchema(min = 1, max = 2000) {
  return z
    .string()
    .trim()
    .min(min, `Must be at least ${min} character(s)`)
    .max(max, `Must be at most ${max} characters`);
}

export type FirestoreId = z.infer<typeof FirestoreIdSchema>;
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;
