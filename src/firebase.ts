import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
  onAuthStateChanged,
  getAdditionalUserInfo,
  connectAuthEmulator,
} from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer,
  connectFirestoreEmulator,
} from 'firebase/firestore';
import liveFirebaseConfig from '../firebase-applet-config.json';

// Test builds only: VITE_FIREBASE_EMULATOR=<host> points the app at a local Firebase emulator
// (Auth on port 9099, Firestore on 8080) under a "demo-" project, which Firebase guarantees can
// never reach the live project. Normal builds leave it unset and use the live project.
const EMULATOR_HOST = (import.meta.env.VITE_FIREBASE_EMULATOR as string | undefined) || '';
export const isEmulatorBuild = !!import.meta.env.VITE_FIREBASE_EMULATOR;
const firebaseConfig = isEmulatorBuild
  ? { ...liveFirebaseConfig, projectId: 'demo-terit', apiKey: 'demo-api-key', authDomain: 'demo-terit.firebaseapp.com', appId: '1:000000000000:web:0000000000000000' }
  : liveFirebaseConfig;

const app = initializeApp(firebaseConfig);
// Keep Firestore's cache and queued writes in IndexedDB, so stock movements made offline survive
// closing or reloading the app and are sent once the device is back online. Where IndexedDB is
// unavailable (some private windows) Firestore falls back to its in-memory cache.
export const db = initializeFirestore(
  app,
  { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
if (isEmulatorBuild) {
  connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, EMULATOR_HOST, 8080);
}
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  const errStr = error instanceof Error ? error.message : String(error);
  const isOfflineOrUnavailable =
    errStr.includes('unavailable') ||
    errStr.includes('client is offline') ||
    (error as any)?.code === 'unavailable';

  const errInfo: FirestoreErrorInfo = {
    error: errStr,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };

  if (isOfflineOrUnavailable) {
    console.warn('Firestore offline / connection pending. Operating with local cache:', errInfo);
    return;
  }

  console.error('Firestore Error:', JSON.stringify(errInfo));
  // Report instead of throwing: callers fire writes without awaiting them, and a throw
  // here would surface as an unhandled rejection. InventoryContext shows a toast.
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('terit:cloud-error', { detail: errInfo }));
  }
}

// Test connection on boot
export async function testFirestoreConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    } else {
      console.warn('Firestore initial connection status (operating with local cache):', error);
    }
  }
}

// Not called at startup: it cost a network round-trip on every load just to log a message.

export { signInWithPopup, signOut, onAuthStateChanged, getAdditionalUserInfo };
export type { User };
