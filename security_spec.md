# Security Specification — FNIG Motor Claims AI Studio

## 1. Data Invariants
1. **Verified Identity Only**: Unauthenticated users and unverified emails (`email_verified != true`) have zero read/write access to any collection.
2. **Claim Ownership & Admin Oversight**:
   - Staff can only create claims stamped with their own `request.auth.uid`, server `request.time`, and initial `status: "saved"`.
   - Staff can only read/list/update/delete their own claims (`resource.data.createdByUid == request.auth.uid`).
   - Only verified admins (`theinhtunaiaung@gmail.com` or UIDs explicitly listed in `/admins/{uid}`) can list/read all users' claims, mark claims as `"reviewed"`, or publish shared Price Database updates to `/priceConfigs/default`.
3. **Terminal State Locking**: Once a claim reaches `status == "reviewed"`, standard staff cannot mutate or delete it; only admins can modify or reopen it.
4. **No PII Blanket Reads & No Base64 Blobs**: Claim documents never store raw photo base64 strings; customer details and creator email inside `/claims/{claimId}` are readable only by the claim creator or an admin.
5. **Bounded Payload Sizes**: All strings, IDs (`<= 128` chars matching `^[a-zA-Z0-9_-]+$`), safety flags (`<= 20`), and line items (`<= 40`) are strictly bounded in Firestore Rules.
6. **Actual Estimate Benchmarks Isolation**: Each `/actualEstimates/{estimateId}` document stores non-PII vehicle repair benchmark rows (`items.size() <= 80`), is strictly stamped with `createdByUid == request.auth.uid` + server `request.time`, and is readable/modifiable/deletable only by its creator or a verified admin.

## 2. Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated List**: `list /claims` with `auth == null`.
2. **Unverified Email Spoof**: `list /claims` with `auth.token.email == "theinhtunaiaung@gmail.com"` and `email_verified == false`.
3. **Identity Spoofing on Create**: `create /claims/c1` by User A with `createdByUid: "userB_uid"`.
4. **Shadow / Ghost Field Injection**: `create /claims/c1` with valid fields plus `isAdminOverride: true`.
5. **Client Timestamp Forgery**: `create /claims/c1` with hardcoded `createdAt` instead of `request.time`.
6. **Self-Assigned Admin Escalation**: Non-admin User A attempting `create /admins/userA` to elevate privileges.
7. **Cross-User Claim Read**: Non-admin User A calling `get /claims/c_userB` or unfiltered `list /claims`.
8. **Reviewed Claim Tampering**: Non-admin User A updating `netTotalMMK` on a claim whose existing `status == "reviewed"`.
9. **Status Shortcutting on Create**: Non-admin User A creating a claim with `status: "reviewed"`.
10. **ID Poisoning**: Creating `/claims/` with a 300-character ID or invalid characters (`../etc`).
11. **Unbounded Array / Resource Exhaustion**: Submitting `lineItems` with 60 entries or > 20 `safetyFlagsEn`.
12. **Unauthorized Price Tampering**: Non-admin staff attempting `set /priceConfigs/default`.
