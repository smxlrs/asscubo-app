import { NETWORK_TIMEOUT_MS } from '../lib/network';
import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { recordDebugEvent } from '../lib/logger';
import * as Linking from 'expo-linking';
import { AppState } from 'react-native';
import { AdminPermission, ALL_ADMIN_PERMISSIONS } from '../lib/adminPermissions';
import { detachPushDevice, finishPushLogout } from '../lib/pushDevice';
import { clearPendingSignup, readPendingSignup } from '../lib/pendingSignup';

const AUTH_TIMEOUT_MS = NETWORK_TIMEOUT_MS;
const PROFILE_MAX_ATTEMPTS = 3;
const PROFILE_RETRY_DELAY_MS = 1200;

function getEmailDomain(email: string) {
  const domain = email.trim().split('@')[1];
  return domain ? domain.toLowerCase() : 'invalid';
}

/** 给任意 Promise 加超时，超时时 resolve(null) 而非 reject，防止崩溃 */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

type Profile = {
  id: string;
  name: string | null;
  student_id: string | null;
  faculty: string | null;
  major: string | null;
  campus: string | null;
  role: 'student' | 'admin' | 'super_admin';
  avatar_url: string | null;
  is_banned: boolean;
};

type AuthContextType = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  networkError: boolean;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signUp: (email: string, password: string, name: string) => Promise<{ error: any; alreadyExists: boolean }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  adminPermissions: AdminPermission[];
  hasAdminPermission: (permission: AdminPermission) => boolean;
  retryInit: () => void;
  hasUnreadFeedbackReply: boolean;
  refreshUnreadFeedbackReplies: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [networkError, setNetworkError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [adminPermissions, setAdminPermissions] = useState<AdminPermission[]>([]);
  const currentUserId = useRef<string | null>(null);
  const profileRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void readPendingSignup().catch(() => undefined);
    setLoading(true);
    setNetworkError(false);

    async function init() {
      const initialRequest = profileRequest.current;
      // getSession 读本地缓存，加超时保险
      const result = await withTimeout(supabase.auth.getSession(), AUTH_TIMEOUT_MS);

      if (cancelled || initialRequest !== profileRequest.current) return;

      if (result === null) {
        // 超时：放行开屏，显示离线提示
        setNetworkError(true);
        setLoading(false);
        return;
      }

      const { data: { session } } = result;
      setSession(session);
      setUser(session?.user ?? null);
      currentUserId.current = session?.user.id ?? null;

      if (session?.user) {
        await fetchProfile(session.user.id, session.user);
      } else {
        if (!cancelled) setLoading(false);
      }
    }

    init();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && session)) {
        void clearPendingSignup();
      }
      profileRequest.current += 1;
      if (currentUserId.current !== (session?.user.id ?? null)) {
        setProfile(null);
        setAdminPermissions([]);
        setHasUnreadFeedbackReply(false);
      }
      currentUserId.current = session?.user.id ?? null;
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        void fetchProfile(session.user.id, session.user);
      } else {
        setProfile(null);
        setAdminPermissions([]);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      profileRequest.current += 1;
      subscription.unsubscribe();
    };
  }, [retryKey]);

  async function fetchProfile(userId: string, currentUser?: User | null, requestId = ++profileRequest.current, attempt = 1) {
    const active = () => requestId === profileRequest.current && currentUserId.current === userId;
    try {
      const result = await withTimeout(
        Promise.resolve(supabase.from('profiles').select('*').eq('id', userId).single()),
        AUTH_TIMEOUT_MS
      );

      if (!active()) return;

      if (result === null) {
        if (attempt < PROFILE_MAX_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, PROFILE_RETRY_DELAY_MS));
          if (active()) await fetchProfile(userId, currentUser, requestId, attempt + 1);
        } else {
          setNetworkError(true);
        }
        return;
      }

      const { data, error } = result as any;
      if (!error && data) {
        let currentProfile = data as Profile;
        const metaName = currentUser?.user_metadata?.name;
        if (!currentProfile.name && metaName) {
          const { data: updatedData, error: updateError } = await supabase
            .from('profiles')
            .update({ name: metaName })
            .eq('id', userId)
            .select()
            .single();
          if (!updateError && updatedData) {
            currentProfile = updatedData as Profile;
          }
        }
        if (!active()) return;
        setProfile(currentProfile);
        setNetworkError(false);
        if (currentProfile.role === 'super_admin') {
          setAdminPermissions(ALL_ADMIN_PERMISSIONS);
        } else if (currentProfile.role === 'admin') {
          const { data: permissionData, error: permissionError } = await supabase.rpc('get_my_admin_permissions');
          if (!active()) return;
          if (permissionError) {
            console.warn('Failed to fetch administrator permissions:', permissionError);
            if (attempt < PROFILE_MAX_ATTEMPTS) {
              await new Promise((resolve) => setTimeout(resolve, PROFILE_RETRY_DELAY_MS));
              if (active()) await fetchProfile(userId, currentUser, requestId, attempt + 1);
              return;
            }
            setAdminPermissions([]);
            setNetworkError(true);
          } else {
            setAdminPermissions((permissionData || []) as AdminPermission[]);
          }
        } else {
          setAdminPermissions([]);
        }
      } else if (attempt < PROFILE_MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, PROFILE_RETRY_DELAY_MS));
        if (active()) await fetchProfile(userId, currentUser, requestId, attempt + 1);
      } else {
        console.warn('Failed to fetch profile after retries:', error);
        setNetworkError(true);
      }
    } catch (e) {
      console.error('Error fetching profile:', e);
      if (active()) setNetworkError(true);
    } finally {
      if (active()) setLoading(false);
    }
  }

  function retryInit() {
    setRetryKey((k) => k + 1);
  }

  async function signIn(email: string, password: string) {
    recordDebugEvent('auth', 'Sign-in requested', { emailDomain: getEmailDomain(email) });
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    recordDebugEvent(
      'auth',
      error ? 'Sign-in rejected' : 'Sign-in completed',
      error ? { emailDomain: getEmailDomain(email), error: error.message, code: error.code } : { emailDomain: getEmailDomain(email) },
      error ? 'warn' : 'log'
    );
    return { error };
  }

  async function signUp(email: string, password: string, name: string) {
    recordDebugEvent('auth', 'Sign-up requested', { emailDomain: getEmailDomain(email) });
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { name },
        emailRedirectTo: 'https://asscubo.it/verified.html'
      }
    });
    if (error) {
      recordDebugEvent('auth', 'Sign-up rejected', { emailDomain: getEmailDomain(email), error: error.message, code: error.code }, 'warn');
      return { error, alreadyExists: false };
    }

    // With email confirmation enabled, Supabase intentionally returns a successful
    // response for an existing address. An empty identities list is its signal that
    // no new account was created, so never upsert that user's profile.
    if (data.user?.identities?.length === 0) {
      recordDebugEvent('auth', 'Sign-up found existing account', { emailDomain: getEmailDomain(email) }, 'warn');
      return { error: null, alreadyExists: true };
    }

    // The database trigger creates profiles as auth.users is inserted. With email
    // confirmation enabled there is no authenticated session yet, so a client-side
    // insert would correctly be rejected by profiles RLS.
    recordDebugEvent('auth', 'Sign-up completed', { emailDomain: getEmailDomain(email) });
    return { error: null, alreadyExists: false };
  }

  async function signOut() {
    recordDebugEvent('auth', 'Sign-out requested');
    try {
      await detachPushDevice();
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } finally { finishPushLogout(); }
    currentUserId.current = null;
    profileRequest.current += 1;
    setUser(null);
    setSession(null);
    setProfile(null);
    setAdminPermissions([]);
    recordDebugEvent('auth', 'Sign-out completed');
  }

  const [hasUnreadFeedbackReply, setHasUnreadFeedbackReply] = useState(false);

  async function refreshUnreadFeedbackReplies() {
    if (!user) {
      setHasUnreadFeedbackReply(false);
      return;
    }
    try {
      const { count, error } = await supabase
        .from('feedbacks')
        .select('id', { count: 'exact', head: true })
        .or(`user_id.eq.${user.id},email.eq.${user.email}`)
        .not('reply', 'is', null)
        .eq('user_viewed_reply', false);

      if (error) throw error;
      if (currentUserId.current !== user.id) return;
      setHasUnreadFeedbackReply(count ? count > 0 : false);
    } catch (err) {
      console.warn('Failed to check unread feedback replies:', err);
    }
  }

  async function refreshProfile() {
    if (user) await fetchProfile(user.id, user);
  }

  function hasAdminPermission(permission: AdminPermission) {
    return !!user && profile?.id === user.id && (profile.role === 'super_admin' || adminPermissions.includes(permission));
  }

  useEffect(() => {
    if (user) {
      refreshUnreadFeedbackReplies();
    } else {
      setHasUnreadFeedbackReply(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        refreshProfile();
        refreshUnreadFeedbackReplies();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [user]);

  return (
    <AuthContext.Provider value={{ 
      session, 
      user, 
      profile, 
      loading, 
      networkError, 
      signIn, 
      signUp, 
      signOut, 
      refreshProfile,
      adminPermissions,
      hasAdminPermission,
      retryInit,
      hasUnreadFeedbackReply,
      refreshUnreadFeedbackReplies
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
