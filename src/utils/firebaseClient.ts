import { deleteApp, FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  Firestore,
  getDocs,
  getFirestore,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import {
  CloudUserInfo,
  CustomerProfile,
  FirebaseConfigData,
  PosTransaction,
} from '../types/studio';

const CONFIG_STORAGE_KEY = 'abirstudio_firebase_config_v1';

let activeApp: FirebaseApp | null = null;
let activeAuth: Auth | null = null;
let activeDb: Firestore | null = null;

export function loadStoredFirebaseConfig(): FirebaseConfigData | null {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.apiKey && parsed?.projectId) return parsed;
  } catch {
    // ignore invalid JSON
  }
  return null;
}

export function saveFirebaseConfig(config: FirebaseConfigData | null): void {
  try {
    if (!config) {
      localStorage.removeItem(CONFIG_STORAGE_KEY);
    } else {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // ignore
  }
}

export async function initFirebaseFromConfig(
  config: FirebaseConfigData
): Promise<{ auth: Auth; db: Firestore }> {
  // Clean up prior instance if reconfiguring
  for (const app of getApps()) {
    if (app.name === 'abirstudio-cloud') {
      await deleteApp(app).catch(() => {});
    }
  }

  activeApp = initializeApp(
    {
      apiKey: config.apiKey,
      authDomain: config.authDomain,
      projectId: config.projectId,
      storageBucket: config.storageBucket,
      messagingSenderId: config.messagingSenderId,
      appId: config.appId,
    },
    'abirstudio-cloud'
  );
  activeAuth = getAuth(activeApp);
  activeDb = config.firestoreDatabaseId
    ? getFirestore(activeApp, config.firestoreDatabaseId)
    : getFirestore(activeApp);

  return { auth: activeAuth, db: activeDb };
}

export function getFirebaseServices(): {
  auth: Auth | null;
  db: Firestore | null;
  isConfigured: boolean;
} {
  return {
    auth: activeAuth,
    db: activeDb,
    isConfigured: Boolean(activeAuth && activeDb),
  };
}

export async function signInWithGoogleCloud(): Promise<CloudUserInfo> {
  if (!activeAuth) throw new Error('Firebase is not configured yet.');
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(activeAuth, provider);
  return toCloudUser(cred.user);
}

export async function signOutCloud(): Promise<void> {
  if (activeAuth) {
    await signOut(activeAuth);
  }
}

export function subscribeAuthChanges(
  cb: (user: CloudUserInfo | null) => void
): () => void {
  if (!activeAuth) return () => {};
  return onAuthStateChanged(activeAuth, (u) => {
    cb(u ? toCloudUser(u) : null);
  });
}

function toCloudUser(u: User): CloudUserInfo {
  return {
    uid: u.uid,
    displayName: u.displayName,
    email: u.email,
    photoURL: u.photoURL,
  };
}

// --- Firestore Cloud Invoice History & Customer Profiles ---

export async function saveInvoiceToCloud(
  uid: string,
  tx: PosTransaction
): Promise<void> {
  if (!activeDb) return;
  const ref = doc(activeDb, 'studios', uid, 'invoices', tx.id);
  await setDoc(ref, tx);
}

export async function deleteInvoiceFromCloud(
  uid: string,
  txId: string
): Promise<void> {
  if (!activeDb) return;
  await deleteDoc(doc(activeDb, 'studios', uid, 'invoices', txId));
}

export async function fetchInvoicesFromCloud(
  uid: string
): Promise<PosTransaction[]> {
  if (!activeDb) return [];
  const q = query(
    collection(activeDb, 'studios', uid, 'invoices'),
    orderBy('createdAt', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as PosTransaction);
}

export async function saveCustomerProfileToCloud(
  uid: string,
  profile: CustomerProfile
): Promise<void> {
  if (!activeDb) return;
  const ref = doc(activeDb, 'studios', uid, 'customers', profile.id);
  await setDoc(ref, profile);
}

export async function fetchCustomerProfilesFromCloud(
  uid: string
): Promise<CustomerProfile[]> {
  if (!activeDb) return [];
  const q = query(
    collection(activeDb, 'studios', uid, 'customers'),
    orderBy('updatedAt', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as CustomerProfile);
}

export async function deleteCustomerProfileFromCloud(
  uid: string,
  customerId: string
): Promise<void> {
  if (!activeDb) return;
  await deleteDoc(doc(activeDb, 'studios', uid, 'customers', customerId));
}
