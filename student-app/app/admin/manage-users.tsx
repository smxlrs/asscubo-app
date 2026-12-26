import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';

import { RegisteredUserAvatar } from '../../components/admin/RegisteredUserAvatar';

type UserProfile = {
  id: string;
  name: string | null;
  avatar_url: string | null;
  email: string;
  role: 'student' | 'admin' | 'super_admin';
  has_push_token: boolean;
  is_banned: boolean;
  created_at: string;
};

const PAGE_SIZE = 25;

export default function ManageUsersScreen() {
  const { colors } = useTheme();
  const { user, profile } = useAuth();
  const scope = user && profile?.id === user.id && !profile.is_banned && ['admin', 'super_admin'].includes(profile.role)
    ? user.id + ':' + profile.role : null;
  const [results, setResults] = useState<{ scope: string; query: string; offset: number; users: UserProfile[]; hasMore: boolean } | null>(null);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const list = useRef<FlatList<UserProfile>>(null);
  const search = query.trim();
  const page = results && results.scope === scope && results.query === search && results.offset === offset ? results : null;

  useFocusEffect(useCallback(() => {
    if (!scope) return;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('admin_list_registered_users', {
          p_search: search, p_offset: offset, p_limit: PAGE_SIZE + 1,
        }).abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw error;
        const rows = (data || []) as UserProfile[];
        if (rows.length === 0 && offset > 0) {
          setOffset(Math.max(0, offset - PAGE_SIZE));
          return;
        }
        setResults({ scope, query: search, offset, users: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, search ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [scope, search, offset, refresh]));

  const changeQuery = (value: string) => {
    setOffset(0);
    setQuery(value);
  };

  const changePage = (next: number) => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setOffset(next);
  };

  const renderUser = ({ item }: { item: UserProfile }) => {
    const roleLabel = item.role === 'super_admin' ? '超级管理员' : item.role === 'admin' ? '管理员' : '普通用户';
    const roleColor = item.role === 'super_admin' ? '#D97706' : item.role === 'admin' ? colors.primaryLight : colors.textSecondary;
    const hasPush = item.has_push_token;

    return (
      <Pressable
        style={({ pressed }) => [
          styles.userRow,
          { backgroundColor: colors.surface, borderBottomColor: colors.border, opacity: pressed ? 0.65 : 1 },
        ]}
        onPress={() => router.push({ pathname: '/admin/manage-user/[userId]', params: { userId: item.id } })}
      >
        <View style={[styles.avatar, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
          <RegisteredUserAvatar key={item.avatar_url || ''} uri={item.avatar_url} size={27} color={colors.textSecondary} />
        </View>
        <View style={styles.userCopy}>
          <Text style={[styles.userName, { color: colors.textPrimary }]} numberOfLines={1}>{item.name || '未设置昵称'}</Text>
          <Text style={[styles.email, { color: colors.textSecondary }]} numberOfLines={1}>{item.email}</Text>
          <View style={styles.badges}>
            <View style={[styles.roleBadge, { backgroundColor: roleColor + '18' }]}>
              <Text style={[styles.roleText, { color: roleColor }]}>{roleLabel}</Text>
            </View>
            {item.is_banned && (
              <View style={[styles.roleBadge, { backgroundColor: '#EF444418' }]}>
                <Text style={[styles.roleText, { color: '#EF4444' }]}>已封禁</Text>
              </View>
            )}
            <View style={[styles.roleBadge, { backgroundColor: hasPush ? colors.primary + '18' : colors.surfaceElevated }]}>
              <Text style={[styles.roleText, { color: hasPush ? colors.primary : colors.textMuted }]}>
                推送{hasPush ? '已开启' : '未开启'}
              </Text>
            </View>
          </View>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={24} color={colors.textMuted} />
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable style={styles.headerButton} onPress={() => router.back()}>
          <MaterialCommunityIcons name="chevron-left" size={28} color={colors.primaryLight} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>已注册用户管理</Text>
        <View style={styles.headerButton} />
      </View>

      <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <MaterialCommunityIcons name="magnify" size={20} color={colors.textSecondary} />
        <TextInput
          style={[styles.searchInput, { color: colors.textPrimary }]}
          placeholder="搜索昵称或邮箱"
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={changeQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {query.length > 0 && (
          <Pressable onPress={() => changeQuery('')} hitSlop={8}>
            <MaterialCommunityIcons name="close-circle" size={18} color={colors.textMuted} />
          </Pressable>
        )}
      </View>

      {scope && loading && !page ? (
        <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>
      ) : (
        <FlatList
          ref={list}
          data={page?.users || []}
          renderItem={renderUser}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshing={loading && !!page}
          onRefresh={() => setRefresh(count => count + 1)}
          ListHeaderComponent={failed ? (
            <Pressable onPress={() => setRefresh(count => count + 1)} accessibilityRole="button">
              <Text style={[styles.emptyText, { color: colors.primary }]}>加载失败，点击重试</Text>
            </Pressable>
          ) : undefined}
          ListEmptyComponent={scope && !failed ? <Text style={[styles.emptyText, { color: colors.textSecondary }]}>没有匹配的用户</Text> : undefined}
          ListFooterComponent={page && (offset > 0 || page.hasMore) ? (
            <View style={styles.paging}>
              <Pressable disabled={loading || offset === 0} onPress={() => changePage(offset - PAGE_SIZE)} accessibilityRole="button">
                <Text style={{ color: offset === 0 ? colors.textMuted : colors.primary }}>上一页</Text>
              </Pressable>
              <Text style={{ color: colors.textSecondary }}>第 {offset / PAGE_SIZE + 1} 页</Text>
              <Pressable disabled={loading || !page.hasMore} onPress={() => changePage(offset + PAGE_SIZE)} accessibilityRole="button">
                <Text style={{ color: page.hasMore ? colors.primary : colors.textMuted }}>下一页</Text>
              </Pressable>
            </View>
          ) : undefined}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1 },
  headerButton: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  searchBox: { margin: 16, marginBottom: 8, height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: 32 },
  userRow: { minHeight: 88, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 50, height: 50, borderRadius: 25, borderWidth: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  paging: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', padding: 18 },
  userCopy: { flex: 1, minWidth: 0, marginHorizontal: 12 },
  userName: { fontSize: 16, fontWeight: '700' },
  email: { fontSize: 12, marginTop: 2 },
  badges: { flexDirection: 'row', gap: 6, marginTop: 7 },
  roleBadge: { borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3 },
  roleText: { fontSize: 10, fontWeight: '700' },
  emptyText: { textAlign: 'center', paddingTop: 48 },
});
