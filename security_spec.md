# Kirwa Analytics — Firestore Security Specification

## 1. Data Invariants
1. No school sub-resource (`classes`, `students`, `exams`, `feePayments`, `payroll`, `attendance`, etc.) may be read or written by a user who does not hold an `APPROVED` membership document in `/schools/{schoolId}/members/{request.auth.uid}` (or is the verified bootstrapped admin).
2. A user profile (`/users/{userId}`) and PII-bearing records (`members`, `parents`) are never readable by unrelated authenticated users.
3. A user may only self-register into `/schools/{schoolId}/members/{uid}` as `PENDING` with role `TR` (unless atomically creating a brand-new school where `ownerId == request.auth.uid` and `getAfter` verifies the school creation in the same batch).
4. Document IDs on single-document operations must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
5. `createdAt`, `updatedAt` timestamps must equal `request.time`; `createdAt`, `ownerId`, `schoolId`, and `createdBy` are immutable after creation.
6. Audit logs (`/schools/{schoolId}/auditLogs/{logId}`) are append-only: updates and deletes are denied for non-admins.
7. Payroll records (`/schools/{schoolId}/payroll/{recordId}`) are restricted to managers (`HOE`, `HOS`, `PRINCIPAL`) and `BURSAR`.
8. Unverified email tokens (`email_verified != true`) are rejected on every write operation and admin check.
9. Shadow fields (undeclared keys) are rejected on create via `hasAll` + `hasOnly` and on update via `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Self-Assigned Admin on Join**: User writes `/schools/KIRWA_6344/members/attackerUid` with `{ role: "HOE", status: "APPROVED" }`. Must return `PERMISSION_DENIED`.
2. **Shadow Field Injection on School Create**: User creates `/schools/NEW_SCH` with extra key `isVerified: true`. Must return `PERMISSION_DENIED`.
3. **Unverified Email Spoofing**: Token has `email: "emmanuel.cheborge.2026@gmail.com"` and `email_verified: false` attempting to read another user's `/users/{uid}`. Must return `PERMISSION_DENIED`.
4. **PII Cross-Tenant Read**: Authenticated user from School A calls `get` on `/schools/SCHOOL_B/members/otherUid`. Must return `PERMISSION_DENIED`.
5. **Blanket List Scraping**: Authenticated user calls `list` on `/schools` or `/schoolCodes`. Must return `PERMISSION_DENIED`.
6. **ID Poisoning**: User creates `/schools/SCHOOL_A/students/<150-char string with spaces>`. Must return `PERMISSION_DENIED`.
7. **Owner Reassignment**: User updates `/schools/SCHOOL_A` modifying `ownerId` to another UID. Must return `PERMISSION_DENIED`.
8. **Immutable Timestamp Tampering**: User creates `/schools/SCHOOL_A/auditLogs/log1` with a past client timestamp instead of `request.time`. Must return `PERMISSION_DENIED`.
9. **Audit Log Erasure**: Approved staff tries `delete` or `update` on `/schools/SCHOOL_A/auditLogs/log1`. Must return `PERMISSION_DENIED`.
10. **Payroll Privilege Escalation**: Approved teacher (`TR`) tries `get`/`list`/`create` on `/schools/SCHOOL_A/payroll`. Must return `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: Approved manager updates `/schools/SCHOOL_A` setting `locked: "yes"` (string instead of bool) or `name: <500-char string>`. Must return `PERMISSION_DENIED`.
12. **Pending Member Sub-Resource Access**: User with `status: "PENDING"` in `/schools/SCHOOL_A/members/{uid}` calls `list` on `/schools/SCHOOL_A/students`. Must return `PERMISSION_DENIED`.
