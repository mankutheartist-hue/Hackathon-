# GRIP Security Specification (`security_spec.md`)

**Target Project**: `composite-bonito-k53bd`
**Target Database**: `ai-studio-78b7ab4b-0117-479f-90d5-e6df0a79f349` (Cloud Firestore Enterprise Edition, Native/Rules mode)
**Authentication**: Firebase Authentication (`email_verified == true` enforced on all active reads/writes)

---

## 1. Architecture & Trust-Boundary Reality (Starter Tier)

Because the AI Studio Starter Tier sandbox lacks IAM permissions for `firebase-admin` Firestore operations, all Next.js backend routes forward the authenticated user's Firebase ID token (`Authorization: Bearer <idToken>`) to the Firestore REST API. Consequently, **Firestore Security Rules evaluate every server-routed write under `request.auth.uid` — identical to a direct Web SDK/REST call by that user**.

This imposes hard boundaries that the data model reflects explicitly:

1. **Audit Logs (`trustLevel: 'caller_reported'`)**: Rules forbid setting `trustLevel: 'system_verified'` (which would require privileged Admin SDK credentials unavailable in Starter Tier). Even atomic `:commit` batches run under the caller's ID token and cannot prevent an authorized user from crafting a direct Firestore batch.
2. **Import Jobs (`status: 'commit_reported'`, `verificationMode: 'caller_reported'`)**: Because Firestore Rules cap document lookups at 10 per evaluation and cannot iterate over 500 imported CSV rows, Rules cannot prove that all `validRecords` were written to `/grievances`. The status model explicitly marks completed imports as `commit_reported` (with a required `sampleGrievanceId` `exists()` check) rather than claiming verified full-batch import proof.
3. **Array Element Validation Split**: Firestore Rules validate array length bounds and element `[0]` (`isValidId(arr[0])` / string bounds); complete element-by-element + uniqueness validation across all indices `[0..N-1]` is enforced in Zod schemas and repository methods for API-routed operations, while direct client Firestore writes are governed solely by Firestore Rules.

---

## 2. Data Invariants

1. **Zero-Trust Default Deny**: `match /{document=**} { allow read, write: if false; }` is the first rule block.
2. **Active DB-Backed RBAC**: Roles (`admin`, `analyst`, `officer`, `viewer`) and status (`active`, `suspended`, `pending`) live in `/users/{uid}`. Suspended or pending users fail `isActiveUser()`.
3. **No Self-Privilege Escalation**: Self-registration on `/users/{uid}` is locked to `role == 'viewer'`, `status == 'pending'`, `email == request.auth.token.email`. Non-admin self-updates fail if `suspended` and only permit `displayName` and `updatedAt`. Admins cannot self-demote or self-suspend.
4. **Intervention Referential Integrity & Active Officer Validation**:
   - On creation, `/clusters/{clusterId}` must exist with `status != 'resolved'` and `department == intervention.department`.
   - On creation, `/rootCauseReports/{rootCauseReportId}` must exist with `clusterId == intervention.clusterId` and `validationStatus == 'approved'`.
   - On BOTH creation and `assignedOfficer` reassignment, `isValidActiveOfficer()` requires `/users/{assignedOfficer}` to exist with `role == 'officer'` and `status == 'active'`.
5. **Separated Intervention Completion vs. Effectiveness Review**:
   - Officers (`isOfficer()`) can only read/query `assignedOfficer == request.auth.uid` and only advance `approved -> in_progress -> completed` (`completedBy == request.auth.uid`, `completedAt == request.time`). Officers cannot touch effectiveness metrics.
   - Analysts/Admins advance `completed -> verified_effective` ONLY with `assignedOfficer != request.auth.uid` (unless `admin`), `measurementSource == 'caller_reported'`, `baselineRecurrence > 0`, `postInterventionRecurrence < baselineRecurrence` (strict decrease), `verificationWindowDays in 7..365`, `verificationEvidenceIds.size() >= 1` (with `verificationEvidenceIds[0]` verified in Rules to exist in `/grievances` for `existing().clusterId`; all indices `[0..N-1]` checked in `InterventionsRepository`), `effectivenessSummary` (`10..1000` chars), `effectivenessVerifiedBy == request.auth.uid`, and `effectivenessVerifiedAt == request.time`.
6. **Root-Cause Validation Integrity**: Authors (`createdBy`) cannot self-approve (`approved` blocked unless `admin`); `approved` reports are locked for non-admins; `rejected` reports can only transition back to `pending_review`.

---

## 3. Verification Status

- Verified via `@firebase/eslint-plugin-security-rules`, `npx tsc --noEmit`, and `npx vitest run` (Zod, repository, RBAC/auth, frontend service, and static rule policy specs).
- Live Firebase Emulator execution (`@firebase/rules-unit-testing`) remains **BLOCKED** in this container (`java: not found`).
- Live Firestore `/firestore.rules` remains default-deny (`allow read, write: if false;`) until explicitly approved for deployment.
