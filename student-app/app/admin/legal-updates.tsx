import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LegalUpdateDialog, type LegalDocument } from '../../components/LegalUpdateDialog';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';

const fields = [
  { key: 'privacy', title: '隐私政策' },
  { key: 'terms', title: '用户协议' },
] as const;

type Publication = {
  id: string;
  document: LegalDocument;
  published_at: string;
  is_test: boolean;
  confirmation_count: number;
};

const publicationDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Europe/Rome', dateStyle: 'medium', timeStyle: 'short',
});

export default function LegalUpdatesScreen() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const focused = useIsFocused();
  const [access, setAccess] = useState<'loading' | 'allowed' | 'denied' | 'error'>('loading');
  const authorized = access === 'allowed';
  const canPreview = authorized || (__DEV__ && access === 'error');
  const publishing = useRef(false);
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [history, setHistory] = useState<Publication[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [accessRevision, setAccessRevision] = useState(0);
  const [historyRevision, setHistoryRevision] = useState(0);
  const refreshHistory = () => setHistoryRevision(current => current + 1);

  useFocusEffect(useCallback(() => {
    const request = new AbortController();
    setAccess('loading');
    setHistory(null);
    setHistoryError(false);
    async function load() {
      try {
        const { data, error } = await supabase.rpc('can_publish_legal_update').abortSignal(request.signal);
        if (request.signal.aborted) return;
        if (error) throw error;
        setAccess(data === true ? 'allowed' : 'denied');
      } catch {
        if (!request.signal.aborted) setAccess('error');
      }
    }
    void load();
    return () => request.abort();
  }, [accessRevision, user?.id]));

  useEffect(() => {
    if (!focused || !authorized) return;
    const request = new AbortController();
    setHistoryError(false);
    async function loadHistory() {
      try {
        const { data, error } = await supabase.rpc('recent_legal_update_notices').abortSignal(request.signal);
        if (request.signal.aborted) return;
        if (error?.code === '42501') setAccess('denied');
        else if (error) setHistoryError(true);
        else setHistory(data ?? []);
      } catch {
        if (!request.signal.aborted) setHistoryError(true);
      }
    }
    void loadHistory();
    return () => request.abort();
  }, [focused, authorized, historyRevision, user?.id]);

  async function publish(test: boolean) {
    if (!authorized || publishing.current || !documents.length) return;
    publishing.current = true;
    setBusy(true);
    setStatus('');
    try {
      const { error } = await supabase.rpc('publish_legal_update', { p_documents: documents, p_test: test });
      if (error?.code === '23505') {
        setStatus('所选文件中有文件在一分钟内已发布，请核对最近发布记录。');
        refreshHistory();
        return;
      }
      if (error?.code === '42501') {
        setAccess('denied');
        return;
      }
      if (error) throw error;
      setStatus(test ? '测试提醒已发布给当前账号。彻底退出 App 后重新打开即可查看。' : '提醒已发布，将在符合条件的用户下次冷启动或登录时展示。');
      setDocuments([]);
      refreshHistory();
    } catch {
      setStatus('发布失败。请检查发布权限后重试。');
    } finally {
      publishing.current = false;
      setBusy(false);
    }
  }

  function confirmPublish() {
    Alert.alert('发布协议更新提醒', '发布时已注册的用户将在下次冷启动或登录时收到提醒。请确认所选网页已更新。', [
      { text: '取消', style: 'cancel' },
      { text: '发布', onPress: () => void publish(false) },
    ]);
  }

  const disabled = busy || !documents.length;
  return (
    <SafeAreaView style={[styles.page, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} accessibilityLabel="返回" hitSlop={8}>
          <MaterialCommunityIcons name="chevron-left" size={28} color={colors.primaryLight} />
        </Pressable>
        <Text style={[styles.title, { color: colors.textPrimary }]}>协议更新提醒</Text>
        <View style={{ width: 28 }} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {access === 'loading' && <Text style={{ color: colors.textSecondary }}>正在检查发布权限…</Text>}
        {access === 'denied' && <Text style={{ color: colors.textSecondary }}>你没有发布协议更新提醒的权限。</Text>}
        {access === 'error' && (
          <Pressable onPress={() => setAccessRevision(current => current + 1)}>
            <Text style={{ color: colors.primaryLight }}>无法检查发布权限，点击重试</Text>
          </Pressable>
        )}
        {canPreview && <>
        <Text style={{ color: colors.textSecondary }}>上传新版网页后，选择本次更新的文件。</Text>
        {fields.map(({ key, title }) => (
          <View key={key} style={[styles.row, { borderBottomColor: colors.border }]}>
            <Text style={{ color: colors.textPrimary }}>{title}</Text>
            <Switch
              accessibilityLabel={title}
              disabled={busy}
              value={documents.includes(key)}
              onValueChange={enabled => {
                setStatus('');
                setDocuments(current => enabled ? [...current, key] : current.filter(item => item !== key));
              }}
            />
          </View>
        ))}
        <Pressable style={styles.action} disabled={disabled} onPress={() => setPreview(true)}>
            <Text style={{ color: disabled ? colors.textMuted : colors.primaryLight }}>预览弹窗</Text>
        </Pressable>
        </>}
        {authorized && (
          <>
            <Pressable style={styles.action} disabled={disabled} onPress={() => void publish(true)}>
              <Text style={{ color: disabled ? colors.textMuted : colors.primaryLight }}>仅向自己发布测试提醒</Text>
            </Pressable>
            <Pressable style={styles.action} disabled={disabled} onPress={confirmPublish}>
              <Text style={{ color: disabled ? colors.textMuted : colors.primaryLight }}>发布给所有用户</Text>
            </Pressable>
          </>
        )}
        {!!status && <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>{status}</Text>}
        {authorized && (
          <View style={styles.history}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>最近发布记录</Text>
            {historyError ? (
              <Pressable onPress={refreshHistory}>
                <Text style={{ color: colors.primaryLight }}>记录加载失败，点击重试</Text>
              </Pressable>
            ) : !history?.length ? (
              <Text style={{ color: colors.textSecondary }}>{history ? '暂无发布记录' : '正在加载…'}</Text>
            ) : history.map(entry => (
              <View key={entry.id} style={[styles.historyRow, { borderBottomColor: colors.border }]}>
                <Text style={{ color: colors.textPrimary }}>
                  {fields.find(field => field.key === entry.document)?.title} · {entry.is_test ? '个人测试' : '正式提醒'}
                </Text>
                <Text style={{ color: colors.textSecondary }}>
                  {publicationDate.format(new Date(entry.published_at))}（罗马） · {entry.confirmation_count} 人确认
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <LegalUpdateDialog documents={documents} visible={preview && focused && canPreview}
        onAgree={() => setPreview(false)} onDecline={() => setPreview(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 17, fontWeight: '700' },
  content: { padding: 20, gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
  action: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-end' },
  history: { marginTop: 16, gap: 10 },
  historyRow: { paddingVertical: 8, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
});
