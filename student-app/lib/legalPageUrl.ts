import type { Language } from '../context/ThemeContext';

const legalRoutes = {
  '/privacy.html': '/about/privacy',
  '/terms.html': '/about/terms',
  '/delete-account': '/about/delete-account',
  '/delete-account.html': '/about/delete-account',
} as const;

export function legalPageRoute(url: string) {
  try {
    const target = new URL(url);
    if (target.origin !== 'https://asscubo.it') return undefined;
    const path = target.pathname.replace(/\/$/, '');
    return legalRoutes[path as keyof typeof legalRoutes];
  } catch {
    return undefined;
  }
}

export function isLegalPageRoute(pathname: string) {
  return Object.values(legalRoutes).some(route => route === pathname);
}

export function legalPageUrl(url: string, language: Language, timestamp: number): string {
  const websiteLanguage = language === 'zh-Hant' ? 'zh-TW' : language;
  return `${url}?lang=${websiteLanguage}&t=${timestamp}`;
}
