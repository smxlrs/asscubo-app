import React from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../context/ThemeContext';
import { customAlertStyles } from './CustomAlertModal';

export type LegalDocument = 'privacy' | 'terms';

const copy = {
  zh: {
    titles: ['隐私政策已更新', '用户协议已更新', '隐私政策和用户协议已更新'],
    privacy: '《隐私政策》', terms: '《用户协议》', join: '和',
    before: '我们于近期更新了', after: '，请您查阅。',
    note: '如不同意，您可以退出登录并继续浏览公开内容。',
    agree: '我同意', decline: '我不同意并退出登录', error: '操作暂未完成，请重试。',
  },
  'zh-Hant': {
    titles: ['隱私政策已更新', '使用者協議已更新', '隱私政策和使用者協議已更新'],
    privacy: '《隱私政策》', terms: '《使用者協議》', join: '和',
    before: '我們近期更新了', after: '，請您查閱。',
    note: '如不同意，您可以登出並繼續瀏覽公開內容。',
    agree: '我同意', decline: '我不同意並登出', error: '操作尚未完成，請重試。',
  },
  en: {
    titles: ['Privacy Policy updated', 'Terms of Service updated', 'Privacy Policy and Terms of Service updated'],
    privacy: 'Privacy Policy', terms: 'Terms of Service', join: ' and our ',
    before: 'We recently updated our ', after: '. Please review the updated information.',
    note: 'If you do not agree, you can sign out and continue browsing public content.',
    agree: 'I agree', decline: 'I disagree and want to sign out', error: 'The action could not be completed. Please try again.',
  },
  it: {
    titles: ['Informativa sulla privacy aggiornata', 'Condizioni d’uso aggiornate', 'Informativa sulla privacy e condizioni d’uso aggiornate'],
    privacy: 'l’informativa sulla privacy', terms: 'le condizioni d’uso', join: ' e ',
    before: 'Abbiamo aggiornato di recente ', after: '. Ti invitiamo a consultare le modifiche.',
    note: 'Se non accetti, puoi uscire dall’account e continuare a consultare i contenuti pubblici.',
    agree: 'Accetto', decline: 'Non accetto ed esco', error: 'Operazione non completata. Riprova.',
  },
} as const;

export function LegalUpdateDialog({ documents, visible, action, error, onAgree, onDecline }: {
  documents: LegalDocument[];
  visible: boolean;
  action?: 'agree' | 'decline';
  error?: boolean;
  onAgree: () => void;
  onDecline: () => void;
}) {
  const { colors, isDark, language } = useTheme();
  const labels = copy[language] ?? copy.zh;
  const busy = action !== undefined;
  const declineColor = isDark ? '#949494' : '#566175';
  if (!documents.length) return null;

  const renderLink = (document: LegalDocument) => (
    <Text
      accessibilityRole="link"
      style={{ color: colors.primaryLight, textDecorationLine: 'underline' }}
      onPress={() => {
        if (!busy) router.push(document === 'privacy' ? '/about/privacy' : '/about/terms');
      }}
    >
      {labels[document]}
    </Text>
  );
  const privacy = documents.includes('privacy');
  const terms = documents.includes('terms');
  const title = labels.titles[privacy && terms ? 2 : privacy ? 0 : 1];
  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      <View style={[customAlertStyles.overlay, styles.overlay]}>
        <View accessibilityViewIsModal style={[customAlertStyles.alertCard, styles.card, { backgroundColor: colors.surfaceElevated }]}>
          <ScrollView bounces={false}>
            <Text accessibilityRole="header" style={[customAlertStyles.titleText, styles.title, { color: colors.textPrimary }]}>{title}</Text>
            <Text style={[customAlertStyles.messageText, styles.message, { color: colors.textSecondary }]}>
              {labels.before}{privacy && renderLink('privacy')}{privacy && terms && labels.join}{terms && renderLink('terms')}{labels.after}
              {'\n'}{labels.note}
            </Text>
            {error && <Text accessibilityRole="alert" style={{ color: colors.error }}>{labels.error}</Text>}
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={onAgree} style={styles.action}>
                {action === 'agree' ? <ActivityIndicator color={colors.primaryLight} /> : (
                  <Text style={[customAlertStyles.buttonText, { color: colors.primaryLight }]}>{labels.agree}</Text>
                )}
              </Pressable>
              <Pressable accessibilityRole="button" disabled={busy} onPress={onDecline} style={styles.action}>
                {action === 'decline' ? <ActivityIndicator color={declineColor} /> : (
                  <Text style={[customAlertStyles.buttonText, { color: declineColor }]}>{labels.decline}</Text>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { opacity: 1 },
  card: { maxWidth: 376, maxHeight: '85%', transform: [{ scale: 1 }] },
  title: { marginBottom: 14 },
  message: { textAlign: 'left' },
  actions: { alignItems: 'flex-end', gap: 4, marginTop: 8 },
  action: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-end' },
});
