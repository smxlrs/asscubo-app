import type { Language } from '../context/ThemeContext';

export function legalPageUrl(url: string, language: Language, timestamp: number): string {
  const websiteLanguage = language === 'zh-Hant' ? 'zh-TW' : language;
  return `${url}?lang=${websiteLanguage}&t=${timestamp}`;
}
