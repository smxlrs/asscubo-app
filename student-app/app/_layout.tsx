import { checkStoreUpdateOnColdStart } from '../lib/storeUpdate';
import React, { useEffect, useState, useRef } from 'react';
import { initLogger, recordDebugEvent } from '../lib/logger';
initLogger();
import { Stack, router, usePathname, useRootNavigationState, ThemeProvider as NavigationProvider, DefaultTheme, DarkTheme } from 'expo-router';
import { createNotificationResponseQueue } from '../lib/notificationNavigation';
import { UsageAnalyticsObserver } from '../components/UsageAnalyticsObserver';
import { StatusBar } from 'expo-status-bar';
import { AppState, Platform, BackHandler, ToastAndroid, View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CustomAlertModal } from '../components/CustomAlertModal';
import { LegalUpdateObserver } from '../components/LegalUpdateObserver';

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync().catch((err) => {
  console.warn('Error calling SplashScreen.preventAutoHideAsync():', err);
});
let Notifications: any = null;
try {
  Notifications = require('expo-notifications');
} catch (e) {
  console.log('expo-notifications is not supported in this environment (e.g. Expo Go on Android SDK 53+)');
}

import * as Device from 'expo-device';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { syncPushDevice, retryPendingPushSync } from '../lib/pushDevice';
import { createPushRegistrationScheduler } from '../lib/pushRegistration';
import { isRomeQuietHours } from '../lib/romeTime';
import { getSavedQuickActionIds, registerQuickActions } from '../lib/quickActions';

function DebugNavigationTracker() {
  const pathname = usePathname();

  useEffect(() => {
    recordDebugEvent('navigation', 'Screen focused', { path: pathname });
  }, [pathname]);

  return null;
}

// Configure how notifications are presented when the app is in the foreground
if (Notifications) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification: any) => {
      const blocked = await AsyncStorage.getItem('@ag_notification_global') === 'false'
        || (await AsyncStorage.getItem('@ag_notification_dnd') === 'true' && isRomeQuietHours());
      if (blocked) return { shouldShowAlert: false, shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false };
      // 1. Read category from payload
      const category = notification.request.content.data?.category;
      
      // 2. Fetch user notification preferences from AsyncStorage
      // If the user has disabled this category, do NOT show the alert
      if (category) {
        try {
          const key = `@ag_notification_${category}`;
          const val = await AsyncStorage.getItem(key);
          if (val === 'false') {
            return {
              shouldShowAlert: false,
              shouldPlaySound: false,
              shouldSetBadge: false,
              shouldShowBanner: false,
              shouldShowList: false,
            };
          }
        } catch (e) {
          console.warn('Failed to read notification preference:', e);
        }
      }

      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: true,
        shouldShowBanner: false,
        shouldShowList: false,
      };
    },
  });
}

async function registerForPushNotificationsAsync(devicePushToken?: import('expo-notifications').DevicePushToken) {
  if (!Notifications) {
    console.log('expo-notifications is not loaded. Skipping push registration.');
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: '常规通知',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#A316217C',
    });
  }

  if (Device.isDevice) {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      console.log('Failed to get push token for push notifications!');
      return null;
    }
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) {
      console.log('EAS project ID not found in config.');
      return null;
    }
    const token = (await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken })).data;
    return token;
  } else {
    console.log('Push notifications require a physical device');
    return null;
  }
}

function AppContent() {
  const { colors, isDark, isReady, t } = useTheme();
  const { user, profile, loading, networkError, retryInit, signOut } = useAuth();
  const splashHiddenRef = useRef(false);
  const navigationState = useRootNavigationState();
  const notificationQueue = useRef<ReturnType<typeof createNotificationResponseQueue> | null>(null);
  if (!notificationQueue.current) {
    notificationQueue.current = createNotificationResponseQueue(
      destination => router.push(destination as any),
      async () => { await Notifications?.clearLastNotificationResponseAsync(); },
      Notifications?.DEFAULT_ACTION_IDENTIFIER,
    );
  }
  useEffect(() => {
    notificationQueue.current?.setReady(!!navigationState?.key && isReady && !loading);
  }, [navigationState?.key, isReady, loading]);

  const hideSplash = () => {
    if (splashHiddenRef.current) return;
    splashHiddenRef.current = true;
    SplashScreen.hideAsync().catch((err) => {
      console.warn('Error hiding native splash screen:', err);
    });
  };

  // 正常放行
  useEffect(() => {
    if (isReady && !loading) hideSplash();
  }, [isReady, loading]);

  // 兜底：8 秒内无论如何强制放行，防止极端情况卡死
  useEffect(() => {
    const timer = setTimeout(hideSplash, 8000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    async function initActions() {
      const savedIds = await getSavedQuickActionIds();
      registerQuickActions(savedIds, t);
    }
    initActions();
  }, [t]);

  useEffect(() => {
    if (loading || Constants.expoConfig?.extra?.androidTestBuild === true) return;
    let active = true;
    let changedToken: import('expo-notifications').DevicePushToken | undefined;
    const registration = createPushRegistrationScheduler(async () => {
      try {
        const token = await registerForPushNotificationsAsync(changedToken);
        if (!active) return true;
        if (!token) return true;
        return await syncPushDevice(token, user?.id ?? null);
      } catch (e) {
        console.log('Notification registration failed:', e);
        return false;
      }
    });

    void registration.check();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void registration.check();
    });
    const tokenSubscription = Notifications?.addPushTokenListener?.((token: import('expo-notifications').DevicePushToken) => {
      changedToken = token;
      void registration.check(true);
    });
    const retryTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void registration.check();
        void retryPendingPushSync().catch(() => undefined);
      }
    }, 30000);
    return () => {
      active = false;
      registration.stop();
      subscription.remove();
      tokenSubscription?.remove();
      clearInterval(retryTimer);
    };
  }, [user?.id, loading]);

  useEffect(() => {
    if (!Notifications) return;

    let active = true;
    let receivedLiveResponse = false;
    const subscription = Notifications.addNotificationResponseReceivedListener((response: any) => {
      receivedLiveResponse = true;
      notificationQueue.current?.receive(response);
    });
    void Notifications.getLastNotificationResponseAsync().then((response: any) => {
      if (active && !receivedLiveResponse) notificationQueue.current?.receive(response);
    }).catch((error: unknown) => console.warn('Could not restore notification response:', error));
    return () => { active = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    // Expo Router owns the JavaScript navigation stack, so handle Android back events here.
    let lastPressTime = 0;

    const handleBackPress = () => {
      if (router.canGoBack()) {
        recordDebugEvent('navigation', 'Android back requested', { action: 'pop' });
        router.back();
        return true; // Intercepted: handles back manually, blocking system gesture animation
      }

      const now = Date.now();
      if (now - lastPressTime < 2000) {
        recordDebugEvent('navigation', 'Android exit confirmed');
        BackHandler.exitApp();
        return true;
      }

      lastPressTime = now;
      recordDebugEvent('navigation', 'Android exit confirmation requested');
      if (Platform.OS === 'android') {
        ToastAndroid.show(t('exitAppPrompt'), ToastAndroid.SHORT);
      }
      return true;
    };

    const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackPress);
    return () => subscription.remove();
  }, [t]);

  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      background: isDark ? '#0A0A0A' : '#FFFFFF',
    },
  };

  if (user && profile?.is_banned) {
    return (
      <View style={{ flex: 1, backgroundColor: isDark ? '#0A0A0A' : '#FFFFFF', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <MaterialCommunityIcons name="account-cancel" size={80} color="#EF4444" style={{ marginBottom: 16 }} />
        <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.textPrimary, marginBottom: 8, textAlign: 'center' }}>
          {t('bannedTitle') || '账号已被封禁'}
        </Text>
        <Text style={{ fontSize: 14, color: colors.textSecondary, textAlign: 'center', marginBottom: 24, lineHeight: 20 }}>
          {t('bannedSubtitle') || '很抱歉，您的账号已被管理员封禁。如有疑问，请联系学联管理员进行处理。'}
        </Text>
        <Pressable
          style={{ paddingVertical: 12, paddingHorizontal: 32, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
          onPress={async () => {
            await signOut();
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: 'bold' }}>{t('logout') || '退出登录'}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <NavigationProvider value={navTheme}>
      <DebugNavigationTracker />
      <UsageAnalyticsObserver />
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: isDark ? '#0A0A0A' : '#FFFFFF' }}>
        <Stack screenOptions={{ 
          headerShown: false, 
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: isDark ? '#0A0A0A' : '#FFFFFF' }
        }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="login-callback" />
          <Stack.Screen name="reset-password" />
          <Stack.Screen name="settings" options={{ presentation: 'card' }} />
          <Stack.Screen name="about" options={{ presentation: 'card' }} />
          <Stack.Screen name="+not-found" />
        </Stack>
      </View>
    </NavigationProvider>
  );
}

export default function RootLayout() {
  useEffect(() => {
    void checkStoreUpdateOnColdStart();
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
        <CustomAlertModal />
        <LegalUpdateObserver />
      </AuthProvider>
    </ThemeProvider>
  );
}

const offlineStyles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
    gap: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  sub: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 16,
  },
  btn: {
    marginTop: 8,
    backgroundColor: '#A31621',
    paddingHorizontal: 36,
    paddingVertical: 13,
    borderRadius: 24,
    minWidth: 180,
    alignItems: 'center',
  },
  btnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    marginTop: 8,
    borderWidth: 1,
    paddingHorizontal: 36,
    paddingVertical: 12,
    borderRadius: 24,
    minWidth: 180,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  banner: {
    position: 'absolute',
    left: 16,
    right: 16,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    zIndex: 9999,
  },
  bannerText: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  bannerBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  bannerBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
});
