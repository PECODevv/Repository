# Security Specification — Workspace Configuration Store

## 1. Data Invariants
1. Only a single configuration document (`/workspaceConfig/default`) is permitted.
2. Only verified administrators (`isAdmin()`, bootstrapped with `it.support@practicum.co.th` or `/admins/{uid}`) may create, update, or delete `/workspaceConfig/default`.
3. Only authenticated users with verified emails belonging to `companyDomain` (when configured) may `get` `/workspaceConfig/default`. `list` queries are strictly disabled.
4. No user PII (such as `email`) is stored in `/workspaceConfig/default`.
5. `configuredByUid` must always equal `request.auth.uid`, and `createdAt`/`updatedAt` must equal `request.time` (with `createdAt` immutable on update).
6. `/admins/{adminId}` cannot be written from client SDKs (prevents self-escalation).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated `get` on `/workspaceConfig/default` -> `PERMISSION_DENIED`.
2. Authenticated non-verified email (`email_verified: false`) `get` or `write` -> `PERMISSION_DENIED`.
3. Authenticated user from external domain (e.g. `user@gmail.com` when `companyDomain == 'practicum.co.th'`) `get` -> `PERMISSION_DENIED`.
4. Non-admin employee attempting `create` or `update` on `/workspaceConfig/default` -> `PERMISSION_DENIED`.
5. `list` collection query on `/workspaceConfig` -> `PERMISSION_DENIED`.
6. Shadow field injection (`extraField: true` or `isAdmin: true`) on `create`/`update` -> `PERMISSION_DENIED`.
7. Identity spoofing (`configuredByUid: "another-uid"`) -> `PERMISSION_DENIED`.
8. Client-forged `createdAt` or `updatedAt` timestamp (not `request.time`) -> `PERMISSION_DENIED`.
9. Mutating `createdAt` on `update` -> `PERMISSION_DENIED`.
10. Oversized / malformed `driveFolderId` (e.g. `<script>` or 500-char string) -> `PERMISSION_DENIED`.
11. Writing to `/workspaceConfig/customId` (not `'default'`) or oversized doc ID -> `PERMISSION_DENIED`.
12. Privilege escalation write to `/admins/{myUid}` -> `PERMISSION_DENIED`.
