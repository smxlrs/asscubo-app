import { networkErrorText } from '../../../lib/networkMessages';
import React, { useState, useEffect, useRef } from 'react';
import { networkErrorKey } from '../../../lib/network';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
  ScrollView,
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
import { appAlert as Alert } from '../../../lib/appAlert';
import { useTheme, Language } from '../../../context/ThemeContext';
import {
  getStationBoard,
  getCleanStationName,
  searchTrain,
  getOperatorInfo,
  getTrainStatus,
  getFutureItaloTrainSchedule,
  VtBoardEntry,
  cleanPlatform,
  getRomeTimestampFromLocalDate,
  formatRomeTimeStr
} from '../../../lib/viaggiaTrenoService';
import { MarqueeText } from '../../../components/MarqueeText';
import { TrainIdentity } from '../../../components/train/TrainIdentity';
const LOCALIZED: Record<Language, Record<string, string>> = {
  zh: {
    title: '车站大盘',
    departures: '出发',
    arrivals: '到达',
    loading: '正在获取数据...',
    error: '网络似乎出了点问题',
    noTrains: '当前时段内暂无列车信息',
    platform: '站台',
    delay: '晚点',
    onTime: '正点',
    cancelled: '已停运',
    refresh: '刷新',
    back: '返回',
    resolving: '正在解析车次...',
    noDetails: '无法获取该车次的详细运行信息。',
    disclaimer: '本服务展示的列车时刻、延误及站台等数据均来自意大利铁路公开实时运营信息，仅供出行参考。实际运行请以车站大屏幕及官方购票App（Trenitalia / Italo）实时公告为准。',
    thisStation: '此站',
    depSuffix: ' (出发)',
    arrSuffix: ' (到达)',
    originStation: '始发站',
    refreshSuccess: '刷新成功'
  },
  'zh-Hant': {
    title: '車站大盤',
    departures: '出發',
    arrivals: '到達',
    loading: '正在獲取數據...',
    error: '網絡似乎出了點問題',
    noTrains: '當前時段內暫無列車資訊',
    platform: '站台',
    delay: '晚點',
    onTime: '正點',
    cancelled: '已停運',
    refresh: '刷新',
    back: '返回',
    resolving: '正在解析車次...',
    noDetails: '無法獲取該車次的詳細運行資訊。',
    disclaimer: '本服務展示的列車時刻、延誤及月台等數據均來自義大利鐵路公開即時營運資訊，僅供出行參考。實際運行請以車站大屏幕及鐵路官方App（Trenitalia / Italo）即時公告為準。',
    thisStation: '此站',
    depSuffix: ' (出發)',
    arrSuffix: ' (到達)',
    originStation: '始發站',
    refreshSuccess: '刷新成功'
  },
  en: {
    title: 'Station Board',
    departures: 'Departures',
    arrivals: 'Arrivals',
    loading: 'Loading station board...',
    error: 'Network seems to have some problem',
    noTrains: 'No trains scheduled for this period',
    platform: 'Track',
    delay: 'Delay',
    onTime: 'On Time',
    cancelled: 'Cancelled',
    refresh: 'Refresh',
    back: 'Back',
    resolving: 'Resolving train...',
    noDetails: 'No details available for this train.',
    disclaimer: 'The train schedules, delays, and platform info displayed here are retrieved from Italian rail public live data and are for reference only. Please refer to station screens and official apps for actual operations.',
    thisStation: 'This station',
    depSuffix: ' (Dep)',
    arrSuffix: ' (Arr)',
    originStation: 'Origin station',
    refreshSuccess: 'Refresh successful'
  },
  it: {
    title: 'Tabellone Stazione',
    departures: 'Partenze',
    arrivals: 'Arrivi',
    loading: 'Caricamento tabellone...',
    error: 'Sembra esserci un problema di rete',
    noTrains: 'Nessun treno in programmazione',
    platform: 'Binario',
    delay: 'Ritardo',
    onTime: 'In Orario',
    cancelled: 'Cancellato',
    refresh: 'Aggiorna',
    back: 'Indietro',
    resolving: 'Verifica treno...',
    noDetails: 'Dettagli non disponibili per questo treno.',
    disclaimer: 'Gli orari, ritardi e binari dei treni mostrati sono tratti dai dati pubblici in tempo reale delle ferrovie italiane e hanno valore puramente informativo. Fare riferimento ai tabelloni di stazione e alle app ufficiali per l\'operatività reale.',
    thisStation: 'Questa stazione',
    depSuffix: ' (Part)',
    arrSuffix: ' (Arr)',
    originStation: 'Stazione di origine',
    refreshSuccess: 'Aggiornato con successo'
  }
};

const extraTimesKey = (stationId: string, mode: 'departures' | 'arrivals', entry: VtBoardEntry) =>
  `${stationId}_${mode}_${entry.trainNumber}_${entry.originStationID}_${entry.timestamp}`;

const matchPlatformFromStatus = (status: any, targetStationID: string) => {
  if (!status || !status.stops || !targetStationID) return null;
  const clean = (id: string) => String(id || '').trim().replace(/^S/i, '').replace(/^0+/, '');
  const targetClean = clean(targetStationID);
  
  const stop = status.stops.find((s: any) => clean(s.stationId) === targetClean);
  if (stop) {
    return {
      scheduledPlatform: stop.scheduledPlatform || '',
      actualPlatform: stop.actualPlatform || ''
    };
  }
  return null;
};

const normalizePlatform = (p: string) => {
  return cleanPlatform(p).toUpperCase();
};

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

export default function StationBoardScreen() {
  const { width } = useWindowDimensions();
  const { colors, language } = useTheme();
  
  // Local params
  const { stationID, stationName: routeStationName, mode, linkVisit } = useLocalSearchParams<{
    stationID: string;
    stationName?: string;
    mode?: 'departures' | 'arrivals';
    linkVisit?: string;
  }>();
  const label = routeStationName?.trim();
  const stationName = label && label.toUpperCase() !== stationID?.toUpperCase()
    ? label
    : getCleanStationName('', stationID) || stationID;
  const requestedMode = mode === 'arrivals' ? 'arrivals' : 'departures';

  // Localizer
  const t = (key: string) => {
    return LOCALIZED[language]?.[key] || LOCALIZED['en']?.[key] || key;
  };

  const [boardMode, setBoardMode] = useState<'departures' | 'arrivals'>(requestedMode);
  const boardModeRef = useRef(boardMode);
  boardModeRef.current = boardMode;
  const [departures, setDepartures] = useState<VtBoardEntry[]>([]);
  const [arrivals, setArrivals] = useState<VtBoardEntry[]>([]);
  const [loadingDep, setLoadingDep] = useState(true);
  const [loadingArr, setLoadingArr] = useState(true);
  const [refreshingDep, setRefreshingDep] = useState(false);
  const [refreshingArr, setRefreshingArr] = useState(false);
  const [errorDep, setErrorDep] = useState('');
  const [errorArr, setErrorArr] = useState('');
  const [resolvingTrain, setResolvingTrain] = useState(false);
  const [isStarred, setIsStarred] = useState(false);

  const [headerHeight, setHeaderHeight] = useState(100);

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

  const scrollViewRef = useRef<any>(null);
  const initialOffset = useRef({ x: requestedMode === 'arrivals' ? width : 0, y: 0 }).current;
  const scrollX = useRef(new Animated.Value(initialOffset.x)).current;

  const translateX = scrollX.interpolate({
    inputRange: [0, width],
    outputRange: [0, width / 2],
    extrapolate: 'clamp'
  });

  const handleScroll = (event: any) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const page = Math.round(offsetX / width);
    if (page === 0 && boardMode !== 'departures') {
      setBoardMode('departures');
    } else if (page === 1 && boardMode !== 'arrivals') {
      setBoardMode('arrivals');
    }
  };

  // States for background back-filling of missing endpoint times
  const [extraTrainTimes, setExtraTrainTimes] = useState<Record<string, { departureTime: number; arrivalTime: number; scheduledPlatform: string; actualPlatform: string }>>({});
  const boardRequestVersion = useRef({ departures: 0, arrivals: 0 });
  const extraTimesCache = useRef<Record<string, { departureTime: number; arrivalTime: number; scheduledPlatform: string; actualPlatform: string }>>({});

  const FAVORITE_STATIONS_KEY = '@ag_favorite_stations';

  useEffect(() => {
    fetchBoardData('departures');
    fetchBoardData('arrivals');
    checkStarredStatus();
  }, [stationID]);

  useEffect(() => {
    const x = requestedMode === 'arrivals' ? width : 0;
    setBoardMode(requestedMode);
    const timer = setTimeout(() => {
      scrollViewRef.current?.scrollTo({ x, animated: false });
      scrollX.setValue(x);
      setBoardMode(requestedMode);
    }, 100);
    return () => clearTimeout(timer);
  }, [stationID, requestedMode, linkVisit, scrollX]);

  useEffect(() => {
    const x = boardModeRef.current === 'arrivals' ? width : 0;
    scrollViewRef.current?.scrollTo({ x, animated: false });
    scrollX.setValue(x);
  }, [width, scrollX]);

  const checkStarredStatus = async () => {
    if (!stationID) return;
    try {
      const favsJson = await AsyncStorage.getItem(FAVORITE_STATIONS_KEY);
      const favs = favsJson ? JSON.parse(favsJson) : [];
      const starred = favs.some((f: any) => String(f.id) === String(stationID));
      setIsStarred(starred);
    } catch (e) {
      console.warn('Failed to check station star status:', e);
    }
  };

  const toggleStar = async () => {
    if (!stationID || !stationName) return;
    try {
      const favsJson = await AsyncStorage.getItem(FAVORITE_STATIONS_KEY);
      let favs = favsJson ? JSON.parse(favsJson) : [];
      const isAlreadyStarred = favs.some((f: any) => String(f.id) === String(stationID));
      
      if (isAlreadyStarred) {
        favs = favs.filter((f: any) => String(f.id) !== String(stationID));
      } else {
        const stationItem = {
          id: stationID,
          name: stationName
        };
        favs = [stationItem, ...favs];
      }
      
      await AsyncStorage.setItem(FAVORITE_STATIONS_KEY, JSON.stringify(favs));
      setIsStarred(!isAlreadyStarred);
    } catch (e) {
      console.warn('Failed to toggle station star:', e);
    }
  };

  const fetchBoardData = async (targetMode: 'departures' | 'arrivals', isRef = false) => {
    if (!stationID) return;
    const requestVersion = ++boardRequestVersion.current[targetMode];
    if (targetMode === 'departures') {
      if (!isRef) setLoadingDep(true);
      setErrorDep('');
    } else {
      if (!isRef) setLoadingArr(true);
      setErrorArr('');
    }
    try {
      const data = await getStationBoard(stationID, targetMode);
      if (requestVersion !== boardRequestVersion.current[targetMode]) return;
      
      // Filter out trains that already arrived/departed more than 30 minutes ago
      const now = getRomeTimestampFromLocalDate(new Date());
      const filteredData = data.filter(entry => {
        if (!entry.scheduledTime) return true;
        const delayMins = entry.delay || 0;
        const expectedTime = entry.scheduledTime + (delayMins * 60 * 1000);
        // Keep if expected time is in the future, or in the past by at most 30 minutes
        return expectedTime >= now - 30 * 60 * 1000;
      });

      if (targetMode === 'departures') {
        setDepartures(filteredData);
      } else {
        setArrivals(filteredData);
      }
      triggerBackgroundTimeLoading(filteredData, targetMode, isRef);
      if (isRef) {
        triggerToast(t('refreshSuccess'));
      }
    } catch (e) {
      if (requestVersion !== boardRequestVersion.current[targetMode]) return;
      if (targetMode === 'departures') {
        setDepartures([]);
        setErrorDep(networkErrorKey(e));
      } else {
        setArrivals([]);
        setErrorArr(networkErrorKey(e));
      }
    } finally {
      if (requestVersion === boardRequestVersion.current[targetMode]) {
        if (targetMode === 'departures') {
          setLoadingDep(false);
          setRefreshingDep(false);
        } else {
          setLoadingArr(false);
          setRefreshingArr(false);
        }
      }
    }
  };

  const triggerBackgroundTimeLoading = (boardEntries: VtBoardEntry[], targetMode: 'departures' | 'arrivals', force = false) => {
    const requestVersion = boardRequestVersion.current[targetMode];
    const loadTimes = async () => {
      for (const entry of boardEntries) {
        if (requestVersion !== boardRequestVersion.current[targetMode]) return;
        if (!entry.trainNumber || !entry.originStationID || !entry.timestamp) continue;
        const cacheKey = extraTimesKey(stationID || '', targetMode, entry);
        if (!force && extraTimesCache.current[cacheKey]) continue;

        try {
          let status = await getTrainStatus(entry.originStationID, entry.trainNumber, String(entry.timestamp));
          if (requestVersion !== boardRequestVersion.current[targetMode]) return;
          if (!status && entry.codiceCliente === 'ITALO') {
            status = await getFutureItaloTrainSchedule(entry.trainNumber, entry.origin, entry.destination, entry.scheduledTime, targetMode, entry);
          }
          if (requestVersion !== boardRequestVersion.current[targetMode]) return;
          if (status) {
            const platforms = matchPlatformFromStatus(status, stationID || '');
            const timeObj = {
              departureTime: status.scheduledDepartureTime,
              arrivalTime: status.scheduledArrivalTime,
              scheduledPlatform: platforms?.scheduledPlatform || '',
              actualPlatform: platforms?.actualPlatform || ''
            };
            extraTimesCache.current[cacheKey] = timeObj;
            setExtraTrainTimes(prev => ({
              ...prev,
              [cacheKey]: timeObj
            }));
          }
        } catch (err) {
          console.warn(`Failed to fetch extra times for train ${entry.trainNumber}:`, err);
        }
      }
    };
    return loadTimes();
  };

  const handleRefresh = () => {
    if (boardMode === 'departures') {
      setRefreshingDep(true);
      fetchBoardData('departures', true);
    } else {
      setRefreshingArr(true);
      fetchBoardData('arrivals', true);
    }
  };

  const handleRefreshDep = () => {
    setRefreshingDep(true);
    fetchBoardData('departures', true);
  };

  const handleRefreshArr = () => {
    setRefreshingArr(true);
    fetchBoardData('arrivals', true);
  };

  const handleTrainPress = async (entry: VtBoardEntry, selectedMode = boardMode) => {
    if (resolvingTrain) return;
    setResolvingTrain(true);
    try {
      // The board already identifies the operator and run. Future Italo trains
      // may have no live detail yet; do not route them through Trenitalia search.
      let matches = entry.codiceCliente === 'ITALO' ? [] : await searchTrain(entry.trainNumber, 'trenitalia');
      if (matches.length === 0 && entry.codiceCliente === 'ITALO') {
        matches = [{
          label: `${entry.trainNumber} - ${entry.origin.toUpperCase()} (Italo)`,
          number: entry.trainNumber,
          departureStationID: 'ITALO',
          timestamp: String(entry.timestamp)
        }];
      }
      
      if (matches.length === 0) {
        Alert.alert(t('title'), t('noDetails'));
      } else if (matches.length === 1) {
        router.push({
          pathname: '/tools/train/train-status',
          params: {
            trainNumber: matches[0].number,
            departureStationID: matches[0].departureStationID,
            timestamp: matches[0].timestamp,
            origin: entry.origin,
            destination: entry.destination,
            scheduledTime: String(entry.scheduledTime),
            category: entry.category,
            boardMode: selectedMode,
            boardPlatform: entry.scheduledPlatform,
            boardActualPlatform: entry.actualPlatform,
          }
        });
      } else {
        // Try exact match first using departureStationID and timestamp
        const cleanStationId = (id: string) => String(id || '').trim().toUpperCase().replace(/^S/i, '').replace(/^0+/, '');
        let matched = matches.find(m => {
          const mStation = cleanStationId(m.departureStationID);
          const entryStation = cleanStationId(entry.originStationID);
          const mTime = String(m.timestamp).trim();
          const entryTime = String(entry.timestamp).trim();
          return mStation === entryStation && mTime === entryTime;
        });

        // Fallback 1: Match by departureStationID only
        if (!matched) {
          matched = matches.find(m => {
            const mStation = cleanStationId(m.departureStationID);
            const entryStation = cleanStationId(entry.originStationID);
            return mStation === entryStation;
          });
        }

        // Fallback 2: Match by name overlap (either substring or word overlap)
        if (!matched) {
          matched = matches.find(m => {
            const labelLower = m.label.toLowerCase();
            const originLower = entry.origin.toLowerCase();
            
            if (originLower && (labelLower.includes(originLower) || originLower.includes(labelLower.split('-')[1]?.trim().toLowerCase() || ''))) {
              return true;
            }
            
            // Check for word overlap (match if any word of length >= 3 in origin is in the label)
            if (originLower) {
              const originWords = originLower.split(/[\s.\-]+/).filter(w => w.length >= 3);
              for (const word of originWords) {
                if (labelLower.includes(word)) {
                  return true;
                }
              }
            }
            return false;
          });
        }

        // Final fallback: use the first match
        if (!matched) {
          matched = matches[0];
        }
        
        router.push({
          pathname: '/tools/train/train-status',
          params: {
            trainNumber: matched.number,
            departureStationID: matched.departureStationID,
            timestamp: matched.timestamp,
            origin: entry.origin,
            destination: entry.destination,
            scheduledTime: String(entry.scheduledTime),
            category: entry.category,
            boardMode: selectedMode,
            boardPlatform: entry.scheduledPlatform,
            boardActualPlatform: entry.actualPlatform,
          }
        });
      }
    } catch (err) {
      Alert.alert(t('title'), t('noDetails'));
    } finally {
      setResolvingTrain(false);
    }
  };

  const formatTimeStr = (timestamp: number) => {
    return formatRomeTimeStr(timestamp);
  };

  const renderTrainItem = ({ item, listMode }: { item: VtBoardEntry; listMode: 'departures' | 'arrivals' }) => {
    const timeStr = formatTimeStr(item.scheduledTime);
    
    // Delay text color & content
    let delayColor = colors.textSecondary;
    let delayText = t('onTime');
    if (item.isCancelled) {
      delayColor = colors.error;
      delayText = t('cancelled');
    } else if (item.delay > 0) {
      delayColor = colors.error;
      delayText = `+${item.delay}'`;
    } else if (item.delay < 0) {
      delayColor = colors.success;
      delayText = `${item.delay}'`;
    }

    const cacheKey = extraTimesKey(stationID || '', listMode, item);
    const extraTime = extraTrainTimes[cacheKey];

    const scheduledPlatform = item.scheduledPlatform || extraTime?.scheduledPlatform || '';
    const actualPlatform = item.actualPlatform || extraTime?.actualPlatform || '';

    // Platform track changes
    const platformInfo = getPlatformDisplayInfo(scheduledPlatform, actualPlatform);

    // Operator branding details
    const op = getOperatorInfo(item.codiceCliente, item.category);
    return (
      <Pressable
        style={({ pressed }) => [
          styles.trainCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            opacity: pressed ? 0.9 : 1
          }
        ]}
        onPress={() => handleTrainPress(item, listMode)}
      >
        <View style={[styles.cardMain, { marginBottom: 0 }]}>
          <View style={styles.trainInfo}>
            {/* Operator and Train number row */}
            <TrainIdentity
              trainNumber={item.trainNumber}
              category={item.category}
              codiceCliente={item.codiceCliente}
              style={styles.trainIdentity}
            />

            {/* Structured timeline routes origin/destination */}
            <View style={styles.boardTimeline}>
              {(() => {
                return listMode === 'departures' ? (
                  <>
                    <View style={styles.boardTimelineStep}>
                      <View style={[styles.timelineMiniDot, { backgroundColor: op.color }]} />
                      <Text style={[styles.timelineMiniTime, { color: colors.textPrimary }]}>{timeStr}</Text>
                      <View style={styles.timelineMiniStationContainer}>
                        <MarqueeText
                          style={[styles.timelineMiniStation, { color: colors.textSecondary }]}
                          text={`${stationName || t('thisStation')}${t('depSuffix')}`}
                        />
                      </View>
                    </View>
                    <View style={[styles.timelineMiniLine, { backgroundColor: colors.border }]} />
                    <View style={styles.boardTimelineStep}>
                      <View style={[styles.timelineMiniDot, { borderColor: op.color, borderWidth: 1.5, backgroundColor: 'transparent' }]} />
                      <Text style={[styles.timelineMiniTime, { color: colors.textMuted }]}>
                        {extraTime ? formatTimeStr(extraTime.arrivalTime) : '--:--'}
                      </Text>
                      <View style={styles.timelineMiniStationContainer}>
                        <MarqueeText
                          style={[styles.timelineMiniStation, { color: colors.textSecondary }]}
                          text={item.destination}
                        />
                      </View>
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.boardTimelineStep}>
                      <View style={[styles.timelineMiniDot, { backgroundColor: op.color }]} />
                      <Text style={[styles.timelineMiniTime, { color: colors.textMuted }]}>
                        {item.originDepartureTime ? formatTimeStr(item.originDepartureTime) : (extraTime ? formatTimeStr(extraTime.departureTime) : '--:--')}
                      </Text>
                      <View style={styles.timelineMiniStationContainer}>
                        <MarqueeText
                          style={[styles.timelineMiniStation, { color: colors.textSecondary }]}
                          text={item.origin || t('originStation')}
                        />
                      </View>
                    </View>
                    <View style={[styles.timelineMiniLine, { backgroundColor: colors.border }]} />
                    <View style={styles.boardTimelineStep}>
                      <View style={[styles.timelineMiniDot, { borderColor: op.color, borderWidth: 1.5, backgroundColor: 'transparent' }]} />
                      <Text style={[styles.timelineMiniTime, { color: colors.textPrimary }]}>{timeStr}</Text>
                      <View style={styles.timelineMiniStationContainer}>
                        <MarqueeText
                          style={[styles.timelineMiniStation, { color: colors.textSecondary }]}
                          text={`${stationName || t('thisStation')}${t('arrSuffix')}`}
                        />
                      </View>
                    </View>
                  </>
                );
              })()}
            </View>
          </View>

          {/* Delay Badge & Platform */}
          <View style={styles.cardRight}>
            {(actualPlatform !== '' || scheduledPlatform !== '') ? (
              <View style={{ marginBottom: 6, flexDirection: 'row', alignItems: 'center' }}>
                <MaterialIcons name="train" size={13} color={colors.textSecondary} style={{ marginRight: 2 }} />
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                  {t('platform')}:{' '}
                  {platformInfo.hasChange ? (
                    <Text>
                      <Text style={{ textDecorationLine: 'line-through' }}>{platformInfo.scheduled}</Text>{' '}
                      <Text style={{ color: '#F59E0B', fontWeight: 'bold' }}>{platformInfo.actual}</Text>
                    </Text>
                  ) : (
                    <Text style={{ fontWeight: 'bold', color: colors.textPrimary }}>
                      {platformInfo.display}
                    </Text>
                  )}
                </Text>
              </View>
            ) : (
              <View style={{ marginBottom: 6, flexDirection: 'row', alignItems: 'center' }}>
                <MaterialIcons name="train" size={13} color={colors.textSecondary} style={{ marginRight: 2 }} />
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                  {t('platform')}: <Text style={{ color: colors.textMuted }}>--</Text>
                </Text>
              </View>
            )}

            <View style={[styles.delayPill, { backgroundColor: delayColor + '15' }]}>
              <Text style={[styles.delayText, { color: delayColor, fontWeight: 'bold' }]}>
                {delayText}
              </Text>
            </View>
          </View>
        </View>
      </Pressable>
    );
  };

  const renderFooter = () => {
    const listLength = boardMode === 'departures' ? departures.length : arrivals.length;
    if (listLength === 0) return null;
    return (
      <View style={styles.disclaimerContainer}>
        <Text style={[styles.disclaimerText, { color: colors.textMuted }]}>
          {t('disclaimer')}
        </Text>
      </View>
    );
  };

  const isCurrentTabLoading = boardMode === 'departures' ? (refreshingDep || loadingDep) : (refreshingArr || loadingArr);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top']}
    >
      <View onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} style={styles.backButton}>
            <MaterialIcons name="arrow-back" size={24} color="#A31621" />
          </Pressable>
          <View style={styles.headerTitleContainer}>
            <MarqueeText
              style={[styles.headerTitle, { color: colors.textPrimary, textAlign: 'center' }]}
              text={stationName || t('title')}
            />
          </View>
          <TrainDetailMenu starred={isStarred} onFavorite={stationID ? toggleStar : undefined}
            onShare={stationID ? () => shareTool(stationName || stationID, shareLink('train', 'station', stationID, boardMode), language) : undefined}
            onRefresh={handleRefresh} refreshing={isCurrentTabLoading} />
        </View>

        {/* Mode Selector */}
        <View style={[styles.modeSelector, { borderBottomColor: colors.border }]}>
          <Pressable
            style={styles.modeTab}
            onPress={() => {
              setBoardMode('departures');
              scrollViewRef.current?.scrollTo({ x: 0, animated: true });
            }}
          >
            <Text
              style={[
                styles.modeTabText,
                { color: boardMode === 'departures' ? colors.primary : colors.textSecondary }
              ]}
            >
              {t('departures')}
            </Text>
          </Pressable>
          <Pressable
            style={styles.modeTab}
            onPress={() => {
              setBoardMode('arrivals');
              scrollViewRef.current?.scrollTo({ x: width, animated: true });
            }}
          >
            <Text
              style={[
                styles.modeTabText,
                { color: boardMode === 'arrivals' ? colors.primary : colors.textSecondary }
              ]}
            >
              {t('arrivals')}
            </Text>
          </Pressable>

          {/* Sliding Indicator */}
          <Animated.View
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              width: width / 2,
              height: 2,
              backgroundColor: colors.primary,
              transform: [{ translateX }]
            }}
          />
        </View>
      </View>

      <Animated.ScrollView
        ref={scrollViewRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScroll}
        style={{ flex: 1 }}
        contentContainerStyle={{ width: width * 2 }}
        scrollEventThrottle={16}
        contentOffset={initialOffset}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          {
            useNativeDriver: true,
            listener: (event: any) => {
              const offsetX = event.nativeEvent.contentOffset.x;
              const page = Math.round(offsetX / width);
              if (page === 0 && boardMode !== 'departures') {
                setBoardMode('departures');
              } else if (page === 1 && boardMode !== 'arrivals') {
                setBoardMode('arrivals');
              }
            }
          }
        )}
      >
        {/* Departures Page */}
        <View style={{ width: width, flex: 1 }}>
          {loadingDep ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.statusText, { color: colors.textSecondary }]}>{t('loading')}</Text>
            </View>
          ) : errorDep ? (
            <View style={styles.centerContainer}>
              <MaterialIcons name="error-outline" size={48} color={colors.error} />
              <Text style={[styles.errorText, { color: colors.error }]}>{networkErrorText(errorDep, language)}</Text>
              <Pressable
                onPress={handleRefreshDep}
                style={[styles.retryBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.retryBtnText}>{t('refresh')}</Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={departures}
              keyExtractor={(item, index) => `${item.trainNumber}_${index}`}
              renderItem={({ item }) => renderTrainItem({ item, listMode: 'departures' })}
              contentContainerStyle={styles.listContent}
              refreshControl={
                <RefreshControl 
                  refreshing={refreshingDep} 
                  onRefresh={handleRefreshDep} 
                  colors={[colors.primary]} 
                  progressViewOffset={20}
                />
              }
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <MaterialIcons name="inbox" size={48} color={colors.textMuted} />
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{t('noTrains')}</Text>
                </View>
              }
              ListFooterComponent={renderFooter}
            />
          )}
        </View>

        {/* Arrivals Page */}
        <View style={{ width: width, flex: 1 }}>
          {loadingArr ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.statusText, { color: colors.textSecondary }]}>{t('loading')}</Text>
            </View>
          ) : errorArr ? (
            <View style={styles.centerContainer}>
              <MaterialIcons name="error-outline" size={48} color={colors.error} />
              <Text style={[styles.errorText, { color: colors.error }]}>{networkErrorText(errorArr, language)}</Text>
              <Pressable
                onPress={handleRefreshArr}
                style={[styles.retryBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.retryBtnText}>{t('refresh')}</Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={arrivals}
              keyExtractor={(item, index) => `${item.trainNumber}_${index}`}
              renderItem={({ item }) => renderTrainItem({ item, listMode: 'arrivals' })}
              contentContainerStyle={styles.listContent}
              refreshControl={
                <RefreshControl 
                  refreshing={refreshingArr} 
                  onRefresh={handleRefreshArr} 
                  colors={[colors.primary]} 
                  progressViewOffset={20}
                />
              }
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <MaterialIcons name="inbox" size={48} color={colors.textMuted} />
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{t('noTrains')}</Text>
                </View>
              }
              ListFooterComponent={renderFooter}
            />
          )}
        </View>
      </Animated.ScrollView>

      {/* Resolving Train Loader Overlay */}
      {resolvingTrain && (
        <View style={styles.overlay}>
          <View style={[styles.overlayContent, { backgroundColor: colors.surface }]}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.overlayText, { color: colors.textPrimary }]}>{t('resolving')}</Text>
          </View>
        </View>
      )}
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
  headerTitleContainer: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  modeSelector: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modeTabText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  listContent: {
    padding: 16,
    paddingBottom: 30,
  },
  trainCard: {
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 12,
    padding: 12,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  cardMain: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  trainInfo: {
    flex: 1,
    minWidth: 0,
  },
  trainIdentity: {
    width: '100%',
    marginBottom: 6,
  },
  boardTimeline: {
    marginTop: 6,
    paddingLeft: 4,
  },
  boardTimelineStep: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 18,
  },
  timelineMiniDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  timelineMiniTime: {
    fontSize: 11,
    fontWeight: '600',
    width: 38,
  },
  timelineMiniStation: {
    fontSize: 11,
  },
  timelineMiniStationContainer: {
    flex: 1,
    overflow: 'hidden',
  },
  timelineMiniLine: {
    width: 1,
    height: 6,
    marginLeft: 2.5,
  },
  cardRight: {
    alignItems: 'flex-end',
    marginLeft: 6,
    justifyContent: 'center',
    paddingTop: 3,
  },
  delayPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  delayText: {
    fontSize: 11,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingTop: 8,
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    paddingTop: 80,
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
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 14,
  },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  overlayContent: {
    padding: 24,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    width: 160,
    elevation: 10,
  },
  overlayText: {
    marginTop: 12,
    fontSize: 12,
    fontWeight: 'bold',
  },
  disclaimerContainer: {
    padding: 16,
    paddingTop: 8,
    paddingBottom: 24,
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
