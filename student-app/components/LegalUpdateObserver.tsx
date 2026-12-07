import { useEffect, useRef, useState } from 'react';
import { router, usePathname, useRootNavigationState } from 'expo-router';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../lib/supabase';
import { LegalUpdateDialog, type LegalDocument } from './LegalUpdateDialog';

type Notice = { id: string; document: LegalDocument; is_test: boolean };

export function LegalUpdateObserver() {
  const { user, loading, signOut } = useAuth();
  const { isReady } = useTheme();
  const navigationKey = useRootNavigationState()?.key;
  const pathname = usePathname();
  const userId = user?.id;
  const checked = useRef(false);
  const [pending, setPending] = useState<{ userId: string; notices: Notice[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (loading || !navigationKey || !isReady || checked.current) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      checked.current = true;
      if (!userId) return;
      try {
        const { data, error } = await supabase.rpc('pending_legal_updates').abortSignal(request.signal);
        if (!request.signal.aborted && !error && data?.length) {
          setPending({ userId, notices: data });
        }
      } catch {
        // The notice check is independent of the startup and login flows.
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [isReady, loading, navigationKey, userId]);

  if (!pending || pending.userId !== userId) return null;
  const live = pending.notices.filter(notice => !notice.is_test);
  const shown = live.length ? live : pending.notices;
  const reading = pathname === '/about/privacy' || pathname === '/about/terms';

  async function respond(accept: boolean) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      if (accept) {
        const ids = shown.map(notice => notice.id);
        const { error } = await supabase.rpc('confirm_legal_updates', { p_notice_ids: ids });
        if (error) throw error;
        // Leave any private test notice for the next cold start after a live notice.
        setPending(undefined);
      } else {
        await signOut();
        router.dismissTo('/(tabs)');
        setPending(undefined);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <LegalUpdateDialog documents={shown.map(notice => notice.document)} visible={!reading}
      busy={busy} error={error} onAgree={() => void respond(true)} onDecline={() => void respond(false)} />
  );
}
