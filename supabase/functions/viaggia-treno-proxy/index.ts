const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const UPSTREAM_BASE = 'http://www.viaggiatreno.it/infomobilita/resteasy/viaggiatreno';
// The public website's endpoint redirects HTTPS to HTTP. Keep that hop on the
// server, and use the same request headers as the public web client: the CDN
// rejects some default native/server user agents with Access Denied.
const upstreamHeaders = {
  Accept: 'application/json, text/plain, */*',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://www.viaggiatreno.it/',
};

// Keep this proxy read-only and limited to the public ViaggiaTreno endpoints used by the app.
const ALLOWED_PATH = /^(?:autocompletaStazione|cercaNumeroTrenoTrenoAutocomplete|andamentoTreno|partenze|arrivi|news)\/[A-Za-z0-9._~+: '\-]+(?:\/[A-Za-z0-9._~+: '\-]+){0,3}$/;

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function formatRomeDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    weekday: 'short',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${value('weekday')} ${value('month')} ${value('day')} ${value('year')} ${value('hour') === '24' ? '00' : value('hour')}:${value('minute')}:${value('second')}`;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'GET') return json({ error: 'Only GET is supported' }, 405);

  const pathname = new URL(request.url).pathname;
  const endpointNames = [
    'autocompletaStazione',
    'cercaNumeroTrenoTrenoAutocomplete',
    'andamentoTreno',
    'partenze',
    'arrivi',
    'news',
  ];
  const endpointIndex = endpointNames
    .map((name) => pathname.indexOf(`/${name}/`))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  const incoming = endpointIndex === undefined ? '' : pathname.slice(endpointIndex + 1);
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(incoming);
  } catch {
    return json({ error: 'Malformed endpoint encoding' }, 400);
  }
  const decodedSegments = decodedPath.split('/');
  if (!ALLOWED_PATH.test(decodedPath) || decodedSegments.length !== incoming.split('/').length
    || decodedSegments.some((segment) => segment === '.' || segment === '..')) {
    return json({ error: 'Endpoint not allowed' }, 404);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    let upstream = await fetch(`${UPSTREAM_BASE}/${incoming}`, {
      headers: upstreamHeaders,
      redirect: 'manual',
      signal: controller.signal,
    });
    let body = await upstream.arrayBuffer();

    // ViaggiaTreno returns [] for a midnight/stale board timestamp. Retry
    // station boards once with the server's current Rome time so clients with
    // an incorrect device clock still receive the live board.
    const isBoard = decodedSegments[0] === 'partenze' || decodedSegments[0] === 'arrivi';
    if (isBoard && upstream.ok) {
      const text = new TextDecoder().decode(body).trim();
      if (text === '[]') {
        const segments = incoming.split('/');
        segments[segments.length - 1] = encodeURIComponent(formatRomeDateTime(new Date()));
        upstream = await fetch(`${UPSTREAM_BASE}/${segments.join('/')}`, {
          headers: upstreamHeaders,
          redirect: 'manual',
          signal: controller.signal,
        });
        body = await upstream.arrayBuffer();
      }
    }
    const headers = new Headers(corsHeaders);
    headers.set('Content-Type', upstream.headers.get('content-type') || 'text/plain; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    return new Response(body, { status: upstream.status, headers });
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError' ? 'Upstream timeout' : 'Upstream request failed';
    return json({ error: message }, 502);
  } finally {
    clearTimeout(timeout);
  }
});
