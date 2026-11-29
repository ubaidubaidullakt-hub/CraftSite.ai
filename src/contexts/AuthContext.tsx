import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { get, onValue, ref } from 'firebase/database';
import { auth, db } from '../config/firebase';
import { DEFAULT_FREE_PLAN, DEFAULT_PREMIUM_PLAN } from '../constants/plans';
import type {
  AdminPermissionKey,
  AdminRecord,
  Announcement,
  MaintenanceSettings,
  NotificationItem,
  SubscriptionPlan,
  UserProfile,
  UserSubscription,
} from '../types/craftsite';
import { apiKeyVault } from '../services/ai/providers';
import { logoutUser } from '../services/firebase/authService';
import { syncUserEmailLookupIndex } from '../services/firebase/teamService';
import { clearGoogleDriveSessionMemory } from '../services/integrations/googleDriveService';
import {
  getPlansMap,
  isSubscriptionPremiumActive,
} from '../services/firebase/rtdbService';
import {
  playNotificationPingSound,
  triggerDevicePushNotification,
} from '../utils/sound';
import { normalizePlansMap } from '../utils/planConfig';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  subscription: UserSubscription | null;
  plans: Record<string, SubscriptionPlan>;
  activePlan: SubscriptionPlan;
  isPremium: boolean;
  adminRecord: AdminRecord | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  hasAdminPermission: (perm: AdminPermissionKey) => boolean;
  maintenance: MaintenanceSettings;
  announcements: Announcement[];
  notifications: NotificationItem[];
  loading: boolean;
  authError: string | null;
  refreshUserData: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [plans, setPlans] = useState<Record<string, SubscriptionPlan>>({
    free: DEFAULT_FREE_PLAN,
    premium: DEFAULT_PREMIUM_PLAN,
  });
  const [adminRecord, setAdminRecord] = useState<AdminRecord | null>(null);
  const [maintenance, setMaintenance] = useState<MaintenanceSettings>({
    enabled: false,
    message: '',
    updatedAt: 0,
  });
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const profileRef = useRef<UserProfile | null>(null);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifSeededForUidRef = useRef<string | null>(null);

  const loadAccountData = useCallback(async (user: User) => {
    try {
      const [userSnap, subSnap, adminSnap, plansMap] = await Promise.all([
        get(ref(db, `users/${user.uid}`)),
        get(ref(db, `subscriptions/${user.uid}`)),
        get(ref(db, `administrators/${user.uid}`)).catch(() => null),
        getPlansMap().catch(() => ({
          free: DEFAULT_FREE_PLAN,
          premium: DEFAULT_PREMIUM_PLAN,
        })),
      ]);

      setPlans(plansMap);

      const resolvedProfile: UserProfile = userSnap.exists()
        ? (userSnap.val() as UserProfile)
        : {
            uid: user.uid,
            name: user.displayName || user.email?.split('@')[0] || 'CraftSite User',
            email: user.email || '',
            suspended: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
      setProfile(resolvedProfile);
      if (resolvedProfile.email) {
        void syncUserEmailLookupIndex({
          uid: user.uid,
          email: resolvedProfile.email,
          name: resolvedProfile.name,
        });
      }

      if (subSnap.exists()) {
        setSubscription(subSnap.val() as UserSubscription);
      } else {
        setSubscription({
          uid: user.uid,
          plan: 'free',
          status: 'active',
          startDate: Date.now(),
          expiresAt: null,
        });
      }

      if (adminSnap && adminSnap.exists()) {
        setAdminRecord(adminSnap.val() as AdminRecord);
      } else {
        setAdminRecord(null);
      }

      setAuthError(null);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to load account records.'
      );
    }
  }, []);

  useEffect(() => {
    const maintUnsub = onValue(
      ref(db, 'platformSettings/maintenance'),
      (snap) => {
        if (snap.exists()) {
          setMaintenance(snap.val() as MaintenanceSettings);
        }
      },
      () => {}
    );

    const plansUnsub = onValue(
      ref(db, 'plans'),
      (snap) => {
        if (snap.exists()) {
          const val = snap.val() as Record<string, Partial<SubscriptionPlan>>;
          setPlans(normalizePlansMap(val));
        } else {
          setPlans(normalizePlansMap(null));
        }
      },
      () => {}
    );

    let notifUnsub: (() => void) | null = null;
    let annUnsub: (() => void) | null = null;

    const authUnsub = onAuthStateChanged(auth, async (user) => {
      if (notifUnsub) {
        notifUnsub();
        notifUnsub = null;
      }
      if (annUnsub) {
        annUnsub();
        annUnsub = null;
      }

      setFirebaseUser(user);
      if (!user) {
        apiKeyVault.clearAll();
        clearGoogleDriveSessionMemory();
        setProfile(null);
        setSubscription(null);
        setAdminRecord(null);
        setNotifications([]);
        setAnnouncements([]);
        setLoading(false);
        return;
      }

      await loadAccountData(user);

      notifUnsub = onValue(
        ref(db, `notifications/${user.uid}`),
        (snap) => {
          if (!snap.exists()) {
            setNotifications([]);
            seenNotifIdsRef.current.clear();
            notifSeededForUidRef.current = user.uid;
            return;
          }
          const items = Object.values(
            snap.val() as Record<string, NotificationItem>
          ).sort((a, b) => b.createdAt - a.createdAt);
          setNotifications(items);

          if (notifSeededForUidRef.current !== user.uid) {
            seenNotifIdsRef.current = new Set(items.map((i) => i.id));
            notifSeededForUidRef.current = user.uid;
            return;
          }

          const newlyArrived = items.filter(
            (i) => !i.read && !seenNotifIdsRef.current.has(i.id)
          );
          for (const item of items) {
            seenNotifIdsRef.current.add(item.id);
          }

          if (newlyArrived.length > 0) {
            const latest = newlyArrived[0];
            const prefs = profileRef.current?.preferences;
            void playNotificationPingSound({
              enabled: prefs?.soundEnabled !== false,
              volume: prefs?.soundVolume ?? 0.7,
              highVolume: prefs?.soundHighVolume ?? true,
            });
            void triggerDevicePushNotification({
              enabled: Boolean(prefs?.browserNotifications),
              title: latest.title,
              body: latest.message,
              url: latest.projectId ? `/editor/${latest.projectId}` : '/dashboard',
              tag: `craftsite-rtdb-${latest.id}`,
            });
          }
        },
        () => {}
      );

      annUnsub = onValue(
        ref(db, 'announcements'),
        (snap) => {
          if (!snap.exists()) {
            setAnnouncements([]);
            return;
          }
          const items = Object.values(snap.val() as Record<string, Announcement>)
            .filter((a) => a.published)
            .sort((a, b) => b.createdAt - a.createdAt);
          setAnnouncements(items);
        },
        () => {}
      );

      setLoading(false);
    });

    return () => {
      authUnsub();
      maintUnsub();
      plansUnsub();
      if (notifUnsub) notifUnsub();
      if (annUnsub) annUnsub();
    };
  }, [loadAccountData]);

  const isPremium = isSubscriptionPremiumActive(subscription);
  const activePlan = isPremium
    ? plans.premium || DEFAULT_PREMIUM_PLAN
    : plans.free || DEFAULT_FREE_PLAN;

  const isAdmin = Boolean(adminRecord && adminRecord.active);
  const isSuperAdmin = Boolean(isAdmin && adminRecord?.role === 'super_admin');

  const hasAdminPermission = useCallback(
    (perm: AdminPermissionKey) => {
      if (!isAdmin || !adminRecord) return false;
      if (adminRecord.role === 'super_admin') return true;
      return Boolean(adminRecord.permissions?.[perm]);
    },
    [isAdmin, adminRecord]
  );

  const refreshUserData = useCallback(async () => {
    if (firebaseUser) {
      await loadAccountData(firebaseUser);
    }
  }, [firebaseUser, loadAccountData]);

  const signOutHandler = useCallback(async () => {
    await logoutUser();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        subscription,
        plans,
        activePlan,
        isPremium,
        adminRecord,
        isAdmin,
        isSuperAdmin,
        hasAdminPermission,
        maintenance,
        announcements,
        notifications,
        loading,
        authError,
        refreshUserData,
        signOut: signOutHandler,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
