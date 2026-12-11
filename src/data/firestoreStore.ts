import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { parseBankSms } from '../engine/smsParser';
import {
  AnalyticsEvent,
  AnalyticsEventName,
  SavingsGoal,
  SpendCategory,
  TransactionDirection,
  TransactionRecord,
  UserSettings,
} from '../engine/types';
import { db, handleFirestoreError, OperationType } from '../firebase';

export const DEFAULT_USER_SETTINGS: UserSettings = {
  allowancePaise: 1200000,
  allowanceDay: 1,
  fixedCommitmentsPaise: 300000,
  onboardingCompleted: false,
  smsPermissionState: 'unset',
  onboardingVariant: 'A',
};

export function toValidDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `id_${Date.now()}`;
}

function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function buildMetaSummary(meta?: Record<string, string | number | boolean>): string | undefined {
  if (!meta) return undefined;
  const serialized = JSON.stringify(meta);
  return serialized.slice(0, 160);
}

/**
 * Ensures the signed-in user has an initialized workspace in Firestore.
 * Guarded by checking existence of /users/{uid}; runs at most once per new account (<= 10 docs).
 */
export async function ensureUserWorkspace(user: User): Promise<void> {
  const uid = user.uid;
  const userDocPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userDocPath);
  }

  if (existingSnap.exists()) {
    // Refresh private account metadata if needed without overwriting createdAt
    const privateRef = doc(db, 'users', uid, 'private', 'account');
    try {
      const privSnap = await getDoc(privateRef);
      const email = clampString(user.email || `${uid}@finmate.app`, 254);
      const displayName = clampString(user.displayName || 'FinMate Student', 120);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          ownerId: uid,
          email,
          displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/account`);
    }
    return;
  }

  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  const variant: 'A' | 'B' = Math.random() < 0.5 ? 'A' : 'B';

  try {
    await setDoc(userRef, {
      ownerId: uid,
      allowancePaise: 1200000,
      allowanceDay: 1,
      fixedCommitmentsPaise: 300000,
      onboardingCompleted: false,
      smsPermissionState: 'unset',
      onboardingVariant: variant,
      darkMode: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userDocPath);
  }

  const batch = writeBatch(db);

  batch.set(doc(db, 'users', uid, 'private', 'account'), {
    ownerId: uid,
    email: clampString(user.email || `${uid}@finmate.app`, 254),
    displayName: clampString(user.displayName || 'FinMate Student', 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const seedSms: { sender: string; body: string; offsetMs: number }[] = [
    {
      sender: 'AD-HDFCBK',
      body: 'Amt Sent Rs.180.00 From HDFC Bank A/C *4821 To Swiggy On 18-11 Ref 432319847120.',
      offsetMs: -2 * hour,
    },
    {
      sender: 'AX-SBIINB',
      body: 'Dear UPI user A/C X9012 debited by 45.00 on date 18Nov26 trf to CHAI POINT Refno 632189451023.',
      offsetMs: -4 * hour,
    },
    {
      sender: 'VM-ICICIB',
      body: 'ICICI Bank Acct XX7712 debited for Rs 149.00 on 18-Nov-26; UBER INDIA SYSTEMS credited. UPI:632310293847.',
      offsetMs: -1 * day,
    },
    {
      sender: 'BX-BOBTXN',
      body: 'Rs.499.00 debited from A/c ...6209 on 17-11-26 at Udemy India. Info: UPI/632399887766.',
      offsetMs: -2 * day,
    },
    {
      sender: 'AD-HDFCBK',
      body: 'Alert: Transaction on HDFC A/C *4821 at Ola Cabs Ref 632358585858. Check statement.',
      offsetMs: -3 * hour,
    },
  ];

  seedSms.forEach((item, idx) => {
    const parsed = parseBankSms({
      sender: item.sender,
      body: item.body,
      receivedAtMs: now + item.offsetMs,
    });
    if (parsed.status === 'parsed') {
      const tx = parsed.transaction;
      const txRef = doc(db, 'users', uid, 'transactions', `seed_${idx + 1}`);
      const payload: Record<string, unknown> = {
        ownerId: uid,
        amountPaise: Math.round(tx.amountPaise),
        direction: tx.direction,
        mode: tx.mode,
        merchant: clampString(tx.merchant, 120),
        merchantKey: clampString(tx.merchantKey, 120),
        category: tx.category,
        categorySource: tx.categorySource,
        timestamp: Math.round(tx.timestamp),
        needsReview: tx.needsReview,
        source: tx.source,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (tx.upiRef) payload.upiRef = clampString(tx.upiRef, 32);
      if (tx.accountLast4) payload.accountLast4 = clampString(tx.accountLast4, 4);
      batch.set(txRef, payload);
    }
  });

  batch.set(doc(db, 'users', uid, 'goals', 'goal-1'), {
    ownerId: uid,
    name: 'College Fest & Headphones',
    targetPaise: 500000,
    targetDateIso: '2027-02-15',
    savedPaise: 200000,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'analytics', 'ev_install'), {
    ownerId: uid,
    event: 'app_installed',
    variant,
    timestamp: now,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userDocPath);
  }
}

export function subscribeUserWorkspace(
  uid: string,
  callbacks: {
    onProfile: (settings: UserSettings, darkMode: boolean) => void;
    onTransactions: (transactions: TransactionRecord[]) => void;
    onOverrides: (overrides: Record<string, SpendCategory>) => void;
    onGoal: (goal: SavingsGoal | null) => void;
    onAnalytics: (events: AnalyticsEvent[]) => void;
  }
): () => void {
  const userPath = `users/${uid}`;
  const unsubUser = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      callbacks.onProfile(
        {
          allowancePaise: Number(d.allowancePaise ?? 1200000),
          allowanceDay: Number(d.allowanceDay ?? 1),
          fixedCommitmentsPaise: Number(d.fixedCommitmentsPaise ?? 0),
          onboardingCompleted: Boolean(d.onboardingCompleted),
          smsPermissionState: (d.smsPermissionState as UserSettings['smsPermissionState']) ?? 'unset',
          onboardingVariant: (d.onboardingVariant as 'A' | 'B') ?? 'A',
          referralCode: typeof d.referralCode === 'string' ? d.referralCode : undefined,
        },
        Boolean(d.darkMode)
      );
    },
    (error) => handleFirestoreError(error, OperationType.GET, userPath)
  );

  const txPath = `users/${uid}/transactions`;
  const txQuery = query(
    collection(db, txPath),
    where('ownerId', '==', uid),
    limit(100)
  );
  const unsubTx = onSnapshot(
    txQuery,
    (snap) => {
      const list: TransactionRecord[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            amountPaise: Number(d.amountPaise ?? 0),
            direction: d.direction as TransactionRecord['direction'],
            mode: d.mode as TransactionRecord['mode'],
            merchant: String(d.merchant ?? ''),
            merchantKey: String(d.merchantKey ?? ''),
            category: d.category as SpendCategory,
            categorySource: d.categorySource as TransactionRecord['categorySource'],
            timestamp: Number(d.timestamp ?? Date.now()),
            upiRef: typeof d.upiRef === 'string' ? d.upiRef : undefined,
            accountLast4: typeof d.accountLast4 === 'string' ? d.accountLast4 : undefined,
            needsReview: Boolean(d.needsReview),
            source: (d.source as TransactionRecord['source']) ?? 'manual',
          };
        })
        .sort((a, b) => b.timestamp - a.timestamp);
      callbacks.onTransactions(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, txPath)
  );

  const ovPath = `users/${uid}/overrides`;
  const ovQuery = query(collection(db, ovPath), where('ownerId', '==', uid), limit(100));
  const unsubOv = onSnapshot(
    ovQuery,
    (snap) => {
      const map: Record<string, SpendCategory> = {};
      snap.docs.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.merchantKey === 'string' && typeof d.category === 'string') {
          map[d.merchantKey] = d.category as SpendCategory;
        }
      });
      callbacks.onOverrides(map);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, ovPath)
  );

  const goalPath = `users/${uid}/goals`;
  const goalQuery = query(collection(db, goalPath), where('ownerId', '==', uid), limit(5));
  const unsubGoal = onSnapshot(
    goalQuery,
    (snap) => {
      const first = snap.docs[0];
      if (!first) {
        callbacks.onGoal(null);
        return;
      }
      const d = first.data();
      callbacks.onGoal({
        id: first.id,
        name: String(d.name ?? ''),
        targetPaise: Number(d.targetPaise ?? 0),
        targetDateIso: String(d.targetDateIso ?? '2027-02-15'),
        savedPaise: Number(d.savedPaise ?? 0),
      });
    },
    (error) => handleFirestoreError(error, OperationType.LIST, goalPath)
  );

  const analyticsPath = `users/${uid}/analytics`;
  const analyticsQuery = query(
    collection(db, analyticsPath),
    where('ownerId', '==', uid),
    limit(100)
  );
  const unsubAnalytics = onSnapshot(
    analyticsQuery,
    (snap) => {
      const list: AnalyticsEvent[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          let meta: Record<string, string | number | boolean> | undefined;
          if (typeof d.metaSummary === 'string') {
            try {
              meta = JSON.parse(d.metaSummary) as Record<string, string | number | boolean>;
            } catch {
              meta = undefined;
            }
          }
          return {
            id: docSnap.id,
            event: d.event as AnalyticsEventName,
            variant: (d.variant as 'A' | 'B') ?? 'A',
            timestamp: Number(d.timestamp ?? Date.now()),
            meta,
          };
        })
        .sort((a, b) => b.timestamp - a.timestamp);
      callbacks.onAnalytics(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, analyticsPath)
  );

  return () => {
    unsubUser();
    unsubTx();
    unsubOv();
    unsubGoal();
    unsubAnalytics();
  };
}

export async function updateProfileOnboarding(
  uid: string,
  updated: {
    allowancePaise: number;
    allowanceDay: number;
    fixedCommitmentsPaise: number;
    referralCode?: string;
    smsGranted: boolean;
    variant: 'A' | 'B';
  }
): Promise<void> {
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = {
    allowancePaise: Math.max(0, Math.min(1000000000, Math.round(updated.allowancePaise))),
    allowanceDay: Math.max(1, Math.min(31, Math.round(updated.allowanceDay))),
    fixedCommitmentsPaise: Math.max(
      0,
      Math.min(1000000000, Math.round(updated.fixedCommitmentsPaise))
    ),
    onboardingCompleted: true,
    smsPermissionState: updated.smsGranted ? 'granted' : 'denied',
    onboardingVariant: updated.variant,
    updatedAt: serverTimestamp(),
  };
  if (updated.referralCode && /^[A-Z0-9]{4,8}$/.test(updated.referralCode)) {
    payload.referralCode = updated.referralCode;
  }
  try {
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setDarkModePreference(uid: string, darkMode: boolean): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      darkMode,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createTransactionInFirestore(
  uid: string,
  tx: Omit<TransactionRecord, 'id'>
): Promise<string> {
  const docId = toValidDocId(`${tx.source}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const path = `users/${uid}/transactions/${docId}`;
  const payload: Record<string, unknown> = {
    ownerId: uid,
    amountPaise: Math.max(0, Math.min(1000000000, Math.round(tx.amountPaise))),
    direction: tx.direction,
    mode: tx.mode,
    merchant: clampString(tx.merchant || 'Unknown Merchant', 120),
    merchantKey: clampString(tx.merchantKey, 120),
    category: tx.category,
    categorySource: tx.categorySource,
    timestamp: Math.round(tx.timestamp),
    needsReview: tx.needsReview,
    source: tx.source,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (tx.upiRef) payload.upiRef = clampString(tx.upiRef, 32);
  if (tx.accountLast4) payload.accountLast4 = clampString(tx.accountLast4, 4);

  try {
    await setDoc(doc(db, 'users', uid, 'transactions', docId), payload);
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveCategoryAndOverride(
  uid: string,
  matchingTransactionIds: string[],
  merchantKey: string,
  newCategory: SpendCategory,
  existingOverrides: Record<string, SpendCategory>
): Promise<void> {
  const batch = writeBatch(db);
  for (const txId of matchingTransactionIds) {
    batch.update(doc(db, 'users', uid, 'transactions', txId), {
      category: newCategory,
      categorySource: 'user',
      updatedAt: serverTimestamp(),
    });
  }

  if (merchantKey.trim().length > 0) {
    const ovId = toValidDocId(merchantKey);
    const ovRef = doc(db, 'users', uid, 'overrides', ovId);
    if (existingOverrides[merchantKey]) {
      batch.update(ovRef, {
        category: newCategory,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ovRef, {
        ownerId: uid,
        merchantKey: clampString(merchantKey, 120),
        category: newCategory,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/transactions`);
  }
}

export async function resolveTransactionReviewInFirestore(
  uid: string,
  txId: string,
  amountPaise: number,
  direction: TransactionDirection
): Promise<void> {
  const path = `users/${uid}/transactions/${txId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'transactions', txId), {
      amountPaise: Math.max(0, Math.min(1000000000, Math.round(amountPaise))),
      direction,
      needsReview: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveGoalInFirestore(
  uid: string,
  goal: SavingsGoal,
  existsAlready: boolean
): Promise<void> {
  const goalId = toValidDocId(goal.id || 'goal-1');
  const path = `users/${uid}/goals/${goalId}`;
  const ref = doc(db, 'users', uid, 'goals', goalId);
  try {
    if (existsAlready) {
      await updateDoc(ref, {
        name: clampString(goal.name, 100),
        targetPaise: Math.max(100, Math.min(1000000000, Math.round(goal.targetPaise))),
        targetDateIso: goal.targetDateIso,
        savedPaise: Math.max(0, Math.min(1000000000, Math.round(goal.savedPaise))),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        name: clampString(goal.name, 100),
        targetPaise: Math.max(100, Math.min(1000000000, Math.round(goal.targetPaise))),
        targetDateIso: goal.targetDateIso,
        savedPaise: Math.max(0, Math.min(1000000000, Math.round(goal.savedPaise))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existsAlready ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function addGoalContributionInFirestore(
  uid: string,
  goalId: string,
  nextSavedPaise: number
): Promise<void> {
  const safeGoalId = toValidDocId(goalId || 'goal-1');
  const path = `users/${uid}/goals/${safeGoalId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'goals', safeGoalId), {
      savedPaise: Math.max(0, Math.min(1000000000, Math.round(nextSavedPaise))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeGoalInFirestore(uid: string, goalId: string): Promise<void> {
  const safeGoalId = toValidDocId(goalId || 'goal-1');
  const path = `users/${uid}/goals/${safeGoalId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'goals', safeGoalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function logAnalyticsEventInFirestore(
  uid: string,
  event: AnalyticsEventName,
  variant: 'A' | 'B',
  meta?: Record<string, string | number | boolean>
): Promise<void> {
  const docId = toValidDocId(`ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const path = `users/${uid}/analytics/${docId}`;
  const payload: Record<string, unknown> = {
    ownerId: uid,
    event,
    variant,
    timestamp: Date.now(),
    createdAt: serverTimestamp(),
  };
  const metaSummary = buildMetaSummary(meta);
  if (metaSummary) payload.metaSummary = metaSummary;

  try {
    await setDoc(doc(db, 'users', uid, 'analytics', docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
