import { getFeedbackMedia } from '../../lib/feedbackMedia';
import { feedbackImageSource, openFeedbackAttachment } from '../../lib/feedbackAttachment';
import { localDateInput } from '../../lib/eventTime';
import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, FlatList, Alert, ActivityIndicator, Image, Modal, ScrollView, TextInput } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { sendExpoPushMessages } from '../../lib/expoPush';

type Feedback = {
  id: string;
  email: string;
  wechat: string | null;
  content: string;
  media_url: string | null;
  status: 'unread' | 'read' | 'resolved';
  created_at: string;
  reply: string | null;
  replied_at: string | null;
  replied_by_name: string | null;
};

const STATUS_DETAILS = {
  unread: { label: '未读', color: '#EF4444', icon: 'email-outline' },
  read: { label: '已读', color: '#3B82F6', icon: 'email-open-outline' },
  resolved: { label: '已解决', color: '#10B981', icon: 'check-circle-outline' },
};
const PAGE_SIZE = 25;

export default function ManageFeedbacksScreen() {
  const { colors, isDark } = useTheme();
  const { profile, user, session, hasAdminPermission } = useAuth();
  const scope = user && profile?.id === user.id && !profile.is_banned && hasAdminPermission('feedback.manage') ? user.id : null;
  
  const [feedbacks, setFeedbacks] = useState<Feedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'unread' | 'read' | 'resolved'>('all');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadedPage, setLoadedPage] = useState('');
  const pageKey = scope + ':' + activeFilter + ':' + offset;
  const list = useRef<FlatList<Feedback>>(null);
  const sendingReply = useRef(false);
  
  // Modal for detail view and status selection
  const [selectedFeedback, setSelectedFeedback] = useState<Feedback | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  
  // Image Viewer Modal
  const [activeImageUrl, setActiveImageUrl] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!scope) return;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    async function fetchFeedbacks() {
    try {
      let query = supabase
        .from('feedbacks')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
      if (activeFilter !== 'all') query = query.eq('status', activeFilter);
      const { data, error } = await query.range(offset, offset + PAGE_SIZE).abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) throw error;
      const rows = (data ?? []) as Feedback[];
      if (!rows.length && offset > 0) {
        setOffset(Math.max(0, offset - PAGE_SIZE));
        return;
      }
      setFeedbacks(rows.slice(0, PAGE_SIZE));
      setHasMore(rows.length > PAGE_SIZE);
      setLoadedPage(pageKey);
    } catch (e) {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
    }
    void fetchFeedbacks();
    return () => controller.abort();
  }, [scope, activeFilter, offset, revision, pageKey]));
  const refreshPage = () => setRevision(value => value + 1);
  const changePage = (next: number) => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setOffset(next);
  };

  const handleStatusChange = async (feedbackId: string, newStatus: 'unread' | 'read' | 'resolved') => {
    try {
      const { error } = await supabase
        .from('feedbacks')
        .update({ status: newStatus })
        .eq('id', feedbackId);

      if (error) throw error;

      setFeedbacks(prev => prev.map(f => f.id === feedbackId ? { ...f, status: newStatus } : f));
      refreshPage();
      
      // Sync local active feedback if detail modal is open
      if (selectedFeedback && selectedFeedback.id === feedbackId) {
        setSelectedFeedback(prev => prev?.id === feedbackId ? { ...prev, status: newStatus } : prev);
      }
    } catch (err: any) {
      console.error(err);
      Alert.alert('状态修改失败', err.message || '更新失败，请稍后重试。');
    }
  };

  const handleSendReply = async () => {
    if (!selectedFeedback || sendingReply.current || !scope) return;
    if (!replyText.trim()) {
      Alert.alert('提示', '请填写回复内容。');
      return;
    }

    sendingReply.current = true;
    setIsSendingReply(true);
    try {
      const { data, error } = await supabase.rpc('admin_reply_to_feedback', {
        p_feedback_id: selectedFeedback.id, p_reply: replyText.trim(),
      });
      if (error) throw error;
      const saved = data.feedback as Feedback;
      setFeedbacks(prev => prev.map(f => f.id === saved.id ? saved : f));
      setSelectedFeedback(prev => prev?.id === saved.id ? saved : prev);
      refreshPage();
      if (!data.changed) {
        Alert.alert('提示', '回复内容没有变化。');
        return;
      }
      const tokens = (data.tokens ?? []) as string[];
      if (tokens.length) {
        const result = await sendExpoPushMessages(tokens.map(to => ({
          to, title: '意见反馈回复', body: '您的意见反馈已有新回复。',
          sound: 'default' as const, data: { type: 'feedback_reply' },
        })));
        if (!result.success) {
          Alert.alert('回复成功', '回复已保存，但部分推送未能确认发送成功。');
          return;
        }
      }
      Alert.alert('回复成功', '已发送回复，反馈状态已更新为“已解决”。');
    } catch (err: any) {
      console.error(err);
      Alert.alert('发送失败', err.message || '网络错误，请重试。');
    } finally {
      sendingReply.current = false;
      setIsSendingReply(false);
    }
  };

  const handleDeleteFeedback = (feedback: Feedback) => {
    Alert.alert(
      '确认删除',
      `确定要彻底删除该条来自 ${feedback.email} 的反馈吗？此操作不可逆。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认删除',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase
                .from('feedbacks')
                .delete()
                .eq('id', feedback.id);

              if (error) throw error;

              setFeedbacks(prev => prev.filter(f => f.id !== feedback.id));
              refreshPage();
              setShowDetailModal(false);
              setSelectedFeedback(null);
              Alert.alert('已删除', '意见反馈记录已成功删除。');
            } catch (err: any) {
              console.error(err);
              Alert.alert('删除失败', err.message || '操作出错，请重试。');
            }
          }
        }
      ]
    );
  };

  const filteredFeedbacks = (scope && loadedPage === pageKey ? feedbacks : []).filter(f => {
    if (activeFilter === 'all') return true;
    return f.status === activeFilter;
  });

  const formatDateTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return localDateInput(d.toISOString());
  };

  const renderItem = ({ item }: { item: Feedback }) => {
    const statusInfo = STATUS_DETAILS[item.status] ?? STATUS_DETAILS['unread'];
    const attachments = getFeedbackMedia(item.media_url);
    const hasVideo = attachments.some((attachment) => attachment.type === 'video');

    return (
      <Pressable 
        style={[styles.itemCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
        onPress={() => {
          setSelectedFeedback(item);
          setReplyText(item.reply || '');
          setShowDetailModal(true);
          // If status is unread, automatically mark as read upon clicking
          if (item.status === 'unread') {
            handleStatusChange(item.id, 'read');
          }
        }}
      >
        <View style={styles.cardHeader}>
          <View style={styles.userInfoRow}>
            <MaterialCommunityIcons name="email-outline" size={16} color={colors.textSecondary} />
            <Text style={[styles.userEmailText, { color: colors.textPrimary }]} numberOfLines={1}>
              {item.email}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: statusInfo.color + '18', borderColor: statusInfo.color + '30' }]}>
            <Text style={[styles.statusBadgeText, { color: statusInfo.color }]}>
              {item.status === 'resolved' && item.replied_by_name ? `已解决 (${item.replied_by_name})` : statusInfo.label}
            </Text>
          </View>
        </View>

        {item.wechat && (
          <View style={styles.wechatRow}>
            <MaterialCommunityIcons name="wechat" size={14} color="#07C160" />
            <Text style={[styles.wechatText, { color: colors.textSecondary }]}>微信号: {item.wechat}</Text>
          </View>
        )}

        <Text style={[styles.cardContentPreview, { color: colors.textSecondary }]} numberOfLines={3}>
          {item.content}
        </Text>

        <View style={styles.cardFooter}>
          <Text style={[styles.dateText, { color: colors.textMuted }]}>{formatDateTime(item.created_at)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {attachments.length > 0 && (
              <View style={styles.mediaIndicator}>
                <MaterialCommunityIcons 
                  name={hasVideo ? "video-outline" : "image-outline"} 
                  size={14} 
                  color={colors.primaryLight} 
                />
                <Text style={[styles.mediaIndicatorText, { color: colors.primaryLight }]}>
                  {attachments.length > 1 ? `${attachments.length} 个附件` : hasVideo ? '附带视频' : '附带图片'}
                </Text>
              </View>
            )}
            <Text style={[styles.viewDetailText, { color: colors.primary }]}>查看详情 →</Text>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <View style={[styles.backArrow, { borderColor: colors.primaryLight }]} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>用户意见反馈管理</Text>
        <View style={styles.headerPlaceholder} />
      </View>

      {/* Filter Tabs */}
      <View style={[styles.tabsRow, { borderBottomColor: colors.border }]}>
        {(['all', 'unread', 'read', 'resolved'] as const).map(filter => {
          const isActive = activeFilter === filter;
          const label = filter === 'all' ? '全部' : STATUS_DETAILS[filter].label;
          const filterColor = filter === 'all' ? colors.primary : STATUS_DETAILS[filter].color;
          return (
            <Pressable
              key={filter}
              style={[
                styles.tabButton,
                isActive && { borderBottomColor: filterColor }
              ]}
              onPress={() => { changePage(0); setActiveFilter(filter); }}
            >
              <Text style={[
                styles.tabButtonText,
                { color: isActive ? filterColor : colors.textSecondary, fontWeight: isActive ? 'bold' : 'normal' }
              ]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {scope && loading && !refreshing && loadedPage !== pageKey ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          ref={list}
          data={filteredFeedbacks}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            refreshPage();
          }}
          ListHeaderComponent={failed ? (
            <Pressable onPress={refreshPage}><Text style={{ textAlign: 'center', color: colors.primary }}>加载失败，点击重试</Text></Pressable>
          ) : undefined}
          ListFooterComponent={scope && loadedPage === pageKey && (offset > 0 || hasMore) ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 16 }}>
              <Pressable disabled={loading || offset === 0} onPress={() => changePage(offset - PAGE_SIZE)}>
                <Text style={{ color: offset === 0 ? colors.textMuted : colors.primary }}>上一页</Text>
              </Pressable>
              <Text style={{ color: colors.textSecondary }}>第 {offset / PAGE_SIZE + 1} 页</Text>
              <Pressable disabled={loading || !hasMore} onPress={() => changePage(offset + PAGE_SIZE)}>
                <Text style={{ color: hasMore ? colors.primary : colors.textMuted }}>下一页</Text>
              </Pressable>
            </View>
          ) : undefined}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="message-outline" size={48} color={colors.textMuted} />
              <Text style={{ color: colors.textSecondary, marginTop: 8 }}>暂无该类型下的意见反馈</Text>
            </View>
          }
        />
      )}

      {/* Detail Modal */}
      <Modal
        visible={showDetailModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowDetailModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.surface }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitleText, { color: colors.textPrimary }]}>反馈详情</Text>
              <Pressable onPress={() => setShowDetailModal(false)}>
                <MaterialCommunityIcons name="close" size={24} color={colors.textPrimary} />
              </Pressable>
            </View>

            {selectedFeedback && (
              <ScrollView style={styles.modalScrollBody} contentContainerStyle={styles.modalScrollContent} showsVerticalScrollIndicator={false}>
                <View style={[styles.detailMetaCard, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
                  <View style={styles.detailMetaRow}>
                    <Text style={[styles.detailMetaLabel, { color: colors.textSecondary }]}>用户邮箱：</Text>
                    <Text style={[styles.detailMetaValue, { color: colors.textPrimary }]} selectable>{selectedFeedback.email}</Text>
                  </View>
                  {selectedFeedback.wechat && (
                    <View style={styles.detailMetaRow}>
                      <Text style={[styles.detailMetaLabel, { color: colors.textSecondary }]}>微信号码：</Text>
                      <Text style={[styles.detailMetaValue, { color: colors.textPrimary }]} selectable>{selectedFeedback.wechat}</Text>
                    </View>
                  )}
                  <View style={styles.detailMetaRow}>
                    <Text style={[styles.detailMetaLabel, { color: colors.textSecondary }]}>提交时间：</Text>
                    <Text style={[styles.detailMetaValue, { color: colors.textPrimary }]}>{formatDateTime(selectedFeedback.created_at)}</Text>
                  </View>
                </View>

                {/* Feedback Content */}
                <View style={styles.detailBodyContainer}>
                  <Text style={[styles.detailBodyTitle, { color: colors.textPrimary }]}>反馈内容：</Text>
                  <Text style={[styles.detailBodyText, { color: colors.textSecondary }]} selectable={true}>
                    {selectedFeedback.content}
                  </Text>
                </View>

                {/* Media Attachments */}
                {getFeedbackMedia(selectedFeedback.media_url).length > 0 && (
                  <View style={styles.attachmentContainer}>
                    <Text style={[styles.detailBodyTitle, { color: colors.textPrimary, marginBottom: 8 }]}>媒体附件：</Text>
                    <View style={styles.attachmentsGrid}>
                      {getFeedbackMedia(selectedFeedback.media_url).map((attachment, index) => (
                        attachment.type === 'video' ? (
                          <Pressable
                            key={attachment.url}
                            style={[styles.videoAttachmentCard, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
                            onPress={() => openFeedbackAttachment(attachment.url).catch(() => Alert.alert('无法打开附件', '请稍后重试。'))}
                          >
                            <MaterialCommunityIcons name="video-outline" size={28} color={colors.primaryLight} />
                            <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 6 }}>视频 {index + 1}</Text>
                          </Pressable>
                        ) : (
                          <Pressable key={attachment.url} onPress={() => setActiveImageUrl(attachment.url)}>
                            <Image source={feedbackImageSource(attachment.url, session?.access_token)} style={styles.attachmentImage} resizeMode="cover" />
                          </Pressable>
                        )
                      ))}
                    </View>
                  </View>
                )}

                {/* Status Switch actions */}
                <View style={[styles.statusActionsBox, { borderTopColor: colors.border }]}>
                  <Text style={[styles.detailBodyTitle, { color: colors.textPrimary, marginBottom: 12 }]}>更新处理状态：</Text>
                  <View style={styles.statusButtonsRow}>
                    {(['unread', 'read', 'resolved'] as const).map(st => {
                      const isCurrent = selectedFeedback.status === st;
                      const config = STATUS_DETAILS[st];
                      return (
                        <Pressable
                          key={st}
                          style={[
                            styles.statusActionButton,
                            { 
                              borderColor: isCurrent ? config.color : colors.border,
                              backgroundColor: isCurrent ? config.color + '15' : 'transparent',
                              borderWidth: isCurrent ? 1.5 : 1
                            }
                          ]}
                          onPress={() => handleStatusChange(selectedFeedback.id, st)}
                        >
                          <MaterialCommunityIcons name={config.icon as any} size={14} color={isCurrent ? config.color : colors.textMuted} />
                          <Text style={[
                            styles.statusActionButtonText,
                            { 
                              color: isCurrent ? config.color : colors.textSecondary,
                              fontWeight: isCurrent ? 'bold' : 'normal'
                            }
                          ]}>
                            {config.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Reply section */}
                <View style={[styles.replyContainer, { borderTopColor: colors.border }]}>
                  <Text style={[styles.detailBodyTitle, { color: colors.textPrimary, marginBottom: 8 }]}>回复用户反馈：</Text>
                  
                  {selectedFeedback.reply ? (
                    <View style={[styles.existingReplyBox, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
                      <Text style={{ fontSize: 13, color: colors.textSecondary, lineHeight: 18 }}>
                        {selectedFeedback.reply}
                      </Text>
                      {selectedFeedback.replied_at && (
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 6, alignSelf: 'flex-end' }}>
                          回复人: {selectedFeedback.replied_by_name || '管理员'} | 回复时间: {formatDateTime(selectedFeedback.replied_at)}
                        </Text>
                      )}
                    </View>
                  ) : null}

                  <TextInput
                    style={[
                      styles.replyInput, 
                      { 
                        backgroundColor: colors.surface, 
                        borderColor: colors.border, 
                        color: colors.textPrimary 
                      }
                    ]}
                    placeholder={selectedFeedback.reply ? "修改回复内容..." : "填写回复内容..."}
                    placeholderTextColor={colors.textMuted}
                    value={replyText}
                    onChangeText={setReplyText}
                    multiline={true}
                    numberOfLines={4}
                  />

                  <Pressable 
                    style={[
                      styles.replySubmitBtn, 
                      { 
                        backgroundColor: colors.primary, 
                        opacity: isSendingReply ? 0.6 : 1 
                      }
                    ]}
                    onPress={handleSendReply}
                    disabled={isSendingReply}
                  >
                    {isSendingReply ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <MaterialCommunityIcons name="send" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                        <Text style={{ color: '#FFFFFF', fontWeight: 'bold', fontSize: 14 }}>
                          {selectedFeedback.reply ? "更新回复" : "发送回复"}
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>

                {/* Delete button */}
                <Pressable 
                  style={[styles.deleteRecordBtn, { borderColor: colors.error }]} 
                  onPress={() => handleDeleteFeedback(selectedFeedback)}
                >
                  <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.error} style={{ marginRight: 6 }} />
                  <Text style={[styles.deleteRecordBtnText, { color: colors.error }]}>删除该条反馈记录</Text>
                </Pressable>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Image Zoom Modal */}
      <Modal
        visible={!!activeImageUrl}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setActiveImageUrl(null)}
      >
        <Pressable style={styles.imageOverlay} onPress={() => setActiveImageUrl(null)}>
          {activeImageUrl && (
            <Image source={feedbackImageSource(activeImageUrl, session?.access_token)} style={styles.zoomImage} resizeMode="contain" />
          )}
          <Pressable style={styles.closeZoomBtn} onPress={() => setActiveImageUrl(null)}>
            <MaterialCommunityIcons name="close" size={24} color="#FFFFFF" />
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  backButton: {
    paddingVertical: 8,
    paddingRight: 16,
  },
  backArrow: {
    width: 10,
    height: 10,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '45deg' }],
    marginHorizontal: 8,
    marginVertical: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  headerPlaceholder: {
    width: 50,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabsRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    height: 48,
  },
  tabButton: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  tabButtonText: {
    fontSize: 14,
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  itemCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  userInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    marginRight: 16,
  },
  userEmailText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  wechatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -4,
  },
  wechatText: {
    fontSize: 12,
  },
  cardContentPreview: {
    fontSize: 14,
    lineHeight: 20,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  dateText: {
    fontSize: 12,
  },
  mediaIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  mediaIndicatorText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  viewDetailText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  emptyContainer: {
    padding: 40,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    marginTop: 60,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    height: '85%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
  modalHeader: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },
  modalTitleText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  modalScrollBody: {
    flex: 1,
  },
  modalScrollContent: {
    padding: 20,
    gap: 20,
    paddingBottom: 40,
  },
  detailMetaCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailMetaLabel: {
    fontSize: 13,
    width: 72,
  },
  detailMetaValue: {
    fontSize: 14,
    fontWeight: 'bold',
    flex: 1,
  },
  detailBodyContainer: {
    gap: 8,
  },
  detailBodyTitle: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  detailBodyText: {
    fontSize: 15,
    lineHeight: 22,
  },
  attachmentContainer: {
    width: '100%',
  },
  attachmentsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  videoAttachmentCard: {
    width: 120,
    height: 120,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  attachmentImage: {
    width: 120,
    height: 120,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
  statusActionsBox: {
    paddingTop: 16,
    borderTopWidth: 1,
  },
  statusButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statusActionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
  },
  statusActionButtonText: {
    fontSize: 13,
  },
  deleteRecordBtn: {
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
  },
  deleteRecordBtnText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  imageOverlay: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoomImage: {
    width: '100%',
    height: '100%',
  },
  closeZoomBtn: {
    position: 'absolute',
    top: 50,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  replyContainer: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
  },
  existingReplyBox: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  replyInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    minHeight: 80,
    fontSize: 14,
    textAlignVertical: 'top',
    marginBottom: 12,
  },
  replySubmitBtn: {
    height: 40,
    borderRadius: 8,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
});
