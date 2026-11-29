import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { get, push, ref, set } from 'firebase/database';
import { auth, db } from '../../config/firebase';
import { FULL_ADMIN_PERMISSIONS } from '../../constants/plans';
import type { AdminRecord, UserProfile, UserSubscription } from '../../types/craftsite';
import { apiKeyVault } from '../ai/providers';
import { encodeEmailRtdbKey, normalizeEmailAddress } from '../../utils/teamAccess';
import { clearGoogleDriveSessionMemory } from '../integrations/googleDriveService';

export function formatFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const message = err instanceof Error ? err.message : String(err);

  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid email or password.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many failed attempts. Wait a moment and try again.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed before completing.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error communicating with Firebase. Check your connection.';
  }
  if (/PERMISSION_DENIED/i.test(message)) {
    return 'Database permission denied by Firebase RTDB Security Rules. Verify your account status, plan permissions, or administrator rules.';
  }
  return message || 'Authentication error occurred.';
}

async function ensureUserRecordsAndBootstrapAdmin(
  user: User,
  displayName?: string
): Promise<UserProfile> {
  const now = Date.now();
  const userRef = ref(db, `users/${user.uid}`);
  const userSnap = await get(userRef);

  let profile: UserProfile;
  if (!userSnap.exists()) {
    profile = {
      uid: user.uid,
      name: (displayName || user.displayName || user.email?.split('@')[0] || 'CraftSite User').trim(),
      email: user.email || '',
      suspended: false,
      createdAt: now,
      updatedAt: now,
      preferences: {
        theme: 'light',
        editorFontSize: 13,
        editorTabSize: 2,
        editorWordWrap: true,
      },
    };
    await set(userRef, profile);
  } else {
    profile = userSnap.val() as UserProfile;
  }

  // Ensure initial Free subscription record exists
  const subRef = ref(db, `subscriptions/${user.uid}`);
  const subSnap = await get(subRef);
  if (!subSnap.exists()) {
    const freeSub: UserSubscription = {
      uid: user.uid,
      plan: 'free',
      status: 'active',
      startDate: now,
      expiresAt: null,
    };
    await set(subRef, freeSub);
  }

  // Automatically make the first registered account a Super Admin if no administrators exist yet
  try {
    const adminsRef = ref(db, 'administrators');
    const adminsSnap = await get(adminsRef);
    if (!adminsSnap.exists()) {
      const adminRecord: AdminRecord = {
        uid: user.uid,
        email: profile.email,
        name: profile.name,
        role: 'super_admin',
        active: true,
        permissions: { ...FULL_ADMIN_PERMISSIONS },
        grantedByUid: user.uid,
        createdAt: now,
        updatedAt: now,
      };
      await set(ref(db, `administrators/${user.uid}`), adminRecord);

      const logRef = push(ref(db, 'auditLogs'));
      await set(logRef, {
        id: logRef.key,
        action: 'Initial Super Admin Bootstrapped',
        category: 'admin',
        actorUid: user.uid,
        actorEmail: profile.email,
        targetId: user.uid,
        details: 'First registered CraftSite account automatically initialized as Super Admin.',
        createdAt: now,
      });
    }
  } catch {
    // If production rules already enforce fixed root Super Admin UID and deny reading /administrators, ignore safely
  }

  // Keep userEmailIndex synced for Premium email collaborator lookup without opening /users read access
  const normalizedEmail = normalizeEmailAddress(profile.email || user.email || '');
  if (normalizedEmail) {
    await set(ref(db, `userEmailIndex/${encodeEmailRtdbKey(normalizedEmail)}`), {
      uid: user.uid,
      email: normalizedEmail,
      name: profile.name,
      updatedAt: now,
    }).catch(() => {});
  }

  return profile;
}

export async function registerWithEmail(params: {
  name: string;
  email: string;
  password: string;
}): Promise<UserProfile> {
  const cred = await createUserWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password
  );
  await updateProfile(cred.user, { displayName: params.name.trim() });
  return ensureUserRecordsAndBootstrapAdmin(cred.user, params.name.trim());
}

export async function loginWithEmail(params: {
  email: string;
  password: string;
}): Promise<UserProfile> {
  const cred = await signInWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password
  );
  const profile = await ensureUserRecordsAndBootstrapAdmin(cred.user);

  const adminSnap = await get(ref(db, `administrators/${cred.user.uid}`));
  const isAdmin = adminSnap.exists() && adminSnap.val()?.active === true;

  if (profile.suspended && !isAdmin) {
    await signOut(auth);
    throw new Error(
      profile.suspendedReason ||
        'Your CraftSite account has been suspended by an administrator.'
    );
  }

  if (isAdmin) {
    const logRef = push(ref(db, 'auditLogs'));
    await set(logRef, {
      id: logRef.key,
      action: 'Administrator Login',
      category: 'auth',
      actorUid: cred.user.uid,
      actorEmail: profile.email,
      details: 'Administrator signed in via email/password.',
      createdAt: Date.now(),
    }).catch(() => {});
  }

  return profile;
}

export async function loginWithGoogle(): Promise<UserProfile> {
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  const profile = await ensureUserRecordsAndBootstrapAdmin(cred.user);

  const adminSnap = await get(ref(db, `administrators/${cred.user.uid}`));
  const isAdmin = adminSnap.exists() && adminSnap.val()?.active === true;

  if (profile.suspended && !isAdmin) {
    await signOut(auth);
    throw new Error(
      profile.suspendedReason ||
        'Your CraftSite account has been suspended by an administrator.'
    );
  }

  return profile;
}

export async function logoutUser(): Promise<void> {
  apiKeyVault.clearAll();
  clearGoogleDriveSessionMemory();
  await signOut(auth);
}

export async function sendResetEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((v) => v !== undefined)
      .map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function updateUserDisplayName(
  uid: string,
  name: string,
  preferences?: UserProfile['preferences']
): Promise<void> {
  if (auth.currentUser) {
    await updateProfile(auth.currentUser, { displayName: name.trim() });
  }
  const userRef = ref(db, `users/${uid}`);
  const snap = await get(userRef);
  if (!snap.exists()) return;
  const current = snap.val() as UserProfile;
  const payload = stripUndefinedDeep({
    ...current,
    name: name.trim(),
    ...(preferences ? { preferences: { ...current.preferences, ...preferences } } : {}),
    updatedAt: Date.now(),
  });
  await set(userRef, payload);
}
