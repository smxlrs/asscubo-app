import { useEffect, useRef, useState } from 'react';
import { router, usePathname, useRootNavigationState } from 'expo-router';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../lib/supabase';
import { isLegalPageRoute } from '../lib/legalPageUrl';
import { LegalUpdateDialog, type LegalDocument } from './LegalUpdateDialog';

type Notice = { id: string; document: LegalDocument; is_test: boolean };

export function LegalUpdateObserver() {
  const { user, profile, loading } = useAuth();
  if (!user || (profile?.id === user.id && profile.is_banned)) return null;
  return <AccountLegalUpdates key={user.id} loading={loading} />;
}

export function AccountLegalUpdates({ loading }: { loading: boolean }) {
  const { signOut } = useAuth();
  const { isReady } = useTheme();
  const navigationKey = useRootNavigationState()?.key;
  const pathname = usePathname();
  const checked = useRef(false);
  const [pending, setPending] = useState<Notice[]>([]);
  const [action, setAction] = useState<'agree' | 'decline'>();
  const responding = useRef(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (loading || !navigationKey || !isReady || checked.current) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('pending_legal_updates').abortSignal(request.signal);
        if (!request.signal.aborted && !error) {
          checked.current = true;
          setPending(data ?? []);
        }
      } catch {
        // The notice check is independent of the startup and login flows.
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [isReady, loading, navigationKey]);

  if (loading || !navigationKey || !pending.length) return null;
  const live = pending.filter(notice => !notice.is_test);
  const shown = live.length ? live : pending;

  async function respond(accept: boolean) {
    if (responding.current) return;
    responding.current = true;
    setAction(accept ? 'agree' : 'decline');
    setError(false);
    try {
      if (accept) {
        const ids = shown.map(notice => notice.id);
        const { error } = await supabase.rpc('confirm_legal_updates', { p_notice_ids: ids });
        if (error) throw error;
        // Leave any private test notice for the next cold start after a live notice.
        setPending([]);
      } else {
        await signOut();
        router.dismissTo('/(tabs)');
        setPending([]);
      }
    } catch {
      setError(true);
    } finally {
      responding.current = false;
      setAction(undefined);
    }
  }

  return (
    <LegalUpdateDialog documents={shown.map(notice => notice.document)} visible={!isLegalPageRoute(pathname)}
      action={action} error={error} onAgree={() => void respond(true)} onDecline={() => void respond(false)} />
  );
}
