import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  doc,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  ensureFirebaseUserProfile,
  handleFirestoreError,
  OperationType,
  sanitizeDocId,
  truncateField,
} from './firebase';

export interface CloudBatchSummary {
  id: string;
  ownerId: string;
  batchCode: string;
  productName: string;
  productSku: string;
  totalItems: number;
  passCount: number;
  manualReviewCount: number;
  failCount: number;
  avgDifference: number;
  createdAt?: Timestamp | null;
}

export function subscribeBatchSummaries(
  uid: string,
  onData: (items: CloudBatchSummary[]) => void,
  onErr?: (err: Error) => void,
): Unsubscribe {
  const path = `users/${uid}/batchSummaries`;
  const q = query(
    collection(db, 'users', uid, 'batchSummaries'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(20),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CloudBatchSummary[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CloudBatchSummary, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onErr?.(e as Error);
      }
    },
  );
}

export async function recordBatchSummaryToCloud(
  uid: string,
  displayName: string,
  input: {
    batchId: string;
    batchCode: string;
    productName: string;
    productSku: string;
    totalItems: number;
    passCount: number;
    manualReviewCount: number;
    failCount: number;
    avgDifference: number;
  },
): Promise<string> {
  await ensureFirebaseUserProfile(uid, displayName);
  const id = sanitizeDocId(input.batchId || `bat_${Date.now()}`);
  const path = `users/${uid}/batchSummaries/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'batchSummaries', id), {
      ownerId: uid,
      batchCode: truncateField(input.batchCode || 'DV-BATCH', 40) || 'DV-BATCH',
      productName: truncateField(input.productName || 'Batch Product', 120) || 'Batch Product',
      productSku: truncateField(input.productSku || 'CUSTOM-UNIT', 60) || 'CUSTOM-UNIT',
      totalItems: Math.max(1, Math.min(1000, Math.round(input.totalItems))),
      passCount: Math.max(0, Math.min(1000, Math.round(input.passCount))),
      manualReviewCount: Math.max(0, Math.min(1000, Math.round(input.manualReviewCount))),
      failCount: Math.max(0, Math.min(1000, Math.round(input.failCount))),
      avgDifference: Math.max(0, Math.min(100, Number(input.avgDifference.toFixed(2)))),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CloudDetectedProduct {
  id: string;
  ownerId: string;
  productName: string;
  productSku: string;
  category: string;
  lastSource: 'image_single' | 'image_batch' | 'video_upload' | 'live_camera';
  lastVerdict: 'pass' | 'fail' | 'manual_review' | 'conditional' | 'pending';
  lastDefectCount: number;
  inspectionCount: number;
  passCount: number;
  failCount: number;
  lastExpiryStatus: string;
  lastInspectedAt: string;
  updatedAt?: Timestamp | null;
}

export function subscribeDetectedProducts(
  uid: string,
  onData: (items: CloudDetectedProduct[]) => void,
  onErr?: (err: Error) => void,
): Unsubscribe {
  const path = `users/${uid}/detectedProducts`;
  const q = query(
    collection(db, 'users', uid, 'detectedProducts'),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(24),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CloudDetectedProduct[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CloudDetectedProduct, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onErr?.(e as Error);
      }
    },
  );
}

export async function recordDetectedProductToCloud(
  uid: string,
  displayName: string,
  input: {
    id: string;
    name: string;
    sku: string;
    category: string;
    lastSource: 'image_single' | 'image_batch' | 'video_upload' | 'live_camera';
    lastVerdict: 'pass' | 'fail' | 'manual_review' | 'conditional' | 'pending';
    lastDefectCount: number;
    inspectionCount: number;
    passCount: number;
    failCount: number;
    lastExpiryStatus?: string | null;
    lastInspectedAt: string;
  },
): Promise<string> {
  await ensureFirebaseUserProfile(uid, displayName);
  const id = sanitizeDocId(input.id || `dp_${Date.now()}`);
  const path = `users/${uid}/detectedProducts/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'detectedProducts', id), {
      ownerId: uid,
      productName: truncateField(input.name || 'Inspected Product', 120) || 'Inspected Product',
      productSku: truncateField(input.sku || 'CUSTOM-UNIT', 60) || 'CUSTOM-UNIT',
      category: truncateField(input.category || 'Industrial Product', 80) || 'Industrial Product',
      lastSource: input.lastSource,
      lastVerdict: input.lastVerdict,
      lastDefectCount: Math.max(0, Math.min(1000, Math.round(input.lastDefectCount))),
      inspectionCount: Math.max(1, Math.min(100000, Math.round(input.inspectionCount))),
      passCount: Math.max(0, Math.min(100000, Math.round(input.passCount))),
      failCount: Math.max(0, Math.min(100000, Math.round(input.failCount))),
      lastExpiryStatus: truncateField(input.lastExpiryStatus || 'not_applicable', 40),
      lastInspectedAt: truncateField(input.lastInspectedAt || new Date().toISOString(), 40),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

