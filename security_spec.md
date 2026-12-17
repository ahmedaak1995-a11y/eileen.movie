# Eilin Platform — Firestore Security Specification (Phase 0)

## Data Invariants
1. **Strict Ownership Isolation**: `/users/{userId}`, `/users/{userId}/favorites/{itemId}`, and `/users/{userId}/history/{itemId}` are readable and writable strictly by the verified authenticated user whose `request.auth.uid == userId`.
2. **Non-Escalatable User Role**: `UserProfile.role` is locked to `'member'` on creation and immutable on update; users cannot self-assign admin status or mutate `/admins/{userId}`.
3. **Immutable Ownership & Creation Timestamps**: `uid`, `ownerId`, `createdBy`, `id`, and `createdAt` must match `request.auth.uid` / document ID / `request.time` on creation and cannot be changed on update.
4. **Validated URL & Numeric Boundaries**: Media URLs (`url`, `poster`, `widePoster`, `seriesUrl`, `photoUrl`) must use `https://` (or `http://`) within strict `maxLength` bounds; playback `progressSeconds` and `durationSeconds` are bounded numbers `[0, 86400]`.
5. **Verified Admin Curation**: `/curated/{pickId}` writes require a verified admin identity (`email_verified == true` and trusted admin lookup or bootstrap email `ahmed.aak.1995@gmail.com`).

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read or write on `/users/u1` or `/users/u1/favorites/fav1`.
2. Cross-user access: `u2` reading or writing `/users/u1/favorites/fav1`.
3. Self-privilege escalation: `u1` creating `/users/u1` with `{ role: "admin" }`.
4. Shadow/ghost field injection: `u1` adding `{ isPremium: true }` to `/users/u1/favorites/fav1`.
5. Identity spoofing: `u1` creating `/users/u1/history/h1` with `{ ownerId: "u2" }`.
6. Unverified email spoofing: token with `email: "ahmed.aak.1995@gmail.com", email_verified: false` writing to `/curated/pick1`.
7. Timestamp spoofing: `u1` setting `createdAt` or `updatedAt` to a past/future literal instead of `request.time`.
8. Oversized ID poisoning: document ID longer than 128 chars or containing invalid symbols (`../`, spaces).
9. Negative or absurd playback progress: `progressSeconds: -10` or `progressSeconds: 9999999` on `/users/u1/history/h1`.
10. Non-HTTP/XSS scheme URL injection: `url: "javascript:alert(1)"` in favorites or curated picks.
11. Immutable field mutation: `u1` updating `createdAt` or `ownerId` on an existing history document.
12. Blanket user list scraping: `u1` issuing `list` query against `/users`.
