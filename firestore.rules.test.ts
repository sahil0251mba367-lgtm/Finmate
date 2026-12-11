/**
 * FinMate Firestore Security Rules Verification Spec (Dirty Dozen Test Matrix)
 * Validates that every adversarial payload defined in security_spec.md is rejected.
 */

export interface SecurityRuleTestCase {
  id: string;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; emailVerified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_TEST_CASES: SecurityRuleTestCase[] = [
  {
    id: 'DD-01',
    name: 'Cross-user transaction get',
    operation: 'get',
    path: '/users/userA/transactions/tx1',
    auth: { uid: 'userB', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Cross-user transaction list',
    operation: 'list',
    path: '/users/userA/transactions',
    auth: { uid: 'userB', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Identity spoofing via mismatched ownerId',
    operation: 'create',
    path: '/users/userA/transactions/tx1',
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userB', amountPaise: 18000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Shadow field injection (isAdmin)',
    operation: 'create',
    path: '/users/userA',
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Raw SMS leakage field injection',
    operation: 'create',
    path: '/users/userA/transactions/tx1',
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA', rawBody: 'Amt Sent Rs.180...' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Unverified email spoof attempt',
    operation: 'create',
    path: '/users/userA',
    auth: { uid: 'userA', emailVerified: false },
    payload: { ownerId: 'userA', allowancePaise: 1200000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'ID poisoning with oversized doc ID',
    operation: 'create',
    path: `/users/userA/transactions/${'x'.repeat(200)}`,
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA', amountPaise: 1000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Type poisoning on amountPaise',
    operation: 'update',
    path: '/users/userA/transactions/tx1',
    auth: { uid: 'userA', emailVerified: true },
    payload: { amountPaise: '10000' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Client timestamp forgery on createdAt',
    operation: 'create',
    path: '/users/userA/transactions/tx1',
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Immutable ownerId mutation on update',
    operation: 'update',
    path: '/users/userA/transactions/tx1',
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Oversized goal name resource exhaustion',
    operation: 'create',
    path: '/users/userA/goals/goal-1',
    auth: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA', name: 'A'.repeat(200) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'PII cross-user private account access',
    operation: 'get',
    path: '/users/userA/private/account',
    auth: { uid: 'userB', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
];
