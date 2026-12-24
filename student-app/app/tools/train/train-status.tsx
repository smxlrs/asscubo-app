import { networkErrorText } from '../../../lib/networkMessages';
import { translateItalianNotice } from '../../../lib/noticeTranslation';
import { romeDay } from '../../../lib/romeTime';
import { networkErrorKey } from '../../../lib/network';
import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
  Dimensions,
  Animated,
  Platform
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { shareTool } from '../../../components/ToolShareButton';
import TrainDetailMenu from '../../../components/TrainDetailMenu';
import { shareLink } from '../../../lib/articleLinks';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme, Language } from '../../../context/ThemeContext';
import {
  getTrainStatus,
  searchTrain,
  getTrainAlerts,
  getFutureItaloTrainSchedule,
  VtTrainStatus,
  VtStop,
  VtAlert,
  cleanPlatform,
  formatRomeTimeStr,
  formatRomeDateFromTimestamp
} from '../../../lib/viaggiaTrenoService';
import { MarqueeText } from '../../../components/MarqueeText';
import { TrainIdentity } from '../../../components/train/TrainIdentity';

const { width } = Dimensions.get('window');

const getPlatformDisplayInfo = (scheduled: string, actual: string) => {
  const schedClean = cleanPlatform(scheduled);
  const actClean = cleanPlatform(actual);
  const schedNorm = schedClean.toUpperCase();
  const actNorm = actClean.toUpperCase();

  if (!actNorm) {
    return { hasChange: false, display: schedClean };
  }
  if (!schedNorm) {
    return { hasChange: false, display: actClean };
  }
  if (schedNorm === actNorm) {
    return { hasChange: false, display: actClean };
  }

  // Check if one is generic "AV" and the other is a high-speed platform (16, 17, 18, 19, or contains "AV")
  const isHighSpeedPlatform = (p: string) => {
    return /^(16|17|18|19)$/.test(p) || p.includes('AV');
  };

  const isGenericAvMatch = 
    (schedNorm === 'AV' && isHighSpeedPlatform(actNorm)) ||
    (actNorm === 'AV' && isHighSpeedPlatform(schedNorm));
  
  if (isGenericAvMatch) {
    // No real change, display the more specific one
    const moreSpecific = schedNorm === 'AV' ? actClean : schedClean;
    return { hasChange: false, display: moreSpecific };
  }

  // Check if one is just the number of the other (e.g., "19" vs "19 AV" or "19AV")
  const schedDigits = schedNorm.replace(/\D/g, '');
  const actDigits = actNorm.replace(/\D/g, '');
  
  if (schedDigits && actDigits && schedDigits === actDigits) {
    const moreSpecific = schedNorm.length >= actNorm.length ? schedClean : actClean;
    return { hasChange: false, display: moreSpecific };
  }

  return { hasChange: true, scheduled: schedClean, actual: actClean };
};

const LOCALIZED: Record<Language, Record<string, string>> = {
  zh: {
    partialStatus: '仅有站牌信息',
    partialOrigin: '出发站',
    partialDestination: '到达站',
    partialStops: '已获取的站点信息',
    partialNotice: '详细运行信息暂不可用，以下仅展示站牌已提供的站点和时间，不代表完整路线或实时位置。',

    title: '车次追踪',
    loading: '正在获取运行状态...',
    error: '查询失败，该车次今日尚未开行或数据未更新。',
    trainCancelled: '已取消',
    scheduledDep: '计划始发',
    scheduledArr: '计划终到',
    delayMin: '晚点',
    delayOnTime: '正点运行',
    lastReport: '最后报告位置',
    stopsTitle: '行车路线与停靠站',
    stopPlatform: '站台',
    stopArr: '到达',
    stopDep: '出发',
    stopStatusSuppressed: '已取消停靠',
    stopStatusAdded: '新增停靠站',
    stopStatusUnknown: '暂无实时数据',
    nextDay: '次日',
    minUnit: '分钟',
    earlyMin: '早到',
    origin: '始发站',
    destination: '终点站',
    refresh: '刷新',
    back: '返回',
    notStarted: '尚未开行',
    expiredError: '该车次已实际到达终点站超过4小时，无法再查询运行状态。',
    disclaimer: '本服务展示的列车时刻、延误及站台等数据均来自意大利铁路公开实时运营信息，仅供出行参考。实际运行请以车站大屏幕及官方购票App（Trenitalia / Italo）实时公告为准。',
    refreshSuccess: '刷新成功',
    alertNotice: '注意！该车次有变动信息，点击查看',
    alertDetails: '运行变动信息',
    translate: '翻译',
    showOriginal: '查看原文',
    close: '关闭',
    source: '信息来源',
    alertReference: '公告信息仅供参考，请以车站公告和铁路运营方通知为准。',
    alertPublished: '公告发布时间',
    alertOlderWarning: '这不是当日公告，请务必向运营方确认其是否仍然有效。',
    translationReference: '机器翻译仅供理解参考。',
    translationFailed: '暂时无法翻译，请稍后再试。',
    alertUnavailable: '运营变动信息暂时无法获取，请以官方公告为准。'
  },
  'zh-Hant': {
    partialStatus: '僅有站牌資訊',
    partialOrigin: '出發站',
    partialDestination: '到達站',
    partialStops: '已取得的站點資訊',
    partialNotice: '詳細運行資訊暫不可用，以下僅顯示站牌已提供的站點及時間，不代表完整路線或即時位置。',

    title: '車次追踪',
    loading: '正在獲取運行狀態...',
    error: '查詢失敗，該車次今日尚未開行或數據未更新。',
    trainCancelled: '已取消',
    scheduledDep: '計劃始發',
    scheduledArr: '計劃終到',
    delayMin: '晚點',
    delayOnTime: '正點運行',
    lastReport: '最後報告位置',
    stopsTitle: '行車路線與停靠站',
    stopPlatform: '站台',
    stopArr: '到達',
    stopDep: '出發',
    stopStatusSuppressed: '已取消停靠',
    stopStatusAdded: '新增停靠站',
    stopStatusUnknown: '暫無即時數據',
    nextDay: '次日',
    minUnit: '分鐘',
    earlyMin: '早到',
    origin: '始發站',
    destination: '終點站',
    refresh: '刷新',
    back: '返回',
    notStarted: '尚未開行',
    expiredError: '該車次已實際到達終點站超過4小時，無法再查詢運行狀態。',
    disclaimer: '本服務展示的列車時刻、延誤及月台等數據均來自義大利鐵路公開即時營運資訊，僅供出行參考。實際運行請以車站大屏幕及鐵路官方App（Trenitalia / Italo）即時公告為准。',
    refreshSuccess: '刷新成功'
  },
  en: {
    partialStatus: 'Station board only',
    partialOrigin: 'Departure station',
    partialDestination: 'Arrival station',
    partialStops: 'Available station information',
    partialNotice: 'Detailed running information is unavailable. Only stations and times provided by station boards are shown; this is not a complete route or live position.',

    title: 'Train Tracking',
    loading: 'Loading train status...',
    error: 'Failed to load details. The train may not have started running yet today.',
    trainCancelled: 'This train has been CANCELLED',
    scheduledDep: 'Sch. Dep',
    scheduledArr: 'Sch. Arr',
    delayMin: 'Delay',
    delayOnTime: 'On Time',
    lastReport: 'Last Report',
    stopsTitle: 'Stations & Schedule',
    stopPlatform: 'Track',
    stopArr: 'Arr',
    stopDep: 'Dep',
    stopStatusSuppressed: 'Stop Cancelled',
    stopStatusAdded: 'Additional Stop',
    stopStatusUnknown: 'No live status',
    nextDay: 'Next\nday',
    minUnit: 'min',
    earlyMin: 'Early',
    origin: 'Origin',
    destination: 'Destination',
    refresh: 'Refresh',
    back: 'Back',
    notStarted: 'Not started yet',
    expiredError: 'This train actually arrived at the destination more than 4 hours ago and is no longer available.',
    disclaimer: 'The train schedules, delays, and platform info displayed here are retrieved from Italian rail public live data and are for reference only. Please refer to station screens and official apps for actual operations.',
    refreshSuccess: 'Refresh successful',
    alertNotice: 'Notice: this train has an operational update. Tap to view.',
    alertDetails: 'Operational update',
    translate: 'Translate',
    showOriginal: 'Show original',
    close: 'Close',
    source: 'Source',
    alertReference: 'This notice is for reference only. Follow station displays and railway operator notices.',
    alertPublished: 'Published',
    alertOlderWarning: 'This is not a same-day notice. Please confirm that it is still valid with the operator.',
    translationReference: 'Machine translation is provided for reference only.',
    translationFailed: 'Translation is temporarily unavailable. Please try again later.',
    alertUnavailable: 'Operational update notices are temporarily unavailable. Please refer to official announcements.'
  },
  it: {
    partialStatus: 'Solo dati del tabellone',
    partialOrigin: 'Stazione di partenza',
    partialDestination: 'Stazione di arrivo',
    partialStops: 'Informazioni disponibili sulle fermate',
    partialNotice: 'I dettagli di circolazione non sono disponibili. Sono mostrate solo le stazioni e gli orari forniti dai tabelloni, non il percorso completo o la posizione in tempo reale.',

    title: 'Stato Treno',
    loading: 'Caricamento stato treno...',
    error: 'Impossibile caricare lo stato del treno. Il treno potrebbe non essere ancora partito.',
    trainCancelled: 'Questo treno è stato CANCELLATO',
    scheduledDep: 'Part. Prog.',
    scheduledArr: 'Arr. Prog.',
    delayMin: 'Ritardo',
    delayOnTime: 'In Orario',
    lastReport: 'Ultimo Rilevamento',
    stopsTitle: 'Fermate e Itinerario',
    stopPlatform: 'Binario',
    stopArr: 'Arr',
    stopDep: 'Part',
    stopStatusSuppressed: 'Fermata Soppressa',
    stopStatusAdded: 'Fermata Straordinaria',
    stopStatusUnknown: 'Dato non disponibile',
    nextDay: 'Giorno\ndopo',
    minUnit: 'min',
    earlyMin: 'Anticipo',
    origin: 'Origine',
    destination: 'Destinazione',
    refresh: 'Aggiorna',
    back: 'Indietro',
    notStarted: 'Non ancora partito',
    expiredError: 'Questo treno è arrivato a destinazione da più di 4 ore e non è più disponibile.',
    disclaimer: 'Gli orari, ritardi e binari dei treni mostrati sono tratti dai dati pubblici in tempo reale delle ferrovie italiane e hanno valore puramente informativo. Fare riferimento ai tabelloni di stazione e alle app ufficiali per l\'operatività reale.',
    refreshSuccess: 'Aggiornato con successo'
  }
};

type TrainRouteParams = {
  shared?: string;
  trainNumber: string;
  departureStationID: string;
  timestamp: string;
  origin?: string;
  destination?: string;
  scheduledTime?: string;
  category?: string;
  boardMode?: 'departures' | 'arrivals';
  boardPlatform?: string;
  boardActualPlatform?: string;
};

export default function TrainStatusScreen() {
  const params = useLocalSearchParams<TrainRouteParams>();
  const { trainNumber, departureStationID, timestamp, origin, destination, scheduledTime, category, boardMode, boardPlatform, boardActualPlatform, shared } = params;
  const routeKey = JSON.stringify([trainNumber, departureStationID, timestamp, origin, destination, scheduledTime, category, boardMode, boardPlatform, boardActualPlatform, shared]);
  // Keep the selected date and pending requests scoped to this route identity.
  return <TrainStatusDetail key={routeKey} {...params} />;
}

function TrainStatusDetail({ trainNumber, departureStationID, timestamp, origin, destination, scheduledTime, category, boardMode, boardPlatform, boardActualPlatform, shared }: TrainRouteParams) {
  const { colors, language, isDark } = useTheme();

  // Localizer
  const t = (key: string) => {
    return LOCALIZED[language]?.[key] || LOCALIZED['en']?.[key] || key;
  };

  const [status, setStatus] = useState<VtTrainStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isStarred, setIsStarred] = useState(false);

  const [headerHeight, setHeaderHeight] = useState(250);

  // Toast State for Refresh feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastFade = useRef(new Animated.Value(0)).current;
  const toastTimeoutRef = useRef<any>(null);

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    toastFade.setValue(0);
    
    const isSuccess = msg === t('refreshSuccess');
    const fadeInDuration = isSuccess ? 150 : 250;
    const keepDuration = isSuccess ? 1000 : 2000;
    const fadeOutDuration = 250;

    Animated.timing(toastFade, {
      toValue: 1,
      duration: fadeInDuration,
      useNativeDriver: true,
    }).start();

    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }

    toastTimeoutRef.current = setTimeout(() => {
      Animated.timing(toastFade, {
        toValue: 0,
        duration: fadeOutDuration,
        useNativeDriver: true,
      }).start(() => {
        setToastMsg(null);
      });
    }, keepDuration);
  };

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  const [alerts, setAlerts] = useState<VtAlert[]>([]);
  const [alertServiceAvailable, setAlertServiceAvailable] = useState<boolean | null>(null);
  const [selectedAlert, setSelectedAlert] = useState<VtAlert | null>(null);
  const [translatedAlertText, setTranslatedAlertText] = useState<string | null>(null);
  const [showTranslatedAlert, setShowTranslatedAlert] = useState(false);
  const [isTranslatingAlert, setIsTranslatingAlert] = useState(false);

  const selectedAlertIsOlderThanToday = Boolean(
    selectedAlert?.timestamp && romeDay(selectedAlert.timestamp) < romeDay()
  );

  const closeAlertDetails = () => {
    setSelectedAlert(null);
    setTranslatedAlertText(null);
    setShowTranslatedAlert(false);
  };

  const toggleAlertTranslation = async () => {
    if (!selectedAlert) return;
    if (showTranslatedAlert) {
      setShowTranslatedAlert(false);
      return;
    }
    if (translatedAlertText) {
      setShowTranslatedAlert(true);
      return;
    }

    setIsTranslatingAlert(true);
    try {
      const translatedText = await translateItalianNotice(selectedAlert.text);
      setTranslatedAlertText(translatedText);
      setShowTranslatedAlert(true);
    } catch (error) {
      triggerToast(t('translationFailed'));
    } finally {
      setIsTranslatingAlert(false);
    }
  };

  // Date selector local states
  const [{ timestamp: activeTimestamp, stationID: activeStationID }, setActiveRun] = useState({
    timestamp: timestamp || '',
    stationID: departureStationID || '',
  });
  const [availableRuns, setAvailableRuns] = useState<{ timestamp: string; dateStr: string; departureStationID: string }[]>([]);

  const FAVORITE_TRAINS_KEY = '@ag_favorite_trains';
  const RECENT_TRAINS_KEY = '@ag_recent_trains';
  const requestIdRef = useRef(0);

  useEffect(() => {
    void fetchData();
    return () => { requestIdRef.current++; };
  }, [activeStationID, activeTimestamp]);

  useEffect(() => { void checkStarredStatus(); }, [trainNumber]);

  const checkStarredStatus = async () => {
    if (!trainNumber) return;
    try {
      const favsJson = await AsyncStorage.getItem(FAVORITE_TRAINS_KEY);
      const favs = favsJson ? JSON.parse(favsJson) : [];
      const starred = favs.some((f: any) => String(f.number) === String(trainNumber));
      setIsStarred(starred);
    } catch (e) {
      console.warn('Failed to check star status:', e);
    }
  };

  const toggleStar = async () => {
    if (!status) return;
    try {
      const favsJson = await AsyncStorage.getItem(FAVORITE_TRAINS_KEY);
      let favs = favsJson ? JSON.parse(favsJson) : [];
      const isAlreadyStarred = favs.some((f: any) => String(f.number) === String(trainNumber));
      
      if (isAlreadyStarred) {
        favs = favs.filter((f: any) => String(f.number) !== String(trainNumber));
      } else {
        const summary = {
          number: status.number,
          category: status.category,
          origin: status.origin,
          destination: status.destination,
          scheduledDepartureTime: status.scheduledDepartureTime,
          scheduledArrivalTime: status.scheduledArrivalTime,
          departureStationID: departureStationID || status.stops[0]?.stationId || '',
          timestamp: timestamp || String(status.scheduledDepartureTime),
          codiceCliente: status.codiceCliente || null
        };
        favs = [summary, ...favs];
      }
      
      await AsyncStorage.setItem(FAVORITE_TRAINS_KEY, JSON.stringify(favs));
      setIsStarred(!isAlreadyStarred);
    } catch (e) {
      console.warn('Failed to toggle star:', e);
    }
  };

  const updateRecentTrainInHistory = async (statusData: VtTrainStatus, activeStationID: string, activeTimestamp: string, isCurrent: () => boolean) => {
    try {
      const historyJson = await AsyncStorage.getItem(RECENT_TRAINS_KEY);
      if (!isCurrent()) return;
      let history: any[] = historyJson ? JSON.parse(historyJson) : [];
      
      // Filter out this train to reposition it at the top
      const filtered = history.filter(h => String(h.number) !== String(statusData.number));
      
      const updatedEntry = {
        number: statusData.number,
        category: statusData.category,
        origin: statusData.origin,
        destination: statusData.destination,
        scheduledDepartureTime: statusData.scheduledDepartureTime,
        scheduledArrivalTime: statusData.scheduledArrivalTime,
        departureStationID: activeStationID,
        timestamp: activeTimestamp,
        codiceCliente: statusData.codiceCliente || null,
        label: `${statusData.category} ${statusData.number} - ${statusData.destination}`
      };
      
      const updated = [updatedEntry, ...filtered].slice(0, 5);
      await AsyncStorage.setItem(RECENT_TRAINS_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn('Failed to update recent train in history:', e);
    }
  };

  const formatDateFromTimestamp = (ts: string) => {
    const val = parseInt(ts, 10);
    if (isNaN(val)) return '';
    return formatRomeDateFromTimestamp(val);
  };

  const getRomeDateKey = (unixMs: number) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Rome',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(unixMs));
    const valueOf = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value || '';
    return `${valueOf('year')}-${valueOf('month')}-${valueOf('day')}`;
  };

  const fetchData = async (isRef = false) => {
    if (!trainNumber) return;
    const requestId = ++requestIdRef.current;
    const isCurrent = () => requestId === requestIdRef.current;
    if (!isRef) setLoading(true);
    setErrorMsg('');
    setAlerts([]); // Reset alerts
    setAlertServiceAvailable(null);
    try {
      let resolvedStationID = activeStationID;
      let resolvedTimestamp = activeTimestamp;
      let data = null;
      
      // Resolve the latest active run first if we have multiple runs
      const operator = resolvedStationID === 'ITALO' || category === 'NTV' ? 'italo'
        : resolvedStationID ? 'trenitalia' : undefined;
      let matches: Awaited<ReturnType<typeof searchTrain>> = [];
      if (!(shared === '1' && resolvedStationID && resolvedTimestamp)) {
        try {
          matches = await searchTrain(trainNumber, operator);
        } catch (error) {
          if (!isCurrent()) return;
          // A known run can still have working details even if autocomplete fails.
          if (!resolvedStationID) throw error;
          console.warn('[Train] Run search unavailable; requesting known run directly', error);
        }
      }
      if (!isCurrent()) return;
      if (matches && matches.length > 0 && shared !== '1') {
        // Filter matches to only keep those matching resolvedStationID (if present)
        const cleanStationId = (id: string) => String(id || '').trim().toUpperCase().replace(/^S/i, '').replace(/^0+/, '');
        const targetStation = cleanStationId(resolvedStationID);
        
        let filteredMatches = matches;
        if (targetStation) {
          filteredMatches = matches.filter(m => cleanStationId(m.departureStationID) === targetStation);
        }
        
        if (filteredMatches.length === 0) {
          filteredMatches = matches;
        }

        // Sort matches: newest first (largest timestamp first)
        const sorted = [...filteredMatches].sort((a, b) => {
          const tA = parseInt(a.timestamp, 10) || 0;
          const tB = parseInt(b.timestamp, 10) || 0;
          return tB - tA;
        });

        // Date selection runs (take at most 2 runs), deduplicated by dateStr
        const runsRaw = sorted.slice(0, 2).map(m => ({
          timestamp: m.timestamp,
          dateStr: formatDateFromTimestamp(m.timestamp),
          departureStationID: m.departureStationID
        }));
        const seenDates = new Set<string>();
        const runs = runsRaw.filter(r => {
          if (seenDates.has(r.dateStr)) return false;
          seenDates.add(r.dateStr);
          return true;
        });
        runs.sort((a, b) => (parseInt(a.timestamp, 10) || 0) - (parseInt(b.timestamp, 10) || 0));
        setAvailableRuns(runs);
        
        // If current activeTimestamp is not in the list, redirect to latest
        const isCurrentValid = runs.some(r => String(r.timestamp) === String(resolvedTimestamp));
        if (!resolvedTimestamp || !isCurrentValid) {
          let selectedRun = runs[runs.length - 1] || sorted[0];

          // Auto-routing logic: if the earlier run (today) actually arrived >2 hours ago, and a newer run (tomorrow) exists, switch to tomorrow.
          if (runs.length >= 2) {
            const todayRun = runs[runs.length - 2];
            const tomorrowRun = runs[runs.length - 1];
            try {
              const todayStatus = await getTrainStatus(todayRun.departureStationID, trainNumber, todayRun.timestamp);
              if (!isCurrent()) return;
              if (todayStatus && todayStatus.stops && todayStatus.stops.length > 0) {
                const lastStop = todayStatus.stops[todayStatus.stops.length - 1];
                const actualArrival = lastStop.actualArrivalTime || 
                                     (todayStatus.scheduledArrivalTime ? (todayStatus.scheduledArrivalTime + (todayStatus.delay || 0) * 60000) : null);
                if (actualArrival && Date.now() > (actualArrival + 2 * 3600 * 1000)) {
                  selectedRun = tomorrowRun;
                } else {
                  selectedRun = todayRun;
                }
              }
            } catch (err) {
              console.warn('Failed to pre-fetch today status for run routing:', err);
            }
          }

          resolvedStationID = selectedRun.departureStationID;
          resolvedTimestamp = selectedRun.timestamp;
          
          if (!isCurrent()) return;
          setActiveRun({ stationID: resolvedStationID, timestamp: resolvedTimestamp });
          return; // Change in state will trigger useEffect to fetch again
        }
      }
      
      if (resolvedStationID) {
        data = await getTrainStatus(resolvedStationID, trainNumber, resolvedTimestamp);
        if (!isCurrent()) return;
      }
      
      // Fallback
      if (!data && operator !== 'italo' && shared !== '1') {
        console.log(`Query for train ${trainNumber} failed. Trying generic match fallback...`);
        const fallbackMatches = await searchTrain(trainNumber, operator);
        if (!isCurrent()) return;
        if (fallbackMatches && fallbackMatches.length > 0) {
          const sorted = [...fallbackMatches].sort((a, b) => parseInt(b.timestamp, 10) - parseInt(a.timestamp, 10));
          const bestMatch = sorted[0];
          resolvedStationID = bestMatch.departureStationID;
          resolvedTimestamp = bestMatch.timestamp;
          data = await getTrainStatus(resolvedStationID, bestMatch.number, resolvedTimestamp);
          
          if (!isCurrent()) return;
          if (resolvedStationID !== activeStationID || resolvedTimestamp !== activeTimestamp) {
            setActiveRun({ stationID: resolvedStationID, timestamp: resolvedTimestamp });
          }
        }
      }
      
      if (!data && (resolvedStationID === 'ITALO' || departureStationID === 'ITALO' || category === 'NTV') && origin && destination && scheduledTime) {
        data = await getFutureItaloTrainSchedule(trainNumber, origin, destination, parseInt(scheduledTime, 10), boardMode, { scheduledPlatform: boardPlatform, actualPlatform: boardActualPlatform });
        if (!isCurrent()) return;
      }
      
      if (data) {
        const requestedTimestamp = parseInt(resolvedTimestamp, 10);
        const serviceStartTime = data.detailLevel === 'station-board' ? parseInt(scheduledTime || '', 10) : data.stops.find(stop => stop.scheduledDepartureTime)?.scheduledDepartureTime
          || data.scheduledDepartureTime;
        const requestedRunDate = getRomeDateKey(requestedTimestamp);
        const returnedServiceDate = getRomeDateKey(serviceStartTime);

        // A response for another service day is not the requested timetable.
        if (requestedRunDate && returnedServiceDate && requestedRunDate !== returnedServiceDate) {
          setStatus(null); setErrorMsg('无数据'); return;
        }
        setStatus(data);
        await updateRecentTrainInHistory(data, resolvedStationID, resolvedTimestamp, isCurrent);
        if (!isCurrent()) return;

        const alertResult = await getTrainAlerts(data.number, data.origin, data.destination);
        if (!isCurrent()) return;
        setAlerts(alertResult.alerts);
        setAlertServiceAvailable(alertResult.available);
        if (isRef) {
          triggerToast(t('refreshSuccess'));
        }
      } else {
        setStatus(null); setErrorMsg('无数据');
      }
    } catch (e) {
      if (!isCurrent()) return;
      console.log(e);
      setStatus(null); setErrorMsg(networkErrorKey(e));
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  const getSegmentProgress = (idx: number, stops: VtStop[], delayMin: number, activeStopIndex: number) => {
    if (idx < 0 || idx >= stops.length - 1) return 0;

    // Case 1: Already passed segment
    if (idx < activeStopIndex) {
      return 1;
    }
    // Case 2: Upcoming segment
    if (idx > activeStopIndex) {
      return 0;
    }

    // Case 3: Train currently moving in this segment (idx === activeStopIndex)
    const stopCurrent = stops[idx];
    const stopNext = stops[idx + 1];

    const delayVal = delayMin || 0;
    const depTime = stopCurrent.actualDepartureTime || (stopCurrent.scheduledDepartureTime ? (stopCurrent.scheduledDepartureTime + delayVal * 60000) : null);
    const arrTime = stopNext.actualArrivalTime || (stopNext.scheduledArrivalTime ? (stopNext.scheduledArrivalTime + delayVal * 60000) : null);
    
    if (depTime && arrTime && arrTime > depTime) {
      const now = Date.now();
      if (now < depTime) return 0;
      if (now >= arrTime) return 1;
      const ratio = (now - depTime) / (arrTime - depTime);
      return Math.max(0, Math.min(1, ratio));
    }
    return 0;
  };

  const handleRefresh = () => {
    setRefreshing(true);
    fetchData(true);
  };

  const formatTimeStr = (unixMs: number | null) => {
    return formatRomeTimeStr(unixMs);
  };

  const formatReportTimeStr = (unixMs: number | null) => {
    if (!unixMs) return '';
    return formatRomeTimeStr(unixMs);
  };

  // Find the last stop that has actual arrival/departure time (indicating it has been reached)
  const getLastReachedStopIndex = (stops: VtStop[]) => {
    let lastIndex = -1;
    for (let i = 0; i < stops.length; i++) {
      if (stops[i].actualArrivalTime !== null || stops[i].actualDepartureTime !== null) {
        lastIndex = i;
      }
    }
    return lastIndex;
  };

  // Find the last stop that has been reached by comparing current time with estimated times
  const getLastPassedStopIndexByTime = (stops: VtStop[], delayMin: number) => {
    const now = Date.now();
    let lastIndex = -1;
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      const delayVal = delayMin || 0;
      
      const depTime = stop.actualDepartureTime || (stop.scheduledDepartureTime ? (stop.scheduledDepartureTime + delayVal * 60000) : null);
      const arrTime = stop.actualArrivalTime || (stop.scheduledArrivalTime ? (stop.scheduledArrivalTime + delayVal * 60000) : null);
      
      const timeToCompare = depTime || arrTime;
      if (timeToCompare && now >= timeToCompare) {
        lastIndex = i;
      }
    }
    return lastIndex;
  };

  if (!status) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} style={styles.backButton}>
            <MaterialIcons name="arrow-back" size={24} color="#A31621" />
          </Pressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('title')}</Text>
          <TrainDetailMenu starred={false} onRefresh={handleRefresh} refreshing={loading || refreshing} />
        </View>

        {errorMsg ? (
          <View style={styles.centerContainer}>
            <MaterialIcons name="error-outline" size={48} color={colors.error} />
            <Text style={[styles.errorText, { color: colors.error }]}>{networkErrorText(errorMsg, language)}</Text>
            <Pressable
              onPress={handleRefresh}
              style={[styles.retryBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={styles.retryBtnText}>{t('refresh')}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.statusText, { color: colors.textSecondary }]}>{t('loading')}</Text>
          </View>
        )}
      </SafeAreaView>
    );
  }

  const isPartial = status.detailLevel === 'station-board';
  const timeBasedActiveIndex = status ? getLastReachedStopIndex(status.stops) : -1;
  const nameBasedActiveIndex = status
    ? status.stops.findIndex(
        s => s.stationName.trim().toLowerCase() === status.lastReportedStation.trim().toLowerCase()
      )
    : -1;
  const timeProgressActiveIndex = status ? getLastPassedStopIndexByTime(status.stops, status.delay) : -1;
  const isNotStartedYet = status.stops.every(
    stop => stop.actualArrivalTime === null && stop.actualDepartureTime === null
  );

  // Compute activeStopIndex by taking the maximum of time-based reports, name-based position, and time-based progression
  const activeStopIndex = isPartial || isNotStartedYet
    ? -1
    : Math.max(timeBasedActiveIndex, nameBasedActiveIndex, timeProgressActiveIndex);

  // Determine delay styling
  const delayMinutes = status?.delay || 0;
  const isCancelled = status?.isCancelled || false;
  
  let delayColor = colors.textSecondary;
  let delayText = t('delayOnTime');
  if (isCancelled) {
    delayColor = colors.error;
    delayText = t('trainCancelled');
  } else if (isPartial) {
    delayColor = colors.textSecondary;
    delayText = t('partialStatus');
  } else if (isNotStartedYet) {
    delayColor = colors.primary;
    delayText = t('notStarted');
  } else if (delayMinutes > 0) {
    delayColor = colors.error;
    delayText = `${t('delayMin')}: +${delayMinutes} ${t('minUnit')}`;
  } else if (delayMinutes < 0) {
    delayColor = colors.success;
    delayText = `${t('earlyMin')}: ${Math.abs(delayMinutes)} ${t('minUnit')}`;
  }
  // Check operator category
  const isHighSpeed = status && ['FR', 'FA', 'FB', 'Italo', 'ITALO', 'NTV', 'EC', 'EN'].includes(status.category);

  const handleStationPress = (stationName: string, stationId: string) => {
    if (!stationId) return;
    router.push({
      pathname: '/tools/train/station-board',
      params: {
        stationID: stationId,
        stationName: stationName,
        mode: 'departures'
      }
    });
  };

  const getDisplayTimes = (scheduled: number | null, actual: number | null) => {
    if (!scheduled) return { sch: '', act: '', hasLiveTime: false, isDelayed: false, isEarly: false };
    const schStr = formatTimeStr(scheduled);
    
    let actStr = '--:--';
    let isDelayed = false;
    let isEarly = false;
    
    const hasLiveTime = !isPartial && (actual !== null || (!isNotStartedYet && (status?.delay || 0) !== 0));

    if (actual) {
      actStr = formatTimeStr(actual);
      const diffMin = Math.round((actual - scheduled) / 60000);
      isDelayed = diffMin > 0;
      isEarly = diffMin < 0;
    } else if (!isPartial && !isNotStartedYet) {
      const delayVal = status?.delay || 0;
      const predicted = scheduled + delayVal * 60000;
      actStr = formatTimeStr(predicted);
      isDelayed = delayVal > 0;
      isEarly = delayVal < 0;
    }
    
    return { sch: schStr, act: actStr, hasLiveTime, isDelayed, isEarly };
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} style={styles.backButton}>
            <MaterialIcons name="arrow-back" size={24} color="#A31621" />
          </Pressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('title')}</Text>
          <TrainDetailMenu starred={isStarred} onFavorite={toggleStar}
            onShare={/^\d{13}$/.test(activeTimestamp) && activeStationID ? () => shareTool(`${status.number} · ${status.origin} – ${status.destination}`, shareLink('train', String(status.number), activeStationID, activeTimestamp), language) : undefined}
            onRefresh={handleRefresh} refreshing={refreshing} />
        </View>

        <View style={{ paddingHorizontal: 16 }}>
          {isPartial && <Text style={{ color: colors.textSecondary, marginBottom: 12, lineHeight: 20 }}>{t('partialNotice')}</Text>}
          {/* Train Summary Dashboard Card */}
          <View style={[styles.dashboardCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.dashboardHeader}>
              <TrainIdentity
                variant="summary"
                trainNumber={status.number}
                category={status.category}
                codiceCliente={status.codiceCliente}
                isHighSpeed={Boolean(isHighSpeed)}
              />
              <Text style={[styles.delayBadgeText, { color: delayColor, fontWeight: 'bold' }]}>
                {delayText}
              </Text>
            </View>

            {/* Path Endpoints */}
            <View style={styles.endpointsRow}>
              <View style={styles.endpointCol}>
                <Text style={[styles.endpointLabel, { color: colors.textSecondary }]}>{t(isPartial ? 'partialOrigin' : 'origin')}</Text>
                <MarqueeText style={[styles.endpointName, { color: colors.textPrimary }]} text={status.origin} />
                <Text style={[styles.endpointTime, { color: colors.textSecondary }]}>
                  {formatTimeStr(status.scheduledDepartureTime)}
                </Text>
              </View>
              <View style={styles.arrowCol}>
                <MaterialIcons name="trending-flat" size={24} color={colors.textMuted} />
              </View>
              <View style={styles.endpointCol}>
                <Text style={[styles.endpointLabel, { color: colors.textSecondary }]}>{t(isPartial ? 'partialDestination' : 'destination')}</Text>
                <MarqueeText style={[styles.endpointName, { color: colors.textPrimary }]} text={status.destination} />
                <Text style={[styles.endpointTime, { color: colors.textSecondary }]}>
                  {formatTimeStr(status.scheduledArrivalTime)}
                </Text>
              </View>
            </View>

            {/* Last report status bar */}
            {!isNotStartedYet && status.lastReportedStation && (
              <View style={[styles.lastReportRow, { backgroundColor: colors.background, borderRadius: 8 }]}>
                <MaterialIcons name="my-location" size={16} color={colors.primary} style={{ marginRight: 6 }} />
                <Text style={[styles.lastReportText, { color: colors.textSecondary }]}>
                  {t('lastReport')}:{' '}
                  <Text style={{ fontWeight: 'bold', color: colors.textPrimary }}>
                    {status.lastReportedStation}
                  </Text>{' '}
                  {status.lastReportedTime ? `(${formatReportTimeStr(status.lastReportedTime)})` : ''}
                </Text>
              </View>
            )}
          </View>

          {/* Active News/Strike Alerts */}
          {alerts.length > 0 && (
            <View style={[styles.alertsContainer, { marginBottom: 16 }]}>
              {alerts.map((alert) => (
                <Pressable
                  key={alert.id}
                  onPress={() => setSelectedAlert(alert)}
                  style={({ pressed }) => [
                    styles.alertSummary,
                    { backgroundColor: colors.surface, borderColor: '#F59E0B', opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <MaterialIcons name="warning" size={18} color="#F59E0B" />
                  <Text numberOfLines={1} style={[styles.alertSummaryText, { color: '#C97900' }]}>{t('alertNotice')}</Text>
                  <MaterialIcons name="chevron-right" size={20} color="#F59E0B" />
                </Pressable>
              ))}
            </View>
          )}
          {alertServiceAvailable === false && (
            <View style={[styles.alertUnavailable, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <MaterialIcons name="info-outline" size={16} color={colors.textMuted} />
              <Text style={[styles.alertUnavailableText, { color: colors.textMuted }]}>{t('alertUnavailable')}</Text>
            </View>
          )}

          {/* Timeline Section Header with Date Selector */}
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary, marginBottom: 0 }]}>{t(isPartial ? 'partialStops' : 'stopsTitle')}</Text>
            {availableRuns.length > 0 && (
              <View style={styles.dateSelectorContainer}>
                {availableRuns.map((run) => {
                  const isSelected = run.timestamp === activeTimestamp && run.departureStationID === activeStationID;
                  return (
                    <Pressable
                      key={run.timestamp}
                      onPress={() => {
                        if (isSelected) return;
                        requestIdRef.current++;
                        setStatus(null);
                        setErrorMsg('');
                        setActiveRun({ stationID: run.departureStationID, timestamp: run.timestamp });
                      }}
                      style={[
                        styles.dateCapsule,
                        {
                          backgroundColor: isSelected ? colors.primary : colors.surface,
                          borderColor: isSelected ? colors.primary : colors.border
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.dateCapsuleText,
                          {
                            color: isSelected ? '#FFF' : colors.textSecondary,
                            fontWeight: isSelected ? 'bold' : 'normal'
                          }
                        ]}
                      >
                        {run.dateStr}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: 0 }]}
        refreshControl={
          <RefreshControl 
            refreshing={refreshing} 
            onRefresh={handleRefresh} 
            colors={[colors.primary]} 
            progressViewOffset={20}
          />
        }
      >
        <View style={styles.timelineWrapper}>
            {(() => {
              const serviceOriginTime = status.stops.find(stop => stop.scheduledDepartureTime)?.scheduledDepartureTime
                || status.scheduledDepartureTime;
              const serviceOriginDate = getRomeDateKey(serviceOriginTime);
              const firstNextDayStopIndex = status.stops.findIndex(stop => {
                const plannedTimes = [stop.scheduledArrivalTime, stop.scheduledDepartureTime];
                return plannedTimes.some(time => time !== null && getRomeDateKey(time) !== serviceOriginDate);
              });
              
              return status.stops.map((stop, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === status.stops.length - 1;
                const isSuppressed = stop.status === 'suppressed';

                let isPassed = false;
                let isCurrentStation = false;
                let isUpcoming = true;

                if (isSuppressed) {
                  isUpcoming = false;
                } else if (activeStopIndex !== -1) {
                  if (idx < activeStopIndex) {
                    isPassed = true;
                    isUpcoming = false;
                  } else if (idx === activeStopIndex) {
                    // Check if departed
                    const hasDeparted = stop.actualDepartureTime !== null;
                    if (hasDeparted && !isLast) {
                      isPassed = true;
                      isUpcoming = false;
                    } else {
                      isCurrentStation = true;
                      isUpcoming = false;
                    }
                  }
                }

                // Platform change check
                const platformInfo = getPlatformDisplayInfo(
                  stop.scheduledPlatform || '',
                  stop.actualPlatform || ''
                );

                // Time calculations (Scheduled and Actual side-by-side)
                const arrTimes = getDisplayTimes(stop.scheduledArrivalTime, stop.actualArrivalTime);
                const depTimes = getDisplayTimes(stop.scheduledDepartureTime, stop.actualDepartureTime);

                // Stop Delay calculations
                const stopDelay = isLast ? stop.arrivalDelay : stop.departureDelay;
                let stopDelayText = '';
                if (stopDelay > 0) stopDelayText = `+${stopDelay}'`;
                else if (stopDelay < 0) stopDelayText = `${stopDelay}'`;

                const isFirstNextDayStop = idx === firstNextDayStopIndex;
                const nextDayStartsOnArrival = isFirstNextDayStop
                  && stop.scheduledArrivalTime !== null
                  && getRomeDateKey(stop.scheduledArrivalTime) !== serviceOriginDate;
                const nextDayStartsOnDeparture = isFirstNextDayStop
                  && !nextDayStartsOnArrival
                  && stop.scheduledDepartureTime !== null
                  && getRomeDateKey(stop.scheduledDepartureTime) !== serviceOriginDate;

                return (
                  <View key={stop.stationId + '_' + idx} style={styles.timelineNodeRow}>
                    {/* Left Column: Timeline Lines and Nodes */}
                    <View style={styles.timelineLeftCol}>
                      {/* Background vertical line (connecting center of current circle to center of next circle) */}
                      {!isLast && (
                        <ProgressBarLine
                          progress={getSegmentProgress(idx, status.stops, status.delay, activeStopIndex)}
                          colors={colors}
                        />
                      )}

                      {/* Spacer above circle to align with card header */}
                      <View style={{ height: 25 }} />

                      {/* Node Circle */}
                      {isSuppressed ? (
                        <View style={[styles.circleNode, { borderColor: colors.error, backgroundColor: colors.surface }]}>
                          <MaterialIcons name="close" size={10} color={colors.error} />
                        </View>
                      ) : isCurrentStation ? (
                        <View style={[styles.circleNode, { borderColor: colors.success, backgroundColor: colors.success, width: 16, height: 16, borderRadius: 8, borderWidth: 0, marginVertical: 2, justifyContent: 'center', alignItems: 'center' }]}>
                          <View style={{ backgroundColor: '#FFF', width: 6, height: 6, borderRadius: 3 }} />
                        </View>
                      ) : isPassed ? (
                        <View style={[styles.circleNode, { borderColor: colors.success, backgroundColor: colors.success, width: 12, height: 12, borderRadius: 6, borderWidth: 0 }]} />
                      ) : (
                        <View style={[styles.circleNode, { borderColor: colors.textMuted, backgroundColor: colors.surface, width: 12, height: 12, borderRadius: 6 }]} />
                      )}
                    </View>

                  {/* Right Column: Station Details Card */}
                  <View 
                    style={[
                      styles.timelineCard, 
                      { 
                        backgroundColor: isPassed ? (isDark ? '#0C0C0C' : '#F1F3F5') : colors.surface, 
                        borderColor: colors.border,
                        opacity: isPassed ? 0.6 : 1 
                      }
                    ]}
                  >
                    <View style={styles.cardHeaderRow}>
                      <Pressable 
                        onPress={() => !isSuppressed && handleStationPress(stop.stationName, stop.stationId)}
                        disabled={isSuppressed}
                        style={({ pressed }) => [
                          styles.stationPressable,
                          { opacity: pressed ? 0.7 : 1 }
                        ]}
                      >
                        <Text
                          style={[
                            styles.stationNameText,
                            { color: isSuppressed ? colors.textMuted : colors.primary, textDecorationLine: isSuppressed ? 'none' : 'underline' },
                            isSuppressed && { textDecorationLine: 'line-through' }
                          ]}
                          numberOfLines={1}
                        >
                          {stop.stationName}
                        </Text>
                      </Pressable>
                      {stopDelayText.length > 0 && !isSuppressed && (
                        <Text style={[styles.stopDelayText, { color: stopDelay > 0 ? colors.error : colors.success }]}>
                          {stopDelayText}
                        </Text>
                      )}
                    </View>

                    {isSuppressed && (
                      <View style={[styles.suppressedBadge, { backgroundColor: colors.error + '15' }]}>
                        <Text style={[styles.suppressedBadgeText, { color: colors.error }]}>
                          {t('stopStatusSuppressed')}
                        </Text>
                      </View>
                    )}

                    {!isSuppressed && (
                      <View style={styles.cardInfoGrid}>
                        {/* Time Slots */}
                        <View style={styles.infoCol}>
                          {!isFirst && (
                            <View style={styles.timeRow}>
                              {nextDayStartsOnArrival && (
                                <Text style={[styles.nextDayMarkerText, { color: colors.primary }]}>
                                  {language === 'zh' || language === 'zh-Hant'
                                    ? t('nextDay').split('').join('\n')
                                    : t('nextDay')}
                                </Text>
                              )}
                              {arrTimes.hasLiveTime ? (
                              <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>
                              <Text style={{ color: colors.textSecondary }}>{t('stopArr')}: </Text><Text style={{ color: colors.textPrimary, fontWeight: '500' }}>{arrTimes.sch}</Text>
                              {'  →  '}
                              <Text style={{ 
                                fontWeight: '700',
                                color: arrTimes.hasLiveTime
                                  ? (arrTimes.isDelayed ? colors.error : (arrTimes.isEarly ? colors.success : colors.textPrimary))
                                  : 'transparent',
                              }}>
                                {arrTimes.act}
                              </Text>
                              </Text>
                              ) : (
                                <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>
                                  {t('stopArr')}: <Text style={{ color: colors.textPrimary, fontWeight: '500' }}>{arrTimes.sch}</Text>
                                </Text>
                              )}
                            </View>
                          )}
                          {!isLast && (
                            <View style={styles.timeRow}>
                              {nextDayStartsOnDeparture && (
                                <Text style={[styles.nextDayMarkerText, { color: colors.primary }]}>
                                  {language === 'zh' || language === 'zh-Hant'
                                    ? t('nextDay').split('').join('\n')
                                    : t('nextDay')}
                                </Text>
                              )}
                              {depTimes.hasLiveTime ? (
                              <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>
                              <Text style={{ color: colors.textSecondary }}>{t('stopDep')}: </Text><Text style={{ color: colors.textPrimary, fontWeight: '500' }}>{depTimes.sch}</Text>
                              {'  →  '}
                              <Text style={{ 
                                fontWeight: '700',
                                color: depTimes.hasLiveTime
                                  ? (depTimes.isDelayed ? colors.error : (depTimes.isEarly ? colors.success : colors.textPrimary))
                                  : 'transparent',
                              }}>
                                {depTimes.act}
                              </Text>
                              </Text>
                              ) : (
                                <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>
                                  {t('stopDep')}: <Text style={{ color: colors.textPrimary, fontWeight: '500' }}>{depTimes.sch}</Text>
                                </Text>
                              )}
                            </View>
                          )}
                        </View>

                        {/* Track/Platform */}
                        <View style={styles.trackCol}>
                          <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>
                            {t('stopPlatform')}:{' '}
                            {platformInfo.hasChange ? (
                              <Text>
                                <Text style={{ textDecorationLine: 'line-through' }}>{platformInfo.scheduled}</Text>{' '}
                                <Text style={{ color: '#F59E0B', fontWeight: 'bold' }}>{platformInfo.actual}</Text>
                              </Text>
                            ) : (
                              <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>
                                {platformInfo.display || '--'}
                              </Text>
                            )}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                </View>
              );
            });
          })()}
          </View>
          <View style={styles.disclaimerContainer}>
            <Text style={[styles.disclaimerText, { color: colors.textMuted }]}>
              {t('disclaimer')}
            </Text>
          </View>
        </ScrollView>
      {toastMsg && (
        <Animated.View style={[
          toastMsg === t('refreshSuccess') ? [styles.checkmarkBubble, { top: Platform.OS === 'ios' ? headerHeight + 50 : headerHeight + 84 }] : styles.toastContainer, 
          { 
            opacity: toastFade,
            backgroundColor: toastMsg === t('refreshSuccess') ? '#FFFFFF' : colors.surface,
            borderColor: toastMsg === t('refreshSuccess') ? 'transparent' : colors.primary,
            borderWidth: toastMsg === t('refreshSuccess') ? 0 : 1,
          }
        ]}>
          {toastMsg === t('refreshSuccess') ? (
            <MaterialIcons name="check" size={24} color={colors.primary} />
          ) : (
            <Text style={[styles.toastText, { color: colors.primary }]}>{toastMsg}</Text>
          )}
        </Animated.View>
      )}
      <Modal visible={selectedAlert !== null} transparent animationType="fade" onRequestClose={closeAlertDetails}>
        <Pressable style={styles.alertModalBackdrop} onPress={closeAlertDetails}>
          <Pressable style={[styles.alertModal, { backgroundColor: colors.surface }]} onPress={() => undefined}>
            <View style={styles.alertModalHeader}>
              <View style={styles.alertModalTitleRow}>
                <MaterialIcons name="warning" size={20} color="#F59E0B" />
                <Text style={[styles.alertModalTitle, { color: colors.textPrimary }]}>{selectedAlert?.title || t('alertDetails')}</Text>
              </View>
            </View>
            <ScrollView contentContainerStyle={styles.alertModalContent}>
              <Text style={[styles.alertModalText, { color: colors.textPrimary }]}>
                {showTranslatedAlert ? translatedAlertText : selectedAlert?.text}
              </Text>
              {selectedAlert?.timestamp ? (
                <View style={[styles.alertDateNotice, { backgroundColor: selectedAlertIsOlderThanToday ? '#FEF2F2' : '#FFFBEB' }]}>
                  <MaterialIcons name={selectedAlertIsOlderThanToday ? 'priority-high' : 'schedule'} size={18} color={selectedAlertIsOlderThanToday ? '#DC2626' : '#D97706'} />
                  <View style={styles.alertDateCopy}>
                    <Text style={[styles.alertModalDate, { color: selectedAlertIsOlderThanToday ? '#B91C1C' : '#92400E' }]}>
                      {t('alertPublished')}: {new Date(selectedAlert.timestamp).toLocaleString(language === 'it' ? 'it-IT' : language === 'en' ? 'en-US' : 'zh-CN', { timeZone: 'Europe/Rome', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }
                      )}
                    </Text>
                    {selectedAlertIsOlderThanToday ? (
                      <Text style={styles.alertOlderWarning}>{t('alertOlderWarning')}</Text>
                    ) : null}
                  </View>
                </View>
              ) : null}
              <Text style={[styles.alertSource, { color: colors.textSecondary }]}>{t('source')}: ViaggiaTreno / Trenitalia</Text>
              <Text style={[styles.alertReference, { color: colors.textMuted }]}>{t('alertReference')}</Text>
              {showTranslatedAlert ? <Text style={[styles.alertReference, { color: colors.textMuted }]}>{t('translationReference')}</Text> : null}
            </ScrollView>
            <View style={styles.alertModalActions}>
              <Pressable
                onPress={toggleAlertTranslation}
                disabled={isTranslatingAlert}
                style={({ pressed }) => [styles.alertActionButton, { borderColor: colors.primary, opacity: pressed || isTranslatingAlert ? 0.65 : 1 }]}
              >
                {isTranslatingAlert ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={[styles.alertActionText, { color: colors.primary }]}>{showTranslatedAlert ? t('showOriginal') : t('translate')}</Text>}
              </Pressable>
              <Pressable onPress={closeAlertDetails} style={[styles.alertActionButton, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                <Text style={[styles.alertActionText, { color: '#FFFFFF' }]}>{t('close')}</Text>
              </Pressable>
            </View>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  backButton: {
    width: 40,
    padding: 8,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: 'bold',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    paddingTop: 100,
  },
  statusText: {
    marginTop: 12,
    fontSize: 14,
  },
  errorText: {
    fontSize: 14,
    marginTop: 12,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 16,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  dashboardCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 24,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
  },
  dashboardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 8,
    marginBottom: 16,
  },
  delayBadgeText: {
    fontSize: 13,
    flexShrink: 0,
    maxWidth: '100%',
    marginLeft: 'auto',
    textAlign: 'right',
  },
  endpointsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  endpointCol: {
    flex: 2,
    overflow: 'hidden',
  },
  arrowCol: {
    flex: 1,
    alignItems: 'center',
  },
  endpointLabel: {
    fontSize: 10,
    marginBottom: 2,
    textTransform: 'uppercase',
  },
  endpointName: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  endpointTime: {
    fontSize: 12,
  },
  newEndpointsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingVertical: 4,
  },
  endpointIndicatorCol: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    width: 12,
  },
  indicatorDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  indicatorLine: {
    width: 1,
    height: 12,
    marginVertical: 2,
  },
  newEndpointsLeft: {
    flex: 1,
    marginRight: 16,
  },
  newEndpointsRight: {
    alignItems: 'flex-end',
    width: 100,
  },
  newEndpointRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  newEndpointRoleLabel: {
    fontSize: 10,
    fontWeight: '600',
    width: 42,
  },
  newEndpointName: {
    fontSize: 15,
    fontWeight: 'bold',
    flex: 1,
  },
  newTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  newTimeLabel: {
    fontSize: 10,
    marginRight: 8,
  },
  newTimeText: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  lastReportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  lastReportText: {
    fontSize: 11,
    flex: 1,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  timelineWrapper: {
    paddingLeft: 4,
  },
  timelineNodeRow: {
    flexDirection: 'row',
    minHeight: 80,
  },
  timelineLeftCol: {
    alignItems: 'center',
    width: 24,
  },
  verticalLine: {
    width: 3,
  },
  circleNode: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 4,
  },
  pulseInner: {
    // used inside active node
  },
  timelineCard: {
    flex: 1,
    marginLeft: 12,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
    justifyContent: 'center',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  stationNameText: {
    fontSize: 14,
    fontWeight: 'bold',
    flexShrink: 1,
  },
  stationPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  stopDelayText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  suppressedBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  suppressedBadgeText: {
    fontSize: 9,
    fontWeight: 'bold',
  },
  cardInfoGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  infoCol: {
    flex: 3,
  },
  trackCol: {
    flex: 2,
    alignItems: 'flex-end',
  },
  timeLabel: {
    fontSize: 11,
    marginBottom: 2,
  },
  theoreticalTimeText: {
    fontSize: 10,
  },
  alertsContainer: {
    width: '100%',
  },
  alertCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 5,
    padding: 12,
    marginBottom: 8,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  alertHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  alertTitle: {
    fontSize: 13,
    fontWeight: 'bold',
  },
  alertText: {
    fontSize: 12,
    lineHeight: 18,
  },
  alertDate: {
    fontSize: 10,
    marginTop: 6,
    textAlign: 'right',
  },
  timeRow: {
    position: 'relative',
  },
  nextDayMarkerText: {
    position: 'absolute',
    left: -37,
    top: -3,
    width: 18,
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 11,
    textAlign: 'right',
  },
  alertSummary: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 5,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  alertSummaryText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  alertUnavailable: {
    minHeight: 38,
    marginBottom: 16,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  alertUnavailableText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
  },
  alertModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.44)',
    justifyContent: 'center',
    padding: 24,
  },
  alertModal: {
    maxHeight: '78%',
    borderRadius: 14,
    overflow: 'hidden',
  },
  alertModalHeader: {
    minHeight: 56,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128, 128, 128, 0.25)',
  },
  alertModalTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  alertModalTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  alertCloseButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertModalContent: {
    padding: 18,
    gap: 10,
  },
  alertModalText: {
    fontSize: 15,
    lineHeight: 23,
  },
  alertModalDate: {
    fontSize: 12,
    fontWeight: '700',
  },
  alertDateNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 8,
    padding: 10,
  },
  alertDateCopy: {
    flex: 1,
  },
  alertOlderWarning: {
    marginTop: 4,
    color: '#B91C1C',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  alertSource: {
    fontSize: 12,
    fontWeight: '600',
  },
  alertReference: {
    fontSize: 11,
    lineHeight: 16,
  },
  alertModalActions: {
    flexDirection: 'row',
    gap: 10,
    padding: 18,
    paddingTop: 0,
  },
  alertActionButton: {
    minHeight: 44,
    flex: 1,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertActionText: {
    fontSize: 14,
    fontWeight: '600',
  },
  verticalLineContainer: {
    width: 3,
    position: 'relative',
    overflow: 'hidden',
  },
  verticalLineProgress: {
    width: 3,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  dateSelectorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateCapsule: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    marginLeft: 6,
  },
  dateCapsuleText: {
    fontSize: 10,
  },
  disclaimerContainer: {
    padding: 16,
    paddingTop: 16,
    paddingBottom: 32,
    alignItems: 'center',
  },
  disclaimerText: {
    fontSize: 10,
    lineHeight: 14,
    textAlign: 'center',
  },
  toastContainer: {
    position: 'absolute',
    top: 100,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
    zIndex: 99999,
    borderWidth: 1,
  },
  toastText: {
    fontSize: 13,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  checkmarkBubble: {
    position: 'absolute',
    left: '50%',
    marginLeft: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 4,
    zIndex: 99999,
  },
});

const ProgressBarLine = ({ progress, colors }: { progress: number; colors: any }) => {
  return (
    <View
      style={{
        position: 'absolute',
        top: 35,
        bottom: -35,
        left: 10.5,
        width: 3,
        backgroundColor: colors.border,
        overflow: 'hidden'
      }}
    >
      {progress > 0 && (
        <View
          style={{
            backgroundColor: colors.success,
            height: `${progress * 100}%`,
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0
          }}
        />
      )}
    </View>
  );
};
