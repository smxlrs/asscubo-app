import React, { useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Image, Modal, TextInput } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { avatarImageSource } from '../../lib/avatarImageSource';
import { useTheme } from '../../context/ThemeContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { showCustomAlert } from '../../lib/customAlert';
import { appAlert as Alert } from '../../lib/appAlert';

const LOCALIZED = {
  zh: {
    headerTitle: '个人资料',
    baseInfo: '基本信息',
    nickname: '昵称',
    email: '邮箱',
    notSet: '未设置',
    editProfileBtn: '修改个人资料',
    accountManage: '账号管理',
    logout: '退出登录',
    deleteAccount: '注销并删除账户',
    confirmLogoutTitle: '确认退出',
    confirmLogoutMsg: '您确定要退出登录吗？',
    confirmDeleteTitle: '⚠️ 危险操作',
    confirmDeleteMsg: '注销后，您的账号和相关个人资料将被删除，且无法恢复。有关数据删除和保留的范围，请参阅{link}。',
    deleteNotice: '《注销说明》',
    deleteVerifyTitle: '安全验证',
    deleteVerifyMsg: '为了您的账户安全，我们需要向您的邮箱发送一个安全验证码以确认身份。',
    sendOtp: '发送验证码',
    sendOtpErrorMsg: '无法发送验证码，请稍后再试。',
    enterOtpTitle: '请输入完整的 6 位验证码。',
    otpCodeError: '验证码无效或已过期。连续失败 5 次后，请等待 15 分钟再试。',
    deleteSuccess: '注销成功',
    deleteSuccessMsg: '您的账号已删除。',
    deleteFail: '验证失败',
    deleteFailMsg: '无法完成账户删除，请联系管理员或重试。',
    modalTitle: '安全身份验证',
    modalSub: '我们已向您的邮箱 {email} 发送了一个 6 位验证码，请在 10 分钟内输入以确认注销账户。',
    confirmDeleteBtn: '确认注销',
    cssaCardBtn: '查看我的学联卡',
    cssaCardMsg: '该功能正在开发中，敬请期待！',
  },
  'zh-Hant': {
    headerTitle: '個人資料',
    baseInfo: '基本資訊',
    nickname: '暱稱',
    email: '郵箱',
    notSet: '未設置',
    editProfileBtn: '修改個人資料',
    accountManage: '帳號管理',
    logout: '退出登錄',
    deleteAccount: '注銷並刪除帳戶',
    confirmLogoutTitle: '確認退出',
    confirmLogoutMsg: '您確定要退出登錄嗎？',
    confirmDeleteTitle: '⚠️ 危險操作',
    confirmDeleteMsg: '註銷後，您的帳號和相關個人資料將被刪除，且無法恢復。有關資料刪除和保留的範圍，請參閱{link}。',
    deleteNotice: '《註銷說明》',
    deleteVerifyTitle: '安全驗證',
    deleteVerifyMsg: '為了您的帳戶安全，我們需要向您的郵箱發送一個安全驗證碼以確認身份。',
    sendOtp: '發送驗證碼',
    sendOtpErrorMsg: '無法發送驗證碼，請稍後再試。',
    enterOtpTitle: '請輸入完整的 6 位驗證碼。',
    otpCodeError: '驗證碼無效或已過期。連續失敗 5 次後，請等待 15 分鐘再試。',
    deleteSuccess: '注銷成功',
    deleteSuccessMsg: '您的帳號已刪除。',
    deleteFail: '驗證失敗',
    deleteFailMsg: '無法完成帳戶刪除，請聯繫管理員或重試。',
    modalTitle: '安全身份驗證',
    modalSub: '我們已向您的郵箱 {email} 發送了一個 6 位驗證碼，請在 10 分鐘內輸入以確認註銷帳戶。',
    confirmDeleteBtn: '確認注銷',
    cssaCardBtn: '查看我的學聯卡',
    cssaCardMsg: '該功能正在開發中，敬請期待！',
  },
  en: {
    headerTitle: 'Profile Details',
    baseInfo: 'Basic Info',
    nickname: 'Nickname',
    email: 'Email',
    notSet: 'Not Set',
    editProfileBtn: 'Edit Profile Details',
    accountManage: 'Account Management',
    logout: 'Logout',
    deleteAccount: 'Delete Account',
    confirmLogoutTitle: 'Confirm Logout',
    confirmLogoutMsg: 'Are you sure you want to log out?',
    confirmDeleteTitle: '⚠️ Dangerous Action',
    confirmDeleteMsg: 'Your account and related profile information will be deleted and cannot be restored. For details on what is deleted or retained, see the {link}.',
    deleteNotice: 'Account Deletion Notice',
    deleteVerifyTitle: 'Security Verification',
    deleteVerifyMsg: 'For your account security, we need to send a verification code to your email to confirm your identity.',
    sendOtp: 'Send Verification Code',
    sendOtpErrorMsg: 'Unable to send verification code, please try again later.',
    enterOtpTitle: 'Please enter a complete 6-digit verification code.',
    otpCodeError: 'The code is invalid or expired. After 5 failed attempts, wait 15 minutes before trying again.',
    deleteSuccess: 'Account Deleted',
    deleteSuccessMsg: 'Your account has been deleted.',
    deleteFail: 'Verification Failed',
    deleteFailMsg: 'Unable to complete account deletion, please contact support or try again.',
    modalTitle: 'Security Reauthentication',
    modalSub: 'We have sent a 6-digit verification code to your email {email}. Enter it within 10 minutes to confirm account deletion.',
    confirmDeleteBtn: 'Confirm Deletion',
    cssaCardBtn: 'View My CSSA Card',
    cssaCardMsg: 'This feature is under development.',
  },
  it: {
    headerTitle: 'Dettagli Profilo',
    baseInfo: 'Informazioni di Base',
    nickname: 'Nickname',
    email: 'Email',
    notSet: 'Non Impostato',
    editProfileBtn: 'Modifica Profilo',
    accountManage: 'Gestione Account',
    logout: 'Disconnetti',
    deleteAccount: 'Elimina Account',
    confirmLogoutTitle: 'Conferma Uscita',
    confirmLogoutMsg: 'Sei sicuro di voler uscire?',
    confirmDeleteTitle: '⚠️ Azione Pericolosa',
    confirmDeleteMsg: 'Il tuo account e i relativi dati del profilo saranno eliminati e non potranno essere ripristinati. Per informazioni sui dati eliminati o conservati, consulta le {link}.',
    deleteNotice: 'istruzioni per l’eliminazione dell’account',
    deleteVerifyTitle: 'Verifica di Sicurezza',
    deleteVerifyMsg: 'Per la sicurezza del tuo account, dobbiamo inviare un codice di verifica alla tua email per confermare la tua identità.',
    sendOtp: 'Invia Codice di Verifica',
    sendOtpErrorMsg: 'Impossibile inviare il codice di verifica, riprova più tardi.',
    enterOtpTitle: 'Inserisci un codice di verifica a 6 cifre completo.',
    otpCodeError: 'Codice non valido o scaduto. Dopo 5 tentativi falliti, attendi 15 minuti prima di riprovare.',
    deleteSuccess: 'Account Eliminato',
    deleteSuccessMsg: 'Il tuo account è stato eliminato.',
    deleteFail: 'Verifica Fallita',
    deleteFailMsg: 'Impossibile completare l\'eliminazione dell\'account, contatta l\'assistenza o riprova.',
    modalTitle: 'Verifica di Sicurezza',
    modalSub: 'Abbiamo inviato un codice di verifica a 6 cifre alla tua email {email}. Inseriscilo entro 10 minuti per confermare l\'eliminazione dell\'account.',
    confirmDeleteBtn: 'Conferma Eliminazione',
    cssaCardBtn: 'Vedi Tessera ASSCUBO',
    cssaCardMsg: 'Servizio in fase di sviluppo.',
  }
};

export default function ProfileScreen() {
  const { user, profile, session, signOut, refreshProfile } = useAuth();
  const { colors, t, language } = useTheme();
  const localized = LOCALIZED[language as keyof typeof LOCALIZED] || LOCALIZED.zh;

  const [deleting, setDeleting] = React.useState(false);
  const [deleteStep, setDeleteStep] = React.useState<'confirm' | 'send' | 'verify' | null>(null);
  const [noticePrefix, noticeSuffix] = localized.confirmDeleteMsg.split('{link}');
  const [otpToken, setOtpToken] = React.useState('');
  const [otpError, setOtpError] = React.useState<string | null>(null);
  const [verifying, setVerifying] = React.useState(false);

  useFocusEffect(
    useCallback(() => {
      refreshProfile().catch(console.error);
    }, [])
  );

  const handleSignOut = async () => {
    showCustomAlert(localized.confirmLogoutTitle, localized.confirmLogoutMsg, [
      { text: t('cancel') || '取消', style: 'cancel' },
      {
        text: t('confirm') || '确定',
        style: 'destructive',
        onPress: async () => {
          try {
            await signOut();
            router.replace('/(tabs)');
          } catch (err) {
            console.error('Logout error:', err);
          }
        }
      }
    ], { messageAlign: 'left', buttonPresentation: 'text', textButtonAlignment: 'end' });
  };

  const handleDeleteAccount = () => {
    setOtpError(null);
    setDeleteStep('confirm');
  };

  const handleSendDeletionCode = async () => {
    setDeleting(true);
    setOtpError(null);
    try {
      const { error } = await supabase.auth.reauthenticate();
      if (error) throw error;

      setOtpToken('');
      setDeleteStep('verify');
    } catch (error) {
      console.error('Reauthenticate error:', error);
      setOtpError(localized.sendOtpErrorMsg);
    } finally {
      setDeleting(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (otpToken.length !== 6) {
      setOtpError(localized.enterOtpTitle);
      return;
    }
    
    setVerifying(true);
    try {
      const { data: deleted, error: deleteError } = await supabase.rpc('delete_user_account', { p_nonce: otpToken });
      if (deleteError) throw deleteError;
      if (deleted !== true) throw new Error(localized.otpCodeError);
      
      setDeleteStep(null);
      await signOut();
      showCustomAlert(
        localized.deleteSuccess,
        localized.deleteSuccessMsg,
        [{ text: t('confirm') || '确定', onPress: () => router.replace('/(tabs)') }],
        { messageAlign: 'left', buttonPresentation: 'text' }
      );
    } catch (err: any) {
      console.error('Delete account flow error:', err);
      showCustomAlert(
        localized.deleteFail,
        err.message || localized.deleteFailMsg,
        [{ text: t('confirm') || '确定' }],
        { messageAlign: 'left', buttonPresentation: 'text' }
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleCssaCardTap = () => {
    Alert.alert(t('tip') || '提示', localized.cssaCardMsg);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <MaterialCommunityIcons name="chevron-left" size={28} color={colors.primaryLight} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>{localized.headerTitle}</Text>
        <View style={styles.headerPlaceholder} />
      </View>

      <ScrollView style={styles.content}>
        {/* Avatar Area */}
        <View style={styles.avatarSection}>
          <View style={styles.avatarWrapper}>
            <View style={[styles.avatarContainer, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
              {profile?.avatar_url ? (
                <Image source={avatarImageSource(profile.avatar_url, session?.access_token)} style={styles.avatarImage} />
              ) : (
                <MaterialCommunityIcons name="account" size={60} color={colors.textSecondary} />
              )}
            </View>
          </View>
        </View>

        {/* Form Fields */}
        <View style={styles.sectionHeaderContainer}>
          <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>{localized.baseInfo}</Text>
        </View>
        
        <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* Nickname */}
          <View style={[styles.row, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>{localized.nickname}</Text>
            <Text style={[styles.valueText, { color: colors.textPrimary }]}>{profile?.name || localized.notSet}</Text>
          </View>

          {/* Email */}
          <View style={styles.row}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>{localized.email}</Text>
            <Text style={[styles.valueText, { color: colors.textPrimary }]}>{user?.email || localized.notSet}</Text>
          </View>
        </View>

        {/* CSSA Card Button */}
        <View style={{ paddingHorizontal: 16, marginTop: 24 }}>
          <Pressable
            style={[styles.editButton, { backgroundColor: colors.primary }]}
            onPress={handleCssaCardTap}
          >
            <Text style={styles.editButtonText}>{localized.cssaCardBtn}</Text>
          </Pressable>
        </View>

        {/* Dangerous Area */}
        <View style={styles.sectionHeaderContainer}>
          <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>{localized.accountManage}</Text>
        </View>

        <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border, marginBottom: 40 }]}>
          {/* Edit Profile */}
          <Pressable
            style={[styles.rowPressable, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
            onPress={() => router.push('/settings/edit-profile')}
          >
            <MaterialCommunityIcons name="account-edit-outline" size={20} color={colors.textSecondary} style={{ marginRight: 8 }} />
            <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{localized.editProfileBtn}</Text>
            <Text style={[styles.arrow, { color: colors.textMuted }]}>›</Text>
          </Pressable>

          {/* Logout */}
          <Pressable
            style={[styles.rowPressable, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
            onPress={handleSignOut}
          >
            <MaterialCommunityIcons name="logout" size={20} color={colors.error} style={{ marginRight: 8 }} />
            <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{localized.logout}</Text>
            <Text style={[styles.arrow, { color: colors.textMuted }]}>›</Text>
          </Pressable>

          {/* Delete Account */}
          <Pressable
            style={styles.rowPressable}
            onPress={handleDeleteAccount}
            disabled={deleting}
          >
            {deleting ? (
              <ActivityIndicator color={colors.error} size="small" style={{ marginRight: 8 }} />
            ) : (
              <MaterialCommunityIcons name="account-remove-outline" size={20} color={colors.error} style={{ marginRight: 8 }} />
            )}
            <Text style={[styles.rowLabel, { color: colors.error }]}>{localized.deleteAccount}</Text>
            <Text style={[styles.arrow, { color: colors.textMuted }]}>›</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Account deletion confirmation and email verification */}
      <Modal
        visible={deleteStep !== null}
        transparent={true}
        animationType="fade"
        onRequestClose={() => {
          if (!deleting && !verifying) setDeleteStep(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
              {deleteStep === 'confirm' ? localized.confirmDeleteTitle.replace(/^⚠️\s*/, '') :
                deleteStep === 'send' ? localized.deleteVerifyTitle : localized.modalTitle}
            </Text>
            <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
              {deleteStep === 'confirm' ? (
                <>
                  {noticePrefix}
                  <Text
                    accessibilityRole="link"
                    style={[styles.noticeLink, { color: colors.primaryLight }]}
                    onPress={() => {
                      setDeleteStep(null);
                      router.push('/about/delete-account');
                    }}
                  >
                    {localized.deleteNotice}
                  </Text>
                  {noticeSuffix}
                </>
              ) : deleteStep === 'send' ? localized.deleteVerifyMsg : localized.modalSub.replace('{email}', user?.email || '')}
            </Text>
            
            {deleteStep === 'verify' ? <TextInput
              style={[
                styles.otpInput,
                otpError && styles.otpInputWithError,
                { 
                  color: colors.textPrimary,
                  borderColor: otpError ? colors.error : colors.border,
                  backgroundColor: colors.surfaceElevated,
                }
              ]}
              placeholder="000000"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              maxLength={6}
              value={otpToken}
              onChangeText={(value) => {
                setOtpToken(value);
                if (otpError) setOtpError(null);
              }}
              autoFocus={true}
              editable={!verifying}
            /> : null}
            {otpError ? <Text style={[styles.otpErrorText, { color: colors.error }]}>{otpError}</Text> : null}

            <View style={styles.modalButtons}>
              <Pressable
                style={styles.modalButton}
                onPress={() => setDeleteStep(null)}
                disabled={deleting || verifying}
              >
                <Text style={[styles.modalButtonText, { color: colors.textSecondary }]}>{t('cancel') || '取消'}</Text>
              </Pressable>
              
              <Pressable
                style={styles.modalButton}
                onPress={deleteStep === 'confirm' ? () => setDeleteStep('send') :
                  deleteStep === 'send' ? handleSendDeletionCode : handleVerifyOtp}
                disabled={deleting || verifying}
              >
                {deleting || verifying ? (
                  <ActivityIndicator color={colors.error} size="small" />
                ) : (
                  <Text style={[styles.modalButtonText, { color: colors.error }]}>
                    {deleteStep === 'confirm' ? t('confirm') : deleteStep === 'send' ? localized.sendOtp : localized.confirmDeleteBtn}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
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
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  headerPlaceholder: {
    width: 28,
  },
  content: {
    flex: 1,
  },
  avatarSection: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatarContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: 100,
    height: 100,
  },
  sectionHeaderContainer: {
    marginLeft: 16,
    marginTop: 20,
    marginBottom: 6,
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  section: {
    borderRadius: 12,
    borderWidth: 1,
    marginHorizontal: 16,
    overflow: 'hidden',
  },
  row: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  rowPressable: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  label: {
    width: 60,
    fontSize: 15,
  },
  valueText: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  rowLabel: {
    flex: 1,
    fontSize: 15,
  },
  arrow: {
    fontSize: 18,
  },
  editButton: {
    height: 48,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  modalContent: {
    width: '100%',
    maxWidth: 376,
    borderRadius: 20,
    paddingTop: 20,
    paddingBottom: 13,
    paddingHorizontal: 24,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: 'bold',
    marginBottom: 8,
    lineHeight: 27,
    textAlign: 'left',
  },
  modalSub: {
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'left',
    marginBottom: 18,
  },
  noticeLink: { fontWeight: '700', textDecorationLine: 'underline' },
  otpInput: {
    width: '100%',
    height: 52,
    borderWidth: 1,
    borderRadius: 8,
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    letterSpacing: 8,
    marginBottom: 18,
    paddingHorizontal: 12,
  },
  otpInputWithError: {
    marginBottom: 4,
  },
  otpErrorText: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  modalButtons: {
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'flex-end',
    gap: 32,
    marginTop: 12,
  },
  modalButton: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
