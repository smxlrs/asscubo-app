const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(relativePath, modules = {}) {
  const exports = {};
  const source = readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  });
  vm.runInNewContext(outputText, { exports, require: name => modules[name], URL, AbortController, setTimeout, clearTimeout });
  return exports;
}

const routes = load('lib/legalPageUrl.ts');

test('links between all three documents resolve to their matching native pages', () => {
  assert.equal(routes.legalPageRoute('https://asscubo.it/privacy.html?lang=it'), '/about/privacy');
  assert.equal(routes.legalPageRoute('https://asscubo.it/terms.html?lang=zh-TW'), '/about/terms');
  assert.equal(routes.legalPageRoute('https://asscubo.it/delete-account.html'), '/about/delete-account');
  assert.equal(routes.legalPageRoute('https://example.org/privacy.html'), undefined);
  assert.equal(routes.isLegalPageRoute('/about/delete-account'), true);
});

test('guests and banned accounts stay outside the observer and logins are scoped by account', () => {
  let auth = {};
  const { LegalUpdateObserver } = load('components/LegalUpdateObserver.tsx', {
    'react/jsx-runtime': { jsx: (_type, props, key) => ({ props, key }) },
    '../context/AuthContext': { useAuth: () => auth },
  });
  assert.equal(LegalUpdateObserver(), null);
  auth = { user: { id: 'a' }, profile: { id: 'a', is_banned: true } };
  assert.equal(LegalUpdateObserver(), null);
  auth = { user: { id: 'a' }, loading: false };
  assert.equal(LegalUpdateObserver().key, 'a');
  auth = { user: { id: 'b' }, loading: false };
  assert.equal(LegalUpdateObserver().key, 'b');
});

test('an aborted check can resume and a pending reminder stays hidden on all document screens', async () => {
  const refs = [], states = [], requests = [];
  let index, dependencies, cleanup, navigationKey = 'root', pathname = '/';
  const { AccountLegalUpdates } = load('components/LegalUpdateObserver.tsx', {
    react: {
      useRef(initial) { return refs[index++] ??= { current: initial }; },
      useState(initial) {
        const key = index++;
        if (!(key in states)) states[key] = initial;
        return [states[key], value => { states[key] = value; }];
      },
      useEffect(effect, next) {
        if (!dependencies || next.some((value, i) => value !== dependencies[i])) {
          cleanup?.();
          dependencies = next;
          cleanup = effect();
        }
      },
    },
    'react/jsx-runtime': { jsx: (_type, props) => props },
    'expo-router': { useRootNavigationState: () => ({ key: navigationKey }), usePathname: () => pathname },
    '../context/AuthContext': { useAuth: () => ({}) },
    '../context/ThemeContext': { useTheme: () => ({ isReady: true }) },
    '../lib/legalPageUrl': routes,
    './LegalUpdateDialog': {},
    '../lib/supabase': { supabase: { rpc(name, payload) {
      if (name === 'confirm_legal_updates') {
        assert.equal(payload.p_notice_ids[0], 'current');
        return Promise.resolve({ error: null });
      }
      return { abortSignal: signal => new Promise(resolve => requests.push({ signal, resolve })) };
    } } },
  });
  const render = () => { index = 0; return AccountLegalUpdates({ loading: false }); };
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(render(), null);
  await flush();
  navigationKey = undefined;
  assert.equal(render(), null);
  assert.equal(requests[0].signal.aborted, true);
  navigationKey = 'root';
  render();
  await flush();
  assert.equal(requests.length, 2);
  requests[0].resolve({ data: [{ id: 'stale', document: 'terms', is_test: false }] });
  await flush();
  assert.equal(render(), null);
  requests[1].resolve({ data: [{ id: 'current', document: 'privacy', is_test: false }] });
  await flush();
  for (const route of ['/about/privacy', '/about/terms', '/about/delete-account']) {
    pathname = route;
    assert.equal(render().visible, false);
  }
  pathname = '/';
  assert.equal(render().visible, true);
  render().onAgree();
  await flush();
  assert.equal(render(), null);
  assert.equal(requests.length, 2);
  cleanup?.();
});
