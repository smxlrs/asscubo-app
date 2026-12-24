const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

test('manual notification puts its title in the top bar and starts the body with its publication date', () => {
  const article = { title: '手动发布的通知标题', content: '<p>实际正文</p><img src="https://example.invalid/image.jpg">', link: null, created_at: '2026-10-20T00:00:00Z' };
  let stateIndex = 0;
  const opened = [], navigation = [], shared = [], stateUpdates = [], animations = [];
  let canGoBack = false;
  let routeId = 'notice-id';
  let currentArticle = article;
  const react = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: () => {
      const index = stateIndex++;
      return [[false, currentArticle, true, 0][index], value => stateUpdates.push([index, value])];
    }, useRef: initial => ({ current: initial }), useEffect() {}, useCallback: callback => callback };
  const modules = {
    react,
    'react-native': { Platform: { OS: 'android' }, View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: x => x }, Linking: { openURL: async url => { opened.push(url); } }, Share: { share: async content => { shared.push(content); } } },
    '@expo/vector-icons': { MaterialCommunityIcons: 'Icon' },
    'expo-web-browser': {},
    '../../lib/articleLinks': { getWebsitePostId: () => undefined },
    '../../lib/notificationContent': { notificationShareText: () => '实际正文' },
    'expo-router': { useLocalSearchParams: () => ({ id: routeId }), router: { canGoBack: () => canGoBack, back: () => navigation.push('back'), replace: route => navigation.push(route) } },
    '../../context/ThemeContext': { useTheme: () => ({ colors: {}, isDark: false, t: key => key, language: 'zh' }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 24 }) },
    'react-native-webview': { WebView: 'WebView' },
    '../../lib/supabase': {}, '../../lib/websiteArticleReader': {},
    '../../lib/imageLoading': { imageLoadingMessages: { zh: { loading: '加载中', failed: '失败' } }, articleImageLoadingStyles: () => '', articleImageLoadingScript: 'imageLoading();' },
  };
  modules['react-native'].Animated = {
    View: 'AnimatedView',
    Value: class { interpolate() {} },
    timing: (_value, config) => ({ start: complete => animations.push({ config, complete }) }),
  };
  const context = { exports: {}, require: name => { assert.ok(name in modules, name); return modules[name]; }, Date, console };
  const file = path.join(__dirname, '../app/article/[id].tsx');
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText, context);
  const tree = context.exports.default();
  const nodes = [];
  function visit(node) { if (!node || typeof node !== 'object') return; nodes.push(node); node.children?.flat().forEach(visit); }
  visit(tree);
  assert.ok(nodes.some(node => node.type === 'Text' && node.children.includes(article.title)));
  assert.ok(!nodes.some(node => node.type === 'Text' && node.children.includes('详情')));
  const html = nodes.find(node => node.type === 'WebView').props.source.html;
  assert.ok(!html.includes(article.title));
  assert.ok(!html.includes('<h1>'));
  assert.ok(html.indexOf('发布日期：') < html.indexOf('实际正文'));
  assert.match(html, /image\.jpg/);
  const back = nodes.find(node => node.type === 'Pressable');
  back.props.onPress();
  canGoBack = true;
  back.props.onPress();
  assert.deepEqual(navigation, ['/(tabs)', 'back']);
  const webview = nodes.find(node => node.type === 'WebView');
  assert.equal(webview.props.onShouldStartLoadWithRequest({ url: 'about:blank' }), true);
  assert.equal(webview.props.onShouldStartLoadWithRequest({ url: 'https://example.invalid' }), false);
  assert.equal(webview.props.onShouldStartLoadWithRequest({ url: 'mailto:info@example.invalid' }), false);
  assert.equal(webview.props.onShouldStartLoadWithRequest({ url: 'javascript:alert(1)' }), false);
  webview.props.onOpenWindow({ nativeEvent: { targetUrl: 'tel:+39000000' } });
  assert.deepEqual(opened, ['https://example.invalid', 'mailto:info@example.invalid', 'tel:+39000000']);
  const menuItem = label => nodes.find(node => node.type === 'Pressable' && node.children.some(child => child?.children?.includes(label)));
  const panel = nodes.find(node => node.type === 'AnimatedView');
  assert.deepEqual(Array.from(panel.children, item => item.children[1].children[0]), ['分享', '刷新', '在浏览器中打开']);
  const backdrop = nodes.find(node => node.type === 'Pressable' && node.props.accessible === false);
  backdrop.props.onPress();
  assert.equal(animations.at(-1).config.toValue, 0);
  assert.equal(stateUpdates.length, 0);
  animations.at(-1).complete({ finished: true });
  assert.deepEqual(stateUpdates.at(-1), [2, false]);
  assert.equal(menuItem('在浏览器中打开').props.disabled, true);
  menuItem('分享').props.onPress();
  assert.equal(shared[0].message, article.title + '\n\n实际正文');
  menuItem('刷新').props.onPress();
  assert.equal(stateUpdates.find(([index]) => index === 3)[1](0), 1);

  currentArticle = null;
  routeId = 'wp-12345';
  stateIndex = 0;
  nodes.length = 0;
  opened.length = 0;
  visit(context.exports.default());
  assert.ok(nodes.some(node => node.type === 'Text' && node.children.includes('这篇文章无法在 App 内查看')));
  assert.ok(!nodes.some(node => node.type === 'WebView'));
  assert.equal(opened.length, 0);
  menuItem('在浏览器中打开').props.onPress();
  assert.deepEqual(opened, ['https://asscubo.it/archives/12345']);

  routeId = 'notice-id';
  stateIndex = 0;
  nodes.length = 0;
  visit(context.exports.default());
  assert.equal(menuItem('在浏览器中打开'), undefined);
});
