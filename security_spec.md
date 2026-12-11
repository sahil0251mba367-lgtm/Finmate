# FinMate Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its subcollections (`private`, `transactions`, `overrides`, `goals`, `analytics`) must belong to `request.auth.uid == userId` and carry `ownerId == request.auth.uid`.
2. **Email Verification**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: Email and display name are stored exclusively in `/users/{userId}/private/account`, never readable by other users.
4. **No Raw SMS Storage**: Transactions only accept structured numeric `amountPaise`, bounded `merchant` (`<= 120` chars), bounded enums, and optional `upiRef` (`<= 32` chars) / `accountLast4` (`<= 4` chars). Shadow fields like `rawSms` or `isAdmin` are rejected via `keys().hasOnly(...)`.
5. **Relational Integrity**: Subcollection creates (`transactions`, `overrides`, `goals`, `analytics`, `private`) verify `exists(/databases/$(database)/documents/users/$(userId))`.
6. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on create and remain unchanged on update; `updatedAt` must equal `request.time` on create and update; `ownerId` is immutable.
7. **Path Variable Hardening**: All single-document reads and writes validate `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-User Read**: User B attempts `get(/users/userA/transactions/tx1)`.
2. **Cross-User List**: User B attempts `list(/users/userA/transactions)` without matching `userId`.
3. **Identity Spoofing on Create**: User A writes `/users/userA/transactions/tx1` with `ownerId: "userB"`.
4. **Shadow Field Injection**: User A writes `/users/userA` with extra ghost field `isAdmin: true`.
5. **Raw SMS Leakage Attempt**: User A writes `/users/userA/transactions/tx1` with ghost field `rawBody: "Rs 100..."`.
6. **Unverified Email Spoof**: User with `email_verified: false` attempts to write `/users/userA`.
7. **ID Poisoning**: User A writes `/users/userA/transactions/` with a 200-char or `/` containing ID.
8. **Type Poisoning**: User A updates `amountPaise` to a string `"10000"` instead of `int`.
9. **Client Timestamp Forgery**: User A creates a transaction with `createdAt` set to a past timestamp instead of `request.time`.
10. **Immutable Field Mutation**: User A updates `/users/userA/transactions/tx1` attempting to alter `ownerId` or `createdAt`.
11. **Oversized String DoS**: User A creates a goal with `name` of 500 characters (`> 100` limit).
12. **PII Cross-User Access**: User B attempts `get(/users/userA/private/account)`.
