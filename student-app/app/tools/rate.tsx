import { networkErrorText } from '../../lib/networkMessages';
import { fetchWithDeadline, networkErrorKey, requireSuccessfulResponse } from '../../lib/network';
import { formatRome, romeDay } from '../../lib/romeTime';
import { editRateExpression, evaluateRateExpression, isRateOperator } from '../../lib/rateCalculator';
import React, { useCallback, useEffect, useState } from 'react';
import { 
  StyleSheet, 
  Text, 
  View, 
  Pressable, 
  ScrollView, 
  ActivityIndicator, 
  Animated,
  RefreshControl,
  Platform
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CURRENCY_OPTIONS,
  DEFAULT_DISPLAYED_CURRENCY_CODES,
  DISPLAYED_CURRENCIES_STORAGE_KEY,
  getCurrencyOption,
} from '../../lib/currencies';

const DEFAULT_RATES: Record<string, number> = {};
const RATE_CACHE_KEY = 'exchange_rates_eur_v1';
type RateSnapshot = { rates: Record<string, number>; updatedAt: number };

function validSnapshot(value: unknown): value is RateSnapshot {
  if (!value || typeof value !== 'object') return false;
  const { rates, updatedAt } = value as RateSnapshot;
  return Number.isFinite(updatedAt) && updatedAt > 0 && !Number.isNaN(new Date(updatedAt).getTime())
    && Boolean(rates && rates.EUR === 1 && rates.CNY > 0
      && Object.values(rates).every(rate => typeof rate === 'number' && Number.isFinite(rate) && rate > 0));
}

const LOCALIZED = {
  zh: {
    title: '汇率换算',
    defaultRates: '使用默认汇率',
    refreshSuccess: '刷新成功',
    invalidData: '⚠ 汇率数据异常',
    offlineMode: '离线模式 (默认汇率)',
    updateFail: '⚠ 汇率更新失败，请检查网络',
    updatedAt: '更新于',
    dataSource: '数据来源：ExchangeRate-API',
    benchmarkLabel: '实时行情基准 ({name}兑人民币)',
    inputSource: '输入源',
    collapseKeyboard: '收起键盘',
    calculationError: '无法计算，请检查算式',
    noData: '无数据',
    cachedUpdateFailed: '更新失败！当前数据更新于 {date}',
    eur: '欧元',
    cny: '人民币',
    usd: '美元',
    gbp: '英镑',
    currencySettings: '显示货币',
  },
  'zh-Hant': {
    title: '匯率換算',
    defaultRates: '使用默認匯率',
    refreshSuccess: '刷新成功',
    invalidData: '⚠ 匯率數據異常',
    offlineMode: '離線模式 (默認匯率)',
    updateFail: '⚠ 匯率更新失敗，請檢查網絡',
    updatedAt: '更新於',
    dataSource: '數據來源：ExchangeRate-API',
    benchmarkLabel: '即時行情基準 ({name}兌人民幣)',
    inputSource: '輸入源',
    collapseKeyboard: '收起鍵盤',
    calculationError: '無法計算，請檢查算式',
    noData: '無資料',
    cachedUpdateFailed: '更新失敗！目前資料更新於 {date}',
    eur: '歐元',
    cny: '人民幣',
    usd: '美元',
    gbp: '英鎊',
    currencySettings: '顯示貨幣',
  },
  en: {
    title: 'Exchange Rate',
    defaultRates: 'Using default rates',
    refreshSuccess: 'Refresh successful',
    invalidData: '⚠ Invalid rates data',
    offlineMode: 'Offline mode (default rates)',
    updateFail: '⚠ Failed to update, check connection',
    updatedAt: 'Updated:',
    dataSource: 'Source: ExchangeRate-API',
    benchmarkLabel: 'Benchmark ({name} to CNY)',
    inputSource: 'Input Source',
    collapseKeyboard: 'Hide Keyboard',
    calculationError: 'Cannot calculate. Check the expression.',
    noData: 'No data',
    cachedUpdateFailed: 'Update failed! Current rates are from {date}',
    eur: 'Euro',
    cny: 'Yuan',
    usd: 'US Dollar',
    gbp: 'Pound',
    currencySettings: 'Display currencies',
  },
  it: {
    title: 'Tasso di Cambio',
    defaultRates: 'Uso tassi di default',
    refreshSuccess: 'Aggiornato con successo',
    invalidData: '⚠ Dati tasso non validi',
    offlineMode: 'Modalità offline (tassi di default)',
    updateFail: '⚠ Aggiornamento fallito, verifica la rete',
    updatedAt: 'Aggiornato il:',
    dataSource: 'Fonte: ExchangeRate-API',
    benchmarkLabel: 'Riferimento (da {name} a CNY)',
    inputSource: 'Sorgente',
    collapseKeyboard: 'Nascondi tastiera',
    calculationError: 'Impossibile calcolare. Verifica l’espressione.',
    noData: 'Nessun dato',
    cachedUpdateFailed: 'Aggiornamento fallito! Dati aggiornati al {date}',
    eur: 'Euro',
    cny: 'Yuan',
    usd: 'Dollaro USA',
    gbp: 'Sterlina',
    currencySettings: 'Valute visualizzate',
  }
};

export default function RateConverterScreen() {
  const { colors, isDark, language } = useTheme();
  const localized = LOCALIZED[language as keyof typeof LOCALIZED] || LOCALIZED.zh;

  // Exchange rates state
  const [rates, setRates] = useState<Record<string, number>>(DEFAULT_RATES);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const snapshot = React.useRef<RateSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [displayedCurrencyCodes, setDisplayedCurrencyCodes] = useState<string[]>(DEFAULT_DISPLAYED_CURRENCY_CODES);

  // Active currency editing
  const [activeCurrency, setActiveCurrency] = useState<string>('EUR');
  const [showKeypad, setShowKeypad] = useState<boolean>(true);
  const replaceNextInput = React.useRef(false);
  const [expression, setExpression] = useState<string[]>([]);
  const [inputValues, setInputValues] = useState<Record<string, string>>({
    EUR: '1', CNY: '', USD: '', GBP: '',
  });

  const displayedCurrencies = displayedCurrencyCodes
    .map((code) => getCurrencyOption(code))
    .filter((currency): currency is NonNullable<typeof currency> => Boolean(currency));

  useFocusEffect(useCallback(() => {
    let active = true;
    AsyncStorage.getItem(DISPLAYED_CURRENCIES_STORAGE_KEY)
      .then((stored) => {
        if (!stored || !active) return;
        const parsed = JSON.parse(stored);
        if (!Array.isArray(parsed)) return;
        const selected = CURRENCY_OPTIONS
          .filter((currency) => parsed.includes(currency.code))
          .map((currency) => currency.code);
        if (selected.length > 0) {
          setDisplayedCurrencyCodes(selected);
          if (!selected.includes(latestInput.current.activeCurrency)) {
            replaceNextInput.current = true;
            setExpression([]);
            setActiveCurrency(selected[0]);
          }
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []));

  // Toast state and animations
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'success' | 'error'>('success');
  const toastTimeoutRef = React.useRef<any>(null);
  const fadeAnim = React.useRef(new Animated.Value(0)).current;
  const slideAnim = React.useRef(new Animated.Value(-20)).current;

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    
    const isSuccess = msg === localized.refreshSuccess;
    const fadeInDuration = isSuccess ? 150 : 250;
    const keepDuration = isSuccess ? 1000 : 2000;
    const fadeOutDuration = 250;

    // Reset animations
    fadeAnim.setValue(0);
    slideAnim.setValue(-20);
    
    // Animate in
    if (isSuccess) {
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: fadeInDuration,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: fadeInDuration,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: fadeInDuration,
          useNativeDriver: true,
        })
      ]).start();
    }

    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    
    toastTimeoutRef.current = setTimeout(() => {
      // Animate out
      if (isSuccess) {
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: fadeOutDuration,
          useNativeDriver: true,
        }).start(() => {
          setToastMessage(null);
        });
      } else {
        Animated.parallel([
          Animated.timing(fadeAnim, {
            toValue: 0,
            duration: fadeOutDuration,
            useNativeDriver: true,
          }),
          Animated.timing(slideAnim, {
            toValue: -20,
            duration: fadeOutDuration,
            useNativeDriver: true,
          })
        ]).start(() => {
          setToastMessage(null);
        });
      }
    }, keepDuration);
  };

  const latestInput = React.useRef({ inputValues, activeCurrency });
  latestInput.current = { inputValues, activeCurrency };
  const rateRequest = React.useRef(0);
  const applySnapshot = (value: RateSnapshot) => {
    snapshot.current = value;
    setRates(value.rates);
    setUpdatedAt(value.updatedAt);
    const { inputValues, activeCurrency } = latestInput.current;
    recalculate(inputValues[activeCurrency] || '0', activeCurrency, value.rates);
  };
  const fetchRates = async (isManual: boolean = false) => {
    const request = ++rateRequest.current;
    setLoading(true);
    try {
      if (!snapshot.current) {
        try {
          const cached = JSON.parse((await AsyncStorage.getItem(RATE_CACHE_KEY)) ?? 'null');
          if (request !== rateRequest.current) return;
          if (validSnapshot(cached)) applySnapshot(cached);
        } catch {
          // A missing or unreadable cache does not prevent an online refresh.
        }
      }
      if (request !== rateRequest.current) return;
      const response = await fetchWithDeadline('https://open.er-api.com/v6/latest/EUR');
      requireSuccessfulResponse(response);
      const data = await response.json();
      if (request !== rateRequest.current) return;
      const value = { rates: data?.rates, updatedAt: Number(data?.time_last_update_unix) * 1000 };
      if (response.ok && data?.result === 'success' && validSnapshot(value)) {
        applySnapshot(value);
        setUpdateError(null);
        void AsyncStorage.setItem(RATE_CACHE_KEY, JSON.stringify(value)).catch(() => undefined);
        
        if (isManual) {
          showToast(localized.refreshSuccess);
        }
      } else {
        setUpdateError('requestErrorData');
        if (isManual) {
          showToast(localized.invalidData, 'error');
        }
      }
    } catch (error) {
      if (request !== rateRequest.current) return;
      console.log('Error fetching exchange rates:', error);
      setUpdateError(networkErrorKey(error));
      if (isManual) {
        showToast(networkErrorText(networkErrorKey(error), language), 'error');
      }
    } finally {
      if (request === rateRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchRates();
    return () => {
      rateRequest.current++;
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, [language]);

  const recalculate = (valueStr: string, sourceCode: string, currentRates: Record<string, number>) => {
    const value = parseFloat(valueStr) || 0;
    const rateInEUR = currentRates[sourceCode] > 0 ? value / currentRates[sourceCode] : NaN;
    
    const newValues: Record<string, string> = {};
    
    CURRENCY_OPTIONS.forEach(currency => {
      if (currency.code === sourceCode) {
        newValues[currency.code] = valueStr;
      } else {
        if (!Number.isFinite(rateInEUR) || !(currentRates[currency.code] > 0)) { newValues[currency.code] = ''; return; }
        const converted = rateInEUR * currentRates[currency.code];
        if (!Number.isFinite(converted)) { newValues[currency.code] = ''; return; }
        // Format based on currency type (e.g. JPY, KRW usually don't show cents)
        if (currency.code === 'JPY' || currency.code === 'KRW') {
          newValues[currency.code] = converted.toFixed(0);
        } else {
          newValues[currency.code] = converted.toFixed(2);
        }
      }
    });
    
    latestInput.current = { inputValues: newValues, activeCurrency: sourceCode };
    setInputValues(newValues);
  };

  const handleKeyPress = (key: string) => {
    const current = expression.length ? expression : [inputValues[activeCurrency] || '0'];
    if (key === '=') {
      const result = evaluateRateExpression(current);
      if (result === null) {
        showToast(localized.calculationError, 'error');
        return;
      }
      setExpression([]);
      replaceNextInput.current = true;
      recalculate(result, activeCurrency, rates);
      return;
    }

    const next = editRateExpression(current, key, replaceNextInput.current);
    replaceNextInput.current = false;
    setExpression(next.length > 1 ? next : []);
    const result = next.length === 1 ? next[0] : evaluateRateExpression(next);
    if (result !== null) recalculate(result, activeCurrency, rates);
  };

  const renderKey = (key: string) => {
    const isEquals = key === '=';
    const isAction = isRateOperator(key) || key === 'C' || key === '⌫';
    return (
      <Pressable
        key={key}
        style={[styles.keyBtn, isEquals && styles.equalsKey, {
          backgroundColor: isEquals ? colors.primary : isDark ? '#1C1C1C' : '#F2F4F7',
        }]}
        onPress={() => handleKeyPress(key)}
      >
        <Text style={[styles.keyText, { color: isEquals ? '#FFF' : isAction ? colors.primary : colors.textPrimary }]}>{key}</Text>
      </Pressable>
    );
  };

  // Dynamic header currency info
  const getDynamicCardInfo = () => {
    const isCny = activeCurrency === 'CNY';
    const displayCode = isCny ? 'EUR' : activeCurrency;
    const displayName = isCny ? localized.eur : (getCurrencyOption(activeCurrency)?.currencyName || activeCurrency);
    
    const rateToCny = isCny 
      ? rates.CNY
      : rates.CNY / rates[activeCurrency];
      
    return {
      label: localized.benchmarkLabel.replace('{name}', displayName),
      value: Number.isFinite(rateToCny) ? `1 ${displayCode} = ${rateToCny.toFixed(4)} CNY` : localized.noData
    };
  };

  const cardInfo = getDynamicCardInfo();
  const updateText = updatedAt !== null
    ? updateError
      ? localized.cachedUpdateFailed.replace('{date}', romeDay(updatedAt).replace(/-/g, '/'))
      : `${localized.updatedAt} ${formatRome(updatedAt)}`
    : updateError ? networkErrorText(updateError, language) : localized.noData;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border, zIndex: 10 }]}>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <MaterialIcons name="arrow-back" size={24} color="#A31621" />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>{localized.title}</Text>
        <View style={styles.headerActions}>
          <Pressable style={styles.iconButton} onPress={() => router.push('/tools/rate-settings')} accessibilityLabel={localized.currencySettings}>
            <MaterialIcons name="settings" size={23} color={colors.primary} />
          </Pressable>
          <Pressable style={styles.iconButton} onPress={() => fetchRates(true)} disabled={loading} accessibilityLabel={localized.refreshSuccess}>
            {loading ? <ActivityIndicator size="small" color={colors.primary} /> : <MaterialIcons name="refresh" size={24} color={colors.primary} />}
          </Pressable>
        </View>
      </View>

      {/* Main Content Area */}
      <ScrollView 
        style={styles.scrollView} 
        contentContainerStyle={styles.scrollContent} 
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => fetchRates(true)}
            colors={[colors.primary]}
            tintColor={colors.primary}
            progressViewOffset={15}
          />
        }
      >
        {/* Info Card */}
        <View style={[styles.infoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.infoRow}>
            <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>{cardInfo.label}</Text>
            <Text style={[styles.infoValue, { color: colors.primary }]}>
              {cardInfo.value}
            </Text>
          </View>
          <View style={{ marginTop: 6 }}>
            <Text style={[styles.updatedText, { color: updateError ? colors.error : colors.textMuted }]}>{updateText}</Text>
          </View>
        </View>

        {/* Currency List */}
        <View style={styles.currencyList}>
          {displayedCurrencies.map((currency) => {
            const isActive = activeCurrency === currency.code;
            return (
              <Pressable
                key={currency.code}
                style={[
                  styles.currencyRow,
                  { 
                    backgroundColor: colors.surface, 
                    borderColor: isActive ? colors.primary : colors.border,
                    borderWidth: isActive ? 2 : 1
                  }
                ]}
                onPress={() => {
                  if (currency.code !== activeCurrency) {
                    replaceNextInput.current = true;
                    setExpression([]);
                  }
                  setActiveCurrency(currency.code);
                  setShowKeypad(true);
                }}
              >
                <View style={styles.currencyLeft}>
                  <Text style={styles.flag}>{currency.flag}</Text>
                  <View style={styles.codeContainer}>
                    <Text style={[styles.codeText, { color: colors.textPrimary }]}>{currency.code}</Text>
                    <Text style={[styles.nameText, { color: colors.textSecondary }]}>
                      {currency.currencyName}
                    </Text>
                  </View>
                </View>
                
                <View style={styles.currencyRight}>
                  <Text 
                    numberOfLines={1} 
                    ellipsizeMode="tail" 
                    style={[
                      styles.valueText, 
                      { 
                        color: currency.code === 'CNY' || isActive ? colors.primary : colors.textPrimary,
                        fontWeight: isActive ? 'bold' : 'normal' 
                      }
                    ]}
                  >
                    {inputValues[currency.code] || '0'}
                  </Text>
                  {isActive && <View style={[styles.cursor, { backgroundColor: colors.primary }]} />}
                </View>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.updatedText, styles.dataSource, { color: colors.textMuted }]}>{localized.dataSource}</Text>
      </ScrollView>

      {/* Keyboard Toolbar for Collapse */}
      {showKeypad && (
        <View style={{ backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1 }}>
          <View style={styles.keypadToolbar}>
            <Text style={[styles.toolbarTitle, { color: colors.textSecondary, fontSize: 12, flex: 1 }]} numberOfLines={1}>
              {localized.inputSource}: {getCurrencyOption(activeCurrency)?.currencyName || activeCurrency}
            </Text>
            <Pressable onPress={() => setShowKeypad(false)} hitSlop={8}>
              <Text style={{ color: colors.primary, fontSize: 12 }}>{localized.collapseKeyboard}</Text>
            </Pressable>
          </View>
          {expression.length > 1 && (
            <Text style={[styles.expression, { color: evaluateRateExpression(expression) === null ? colors.error : colors.textSecondary }]} numberOfLines={2}>
              {evaluateRateExpression(expression) === null ? localized.calculationError + ' · ' : ''}{expression.join(' ')}
            </Text>
          )}
        </View>
      )}

      {/* Calculator Keypad */}
      {showKeypad && (
        <View style={[styles.keypadContainer, { backgroundColor: colors.surface }]}>
          {[
            ['7', '4', '1', '00'],
            ['8', '5', '2', '0'],
            ['9', '6', '3', '.'],
            ['÷', '×', '−', '+'],
            ['⌫', 'C', '='],
          ].map(column => (
            <View key={column[0]} style={styles.keypadColumn}>
              {column.map(renderKey)}
            </View>
          ))}
        </View>
      )}
       {/* Toast Notification */}
       {toastMessage && (
         <Animated.View 
           style={[
             toastMessage === localized.refreshSuccess ? styles.checkmarkBubble : styles.toastContainer, 
             { 
               opacity: fadeAnim,
               transform: toastMessage === localized.refreshSuccess ? [] : [{ translateY: slideAnim }],
               backgroundColor: toastMessage === localized.refreshSuccess ? '#FFFFFF' : colors.surface,
               borderColor: toastMessage === localized.refreshSuccess ? 'transparent' : (toastType === 'success' ? colors.primary : colors.error),
               borderWidth: toastMessage === localized.refreshSuccess ? 0 : 1,
             }
           ]}
         >
           {toastMessage === localized.refreshSuccess ? (
             <MaterialIcons name="check" size={24} color={colors.primary} />
           ) : (
             <Text style={[styles.toastText, { color: toastType === 'success' ? colors.primary : colors.error }]}>{toastMessage}</Text>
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
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  backBtn: {
    paddingVertical: 6,
    paddingRight: 12,
    zIndex: 1,
  },
  backText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: 'bold',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 1,
  },
  iconButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  infoCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 4,
    elevation: 1,
  },
  infoRow: {
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  infoLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  updatedText: {
    fontSize: 11,
  },
  dataSource: {
    marginTop: 16,
    textAlign: 'center',
  },
  currencyList: {
    gap: 12,
  },
  currencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    height: 68,
  },
  currencyLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flag: {
    fontSize: 32,
    marginRight: 12,
  },
  codeContainer: {
    justifyContent: 'center',
  },
  codeText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  nameText: {
    fontSize: 11,
    marginTop: 2,
  },
  currencyRight: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    justifyContent: 'flex-end',
    paddingLeft: 24,
  },
  valueText: {
    fontSize: 20,
    textAlign: 'right',
  },
  cursor: {
    width: 2,
    height: 20,
    marginLeft: 4,
  },
  keypadToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  toolbarTitle: {
    fontWeight: '500',
  },
  keypadContainer: {
    flexDirection: 'row',
    gap: 8,
    padding: 8,
    paddingBottom: 24,
  },
  keypadColumn: {
    flex: 1,
    marginBottom: 8,
    gap: 8,
  },
  expression: {
    paddingHorizontal: 16,
    paddingBottom: 6,
    fontSize: 13,
    textAlign: 'right',
  },
  keyBtn: {
    height: 52,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
  },
  equalsKey: {
    height: 112,
  },
  keyText: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  toastContainer: {
    position: 'absolute',
    top: 100,
    alignSelf: 'center',
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 20,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
    zIndex: 99999,
  },
  checkmarkBubble: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 104 : 142,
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
  toastText: {
    fontSize: 13,
    fontWeight: 'bold',
    textAlign: 'center',
  },
});
