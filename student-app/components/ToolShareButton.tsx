import React from 'react';
import { Pressable, Share, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { withToolSharePreview } from '../lib/articleLinks';

export function shareTool(title: string, url: string, language: string) {
  void Share.share({ title, message: `${title}\n\n${withToolSharePreview(url, title, language)}` }).catch(() => undefined);
}

export default function ToolShareButton({ title, url, filled = false }: { title: string; url: string; filled?: boolean }) {
  const { colors, language } = useTheme();
  const label = { zh: '分享', 'zh-Hant': '分享', en: 'Share', it: 'Condividi' }[language];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={filled ? { backgroundColor: colors.primary, borderColor: colors.primary, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, alignItems: 'center' } : { padding: 8 }} onPress={() => shareTool(title, url, language)}>
      {filled ? <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: 'bold' }}>{label}</Text> : <MaterialIcons name="share" size={22} color={colors.primary} />}
    </Pressable>
  );
}
