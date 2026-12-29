import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ArchiveRole } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Maps friendly archive usernames to Firebase Auth Email/Password identities (no Gmail shown to users)
const USERNAME_EMAIL_MAP: Record<string, { email: string; displayName: string; role: ArchiveRole }> = {
  admin: {
    email: 'admin@heirloom-archive.app',
    displayName: 'admin',
    role: 'owner',
  },
  hambling: {
    email: 'hambling@heirloom-archive.app',
    displayName: 'Hambling',
    role: 'editor',
  },
};

export function resolveArchiveAccount(email?: string | null): { displayName: string; role: ArchiveRole } {
  const normalized = (email || '').trim().toLowerCase();
  if (normalized === 'admin@heirloom-archive.app') {
    return { displayName: 'admin', role: 'owner' };
  }
  if (normalized === 'hambling@heirloom-archive.app') {
    return { displayName: 'Hambling', role: 'editor' };
  }
  return { displayName: 'Visitor', role: 'viewer' };
}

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
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithUsername(username: string, password: string): Promise<{
  user: User;
  displayName: string;
  role: ArchiveRole;
}> {
  const key = username.trim().toLowerCase();
  const entry = USERNAME_EMAIL_MAP[key];
  if (!entry) {
    throw new Error('Unknown username. Use "admin" or "Hambling".');
  }
  if (!password) {
    throw new Error('Please enter your password.');
  }

  try {
    const credential = await signInWithEmailAndPassword(auth, entry.email, password);
    return { user: credential.user, displayName: entry.displayName, role: entry.role };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password).'
      );
    }
    if (code === 'auth/user-not-found') {
      throw new Error(
        `Account "${entry.displayName}" has not been created in Firebase Authentication yet. Add ${entry.email} in Authentication → Users.`
      );
    }
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error(
        `Incorrect password, or account "${entry.displayName}" (${entry.email}) has not been created in Firebase Authentication yet.`
      );
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Too many attempts. Please wait a moment and try again.');
    }
    throw new Error(err instanceof Error ? err.message : 'Unable to sign in right now.');
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
