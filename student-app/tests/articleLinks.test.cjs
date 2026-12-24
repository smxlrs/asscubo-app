const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const context = {
    exports: {}, URL, URLSearchParams,
    require(name) {
      assert.ok(name in dependencies, name);
      return dependencies[name];
    },
  };
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  return context.exports;
}

const links = load('lib/articleLinks.ts');
const { redirectSystemPath } = load('app/+native-intent.ts', { '../lib/articleLinks': links });

test('public article URLs open the matching article on cold and warm starts', () => {
  for (const initial of [true, false]) {
    const path = 'https://asscubo.it/open/article/5734/?utm_source=share#content';
    assert.equal(redirectSystemPath({ path, initial }), '/article/wp-5734');
  }
});

test('non-article, authentication and external URLs retain their original routes', () => {
  for (const path of [
    'union-app://login-callback?code=example', '/article/local-notification',
    'https://asscubo.it/privacy.html', 'https://asscubo.it/archives/5734', 'https://asscubo.it/archives/5734/extra',
    'https://asscubo.it.example/archives/5734', 'https://asscubo.it@other.example/archives/5734',
    'https://other.example@asscubo.it/archives/5734', 'http://asscubo.it/archives/5734', '%%%',
  ]) {
    assert.equal(redirectSystemPath({ path, initial: true }), path);
  }
});

test('tool links preserve stable identifiers and train run identity', () => {
  const cases = [
    [links.shareLink('classroom', 'abc-123'), '/tools/classroom?sharedRoom=abc-123'],
    [links.shareLink('studyroom', 'bub-biblioteca-universitaria-di-bologna'), '/tools/studyroom?sharedRoom=bub-biblioteca-universitaria-di-bologna'],
    [links.shareLink('bus', '702'), '/tools/bus?sharedStop=702'],
    [links.shareLink('train', '9520', 'S05043', '1792323000000'), '/tools/train/train-status?trainNumber=9520&departureStationID=S05043&timestamp=1792323000000&shared=1'],
  ];
  for (const [path, route] of cases) assert.equal(links.sharedDestination(path), route);
  assert.equal(links.sharedDestination('https://asscubo.it/open/bus/abc'), undefined);
  assert.equal(links.sharedDestination('https://asscubo.it/open/train/9520/S05043/0'), undefined);
});

test('tool preview text is encoded and does not alter the destination', () => {
  const base = links.shareLink('bus', '702');
  const url = links.withToolSharePreview(base, 'Bologna & Centro #2', 'it');
  assert.equal(new URL(url).searchParams.get('label'), 'Bologna & Centro #2');
  assert.equal(new URL(url).searchParams.get('lang'), 'it');
  assert.equal(links.sharedDestination(url), links.sharedDestination(base));
});

test('station boards and shared arrivals keep their detail parameters', () => {
  const station = links.withToolSharePreview(links.shareLink('train', 'station', 'S05043', 'arrivals'), 'Bologna Centrale', 'it');
  const stationRoute = new URL(links.sharedDestination(station), 'https://example.test');
  assert.equal(stationRoute.pathname, '/tools/train/station-board');
  assert.equal(stationRoute.searchParams.get('stationName'), 'Bologna Centrale');
  assert.equal(stationRoute.searchParams.get('mode'), 'arrivals');
  const bus = links.shareLink('bus', '702', '27') + '?vehicle=123&time=12%3A30&date=2026-12-22';
  const busRoute = new URL(links.sharedDestination(bus), 'https://example.test');
  assert.equal(busRoute.searchParams.get('sharedLine'), '27');
  assert.equal(busRoute.searchParams.get('vehicle'), '123');
  assert.equal(busRoute.searchParams.get('time'), '12:30');
  const alertId = '93e59b08-9917-461a-ccfb-9ce1c2a8487f';
  assert.equal(links.sharedDestination(links.shareLink('bus', 'alert', alertId)), '/tools/bus/alerts?sharedAlert=' + alertId);
});

test('opening the same departures link twice produces separate visits without inventing a station name', () => {
  const path = links.shareLink('train', 'station', 'S05043', 'departures');
  const first = new URL(redirectSystemPath({ path, initial: true }), 'https://example.test');
  const second = new URL(redirectSystemPath({ path, initial: false }), 'https://example.test');
  for (const route of [first, second]) {
    assert.equal(route.pathname, '/tools/train/station-board');
    assert.equal(route.searchParams.get('stationID'), 'S05043');
    assert.equal(route.searchParams.get('mode'), 'departures');
    assert.equal(route.searchParams.has('stationName'), false);
    assert.ok(route.searchParams.get('linkVisit'));
  }
  assert.notEqual(first.searchParams.get('linkVisit'), second.searchParams.get('linkVisit'));
});

test('bus notices and strike links open the exact card on cold and warm starts', () => {
  const alertId = '93e59b08-9917-461a-ccfb-9ce1c2a8487f';
  const strikeId = '024f8d59b70726a3';
  for (const [path, routePath, param, id] of [
    [links.shareLink('bus', 'alert', alertId), '/tools/bus/alerts', 'sharedAlert', alertId],
    [links.shareLink('train', 'strike', strikeId), '/tools/train/strikes', 'sharedStrike', strikeId],
  ]) {
    const first = new URL(redirectSystemPath({ path, initial: true }), 'https://example.test');
    const second = new URL(redirectSystemPath({ path, initial: false }), 'https://example.test');
    for (const route of [first, second]) {
      assert.equal(route.pathname, routePath);
      assert.equal(route.searchParams.get(param), id);
    }
    assert.notEqual(first.searchParams.get('linkVisit'), second.searchParams.get('linkVisit'));
  }
  assert.equal(links.sharedDestination(links.shareLink('train', 'strike', 'invalid')), undefined);
});

test('reopening the same bus stop or arrival creates a new visit while preserving query details', () => {
  for (const arrival of [false, true]) {
    const path = arrival
      ? links.shareLink('bus', '702', '27') + '?vehicle=123&time=12%3A30&date=2026-12-22'
      : links.shareLink('bus', '702');
    const first = new URL(redirectSystemPath({ path, initial: true }), 'https://example.test');
    const second = new URL(redirectSystemPath({ path, initial: false }), 'https://example.test');
    for (const route of [first, second]) {
      assert.equal(route.pathname, '/tools/bus');
      assert.equal(route.searchParams.get('sharedStop'), '702');
      assert.equal(route.searchParams.get('sharedLine'), arrival ? '27' : null);
      assert.equal(route.searchParams.get('vehicle'), arrival ? '123' : null);
      assert.equal(route.searchParams.get('time'), arrival ? '12:30' : null);
      assert.equal(route.searchParams.get('date'), arrival ? '2026-12-22' : null);
      assert.ok(route.searchParams.get('linkVisit'));
    }
    assert.notEqual(first.searchParams.get('linkVisit'), second.searchParams.get('linkVisit'));
  }
});
