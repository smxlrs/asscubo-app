import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';

type Props = {
  starred: boolean;
  onFavorite?: () => void;
  onShare?: () => void;
  onRefresh: () => void;
  refreshing?: boolean;
};

export default function TrainDetailMenu({ starred, onFavorite, onShare, onRefresh, refreshing }: Props) {
  const { colors, language } = useTheme();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const pending = useRef<(() => void) | undefined>(undefined);
  const progress = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  useEffect(() => () => progress.stopAnimation(), [progress]);
  const labels = {
    zh: ['更多选项', '收藏', '取消收藏', '分享', '刷新'],
    'zh-Hant': ['更多選項', '收藏', '取消收藏', '分享', '重新整理'],
    en: ['More options', 'Favorite', 'Remove favorite', 'Share', 'Refresh'],
    it: ['Altre opzioni', 'Preferiti', 'Rimuovi dai preferiti', 'Condividi', 'Aggiorna'],
  }[language];
  const close = (action?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(progress, { toValue: 0, duration: 130, useNativeDriver: true }).start(({ finished }) => {
      if (!finished) return;
      if (Platform.OS === 'ios') pending.current = action;
      setVisible(false);
      if (Platform.OS !== 'ios' && action) requestAnimationFrame(action);
    });
  };
  const open = () => {
    closing.current = false;
    progress.setValue(0);
    setVisible(true);
  };
  const item = (name: keyof typeof MaterialIcons.glyphMap, label: string, action?: () => void) => (
    <Pressable accessibilityRole="button" disabled={!action} style={styles.item} onPress={() => close(action)}>
      <MaterialIcons name={name} size={22} color={action ? colors.primaryLight : colors.textMuted} />
      <Text style={{ color: action ? colors.textPrimary : colors.textMuted }}>{label}</Text>
    </Pressable>
  );
  return (
    <>
      <Pressable style={styles.trigger} accessibilityRole="button" accessibilityLabel={labels[0]} accessibilityState={{ expanded: visible }} onPress={open}>
        <MaterialIcons name="more-horiz" size={24} color={colors.primaryLight} />
      </Pressable>
      <Modal visible={visible} transparent animationType="none" statusBarTranslucent onShow={() => {
        if (!closing.current) Animated.timing(progress, { toValue: 1, duration: 170, useNativeDriver: true }).start();
      }} onRequestClose={() => close()} onDismiss={() => { const action = pending.current; pending.current = undefined; action?.(); }}>
        <View style={StyleSheet.absoluteFill}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessible={false} />
          <Animated.View style={[styles.panel, { top: insets.top + 56, backgroundColor: colors.surface, borderColor: colors.border, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }] }]}>
            {item(starred ? 'star' : 'star-border', starred ? labels[2] : labels[1], onFavorite)}
            {item('share', labels[3], onShare)}
            {item('refresh', labels[4], refreshing ? undefined : onRefresh)}
          </Animated.View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  panel: { position: 'absolute', right: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingVertical: 4, elevation: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 8 },
  item: { minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
