import React, { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LegalUpdateDialog, type LegalDocument } from '../../components/LegalUpdateDialog';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';

const fields = [
  { key: 'privacy', title: '隐私政策' },
  { key: 'terms', title: '用户协议' },
] as const;

export default function LegalUpdatesScreen() {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const [authorized, setAuthorized] = useState(false);
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    void supabase.rpc('can_publish_legal_update').then(({ data, error }) => {
      if (active) setAuthorized(!error && data === true);
    });
    return () => { active = false; };
  }, []));

  async function publish(test: boolean) {
    setBusy(true);
    setStatus('');
    try {
      const { error } = await supabase.rpc('publish_legal_update', { p_documents: documents, p_test: test });
      if (error) throw error;
      setStatus(test ? '测试提醒已发布给当前账号。彻底退出 App 后重新打开即可查看。' : '提醒已发布，将在已登录用户下次冷启动时展示。');
      setDocuments([]);
    } catch {
      setStatus('发布失败。请检查发布权限后重试。');
    } finally {
      setBusy(false);
    }
  }

  function confirmPublish() {
    Alert.alert('发布协议更新提醒', '已登录用户下次冷启动时将收到提醒。请确认所选网页已更新。', [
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
        {(authorized || __DEV__) && (
          <Pressable style={styles.action} disabled={disabled} onPress={() => setPreview(true)}>
            <Text style={{ color: disabled ? colors.textMuted : colors.primaryLight }}>预览弹窗</Text>
          </Pressable>
        )}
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
      </ScrollView>
      <LegalUpdateDialog documents={documents} visible={preview && focused}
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
});
