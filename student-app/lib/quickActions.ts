import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as QuickActions from 'expo-quick-actions';
import { useEffect } from 'react';
import { router, type Href } from 'expo-router';

export interface QuickActionConfig {
  id: string;
  titleKey: string;
  subtitleKey: string;
  href: string;
  iosIcon: string;
  androidIcon: string;
}

export const ALL_QUICK_ACTIONS: QuickActionConfig[] = [
  {
    id: 'dictionary',
    titleKey: 'quickAction_dictionary',
    subtitleKey: 'quickAction_dictionary_desc',
    href: '/tools/dictionary',
    iosIcon: 'symbol:book.closed.fill',
    androidIcon: 'shortcut_dictionary',
  },
  {
    id: 'bus',
    titleKey: 'quickAction_bus',
    subtitleKey: 'quickAction_bus_desc',
    href: '/tools/bus',
    iosIcon: 'symbol:bus.fill',
    androidIcon: 'shortcut_bus',
  },
  {
    id: 'handbook',
    titleKey: 'quickAction_handbook',
    subtitleKey: 'quickAction_handbook_desc',
    href: '/tools/handbook',
    iosIcon: 'symbol:doc.text.fill',
    androidIcon: 'shortcut_handbook',
  },
  {
    id: 'train',
    titleKey: 'quickAction_train',
    subtitleKey: 'quickAction_train_desc',
    href: '/tools/train',
    iosIcon: 'symbol:tram.fill',
    androidIcon: 'shortcut_train',
  },
  {
    id: 'classroom',
    titleKey: 'quickAction_classroom',
    subtitleKey: 'quickAction_classroom_desc',
    href: '/tools/classroom',
    iosIcon: 'symbol:square.grid.2x2.fill',
    androidIcon: 'shortcut_classroom',
  },
  {
    id: 'studyroom',
    titleKey: 'quickAction_studyroom',
    subtitleKey: 'quickAction_studyroom_desc',
    href: '/tools/studyroom',
    iosIcon: 'symbol:calendar.fill',
    androidIcon: 'shortcut_studyroom',
  },
  {
    id: 'articles',
    titleKey: 'quickAction_articles',
    subtitleKey: 'quickAction_articles_desc',
    href: '/(tabs)/notifications',
    iosIcon: 'symbol:newspaper.fill',
    androidIcon: 'shortcut_articles',
  },
  {
    id: 'announcements',
    titleKey: 'quickAction_announcements',
    subtitleKey: 'quickAction_announcements_desc',
    href: '/announcements',
    iosIcon: 'symbol:bell.fill',
    androidIcon: 'shortcut_announcements',
  },
  {
    id: 'settings',
    titleKey: 'quickAction_settings',
    subtitleKey: 'quickAction_settings_desc',
    href: '/settings',
    iosIcon: 'symbol:gearshape.fill',
    androidIcon: 'shortcut_settings',
  },
];

export const DEFAULT_QUICK_ACTIONS = ['dictionary', 'bus', 'handbook', 'settings'];
const STORAGE_KEY = '@ag_quick_actions';

// Use the public router API instead of the shortcut package's private Expo Router import.
export function useQuickActionRouting() {
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const navigate = (action: QuickActions.Action) => {
      const shortcut = ALL_QUICK_ACTIONS.find(item => item.id === action.id);
      if (!shortcut) return;
      clearTimeout(pending);
      pending = setTimeout(() => router.navigate(shortcut.href as Href, { withAnchor: true }), 0);
    };
    if (QuickActions.initial) navigate(QuickActions.initial);
    const subscription = QuickActions.addListener(navigate);
    return () => {
      clearTimeout(pending);
      subscription.remove();
    };
  }, []);
}

/**
 * Get the saved quick action IDs from AsyncStorage.
 * Falls back to DEFAULT_QUICK_ACTIONS if not set.
 */
export async function getSavedQuickActionIds(): Promise<string[]> {
  try {
    const data = await AsyncStorage.getItem(STORAGE_KEY);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Failed to load quick actions configuration:', e);
  }
  return DEFAULT_QUICK_ACTIONS;
}

/**
 * Save quick action IDs to AsyncStorage.
 */
export async function saveQuickActionIds(ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch (e) {
    console.warn('Failed to save quick actions configuration:', e);
  }
}

/**
 * Map IDs to expo-quick-actions format and register them on the device.
 */
export function registerQuickActions(ids: string[], t: (key: string) => string): void {
  try {
    const items = ids
      .map(id => {
        const config = ALL_QUICK_ACTIONS.find(a => a.id === id);
        if (!config) return null;

        return {
          id: config.id,
          title: t(config.titleKey),
          icon: Platform.OS === 'ios' ? config.iosIcon : config.androidIcon,
          params: { href: config.href },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    QuickActions.setItems(items);
  } catch (e) {
    console.warn('Failed to set native quick actions:', e);
  }
}
