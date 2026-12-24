export function getWebsitePostId(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://asscubo.it' || url.username || url.password) return;
    return /^\/archives\/([1-9]\d{0,14})\/?$/.exec(url.pathname)?.[1];
  } catch {
    return undefined;
  }
}

const BASE = 'https://asscubo.it/open';
const identifier = /^[A-Za-z0-9_-]{1,128}$/;

export function shareLink(kind: 'article' | 'classroom' | 'studyroom' | 'bus' | 'train', ...parts: string[]) {
  return `${BASE}/${kind}/${parts.map(encodeURIComponent).join('/')}`;
}

export function withToolSharePreview(url: string, label: string, language: string) {
  const parsed = new URL(url);
  parsed.searchParams.set('label', Array.from(label.trim()).slice(0, 120).join(''));
  parsed.searchParams.set('lang', language);
  return parsed.toString();
}

export function sharedDestination(value: string, linkVisit?: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://asscubo.it' || url.username || url.password) return;
    const match = /^\/open\/(article|classroom|studyroom|bus|train)\/(.+?)\/?$/.exec(url.pathname);
    if (!match) return;
    const [, kind, tail] = match;
    const parts = tail.split('/').map(decodeURIComponent);
    if (!parts.every(part => identifier.test(part))) return;
    const [id, station, timestamp] = parts;
    if (kind === 'article' && parts.length === 1 && /^[1-9]\d{0,14}$/.test(id)) return `/article/wp-${id}`;
    if (kind === 'classroom' && parts.length === 1) return `/tools/classroom?sharedRoom=${id}`;
    if (kind === 'studyroom' && parts.length === 1) return `/tools/studyroom?sharedRoom=${id}`;
    if (kind === 'bus' && parts.length === 1 && /^\d{1,10}$/.test(id)) {
      const params = new URLSearchParams({ sharedStop: id });
      if (linkVisit) params.set('linkVisit', linkVisit);
      return `/tools/bus?${params}`;
    }
    if (kind === 'bus' && parts.length === 2 && id === 'alert' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(station)) {
      const params = new URLSearchParams({ sharedAlert: station.toLowerCase() });
      if (linkVisit) params.set('linkVisit', linkVisit);
      return `/tools/bus/alerts?${params}`;
    }
    if (kind === 'bus' && parts.length === 2 && /^\d{1,10}$/.test(id) && /^[A-Za-z0-9-]{1,12}$/.test(station)) {
      const params = new URLSearchParams({ sharedStop: id, sharedLine: station });
      for (const key of ['vehicle', 'time', 'date']) {
        const value = url.searchParams.get(key);
        if (value) params.set(key, value);
      }
      if (linkVisit) params.set('linkVisit', linkVisit);
      return `/tools/bus?${params}`;
    }
    if (kind === 'train' && parts.length === 2 && id === 'strike' && /^[0-9a-f]{16}$/.test(station)) {
      const params = new URLSearchParams({ sharedStrike: station });
      if (linkVisit) params.set('linkVisit', linkVisit);
      return `/tools/train/strikes?${params}`;
    }
    if (kind === 'train' && parts.length === 3 && id === 'station' && /^(departures|arrivals)$/.test(timestamp)) {
      const params = new URLSearchParams({ stationID: station, mode: timestamp });
      const label = url.searchParams.get('label')?.trim();
      if (label) params.set('stationName', label);
      if (linkVisit) params.set('linkVisit', linkVisit);
      return `/tools/train/station-board?${params}`;
    }
    if (kind === 'train' && parts.length === 3 && /^\d{1,8}$/.test(id) && /^\d{13}$/.test(timestamp)) {
      return `/tools/train/train-status?trainNumber=${id}&departureStationID=${station}&timestamp=${timestamp}&shared=1`;
    }
  } catch {
    return undefined;
  }
}
