import { isWebsiteArticleUrl, websiteArticleReaderScript } from '../../lib/websiteArticleReader';
import { articleImageLoadingScript, articleImageLoadingStyles, imageLoadingMessages } from '../../lib/imageLoading';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, View, Text, StyleSheet, Pressable, ActivityIndicator, Linking, Share, BackHandler } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { notificationShareText } from '../../lib/notificationContent';
import { getWebsitePostId, shareLink } from '../../lib/articleLinks';
import { useLocalSearchParams, router } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { supabase } from '../../lib/supabase';

type ArticleData = {
  title: string;
  category: string;
  content: string | null;
  link: string | null;
  created_at: string;
};

const LOCALIZED = {
  zh: {
    articleDetails: '文章详情',
    articleNotFound: '文章不存在或已被删除',
    websiteArticleUnavailable: '这篇文章无法在 App 内查看',
    publishDate: '发布日期：',
    details: '详情',
    more: '更多选项',
    browser: '在浏览器中打开',
    share: '分享',
    refresh: '刷新',
  },
  'zh-Hant': {
    articleDetails: '文章詳情',
    articleNotFound: '文章不存在或已被刪除',
    websiteArticleUnavailable: '這篇文章無法在 App 內查看',
    publishDate: '發布日期：',
    details: '詳情',
    more: '更多選項',
    browser: '在瀏覽器中開啟',
    share: '分享',
    refresh: '重新整理',
  },
  en: {
    articleDetails: 'Article Details',
    articleNotFound: 'Article does not exist or has been deleted',
    websiteArticleUnavailable: 'This article is unavailable in the app',
    publishDate: 'Published: ',
    details: 'Details',
    more: 'More options',
    browser: 'Open in browser',
    share: 'Share',
    refresh: 'Refresh',
  },
  it: {
    articleDetails: 'Dettagli Articolo',
    articleNotFound: 'L\'articolo non esiste o è stato eliminato',
    websiteArticleUnavailable: 'Questo articolo non è disponibile nell’app',
    publishDate: 'Data di pubblicazione: ',
    details: 'Dettagli',
    more: 'Altre opzioni',
    browser: 'Apri nel browser',
    share: 'Condividi',
    refresh: 'Aggiorna',
  }
};

const getLocalDateString = (dateStr: string, lang: string) => {
  const locale = lang === 'it' ? 'it-IT' : lang === 'en' ? 'en-US' : lang === 'zh-Hant' ? 'zh-TW' : 'zh-CN';
  return new Date(dateStr).toLocaleDateString(locale, { timeZone: 'Europe/Rome' });
};

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/(tabs)');
}

function openExternalLink(url: string) {
  if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) {
    void Linking.openURL(url).catch(() => console.warn('Could not open article link'));
  }
}

export default function ArticleDetailScreen() {
  const { colors, isDark, t, language } = useTheme();
  const { id, url, title: queryTitle } = useLocalSearchParams<{ id: string; url?: string; title?: string }>();
  const wordpressPostId = /^wp-([1-9]\d{0,14})$/.exec(id)?.[1];
  const localized = LOCALIZED[language as keyof typeof LOCALIZED] || LOCALIZED.zh;
  const insets = useSafeAreaInsets();
  
  const [loading, setLoading] = useState(true);
  const [article, setArticle] = useState<ArticleData | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const webView = useRef<WebView<unknown>>(null);
  const menuProgress = useRef(new Animated.Value(0)).current;

  const closeMenu = useCallback(() => {
    if (!menuOpen) return;
    Animated.timing(menuProgress, { toValue: 0, duration: 130, useNativeDriver: true })
      .start(({ finished }) => { if (finished) setMenuOpen(false); });
  }, [menuOpen, menuProgress]);

  const openMenu = () => {
    menuProgress.setValue(0);
    setMenuOpen(true);
    Animated.timing(menuProgress, { toValue: 1, duration: 170, useNativeDriver: true }).start();
  };

  useEffect(() => () => menuProgress.stopAnimation(), [menuProgress]);

  useEffect(() => {
    if (!menuOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeMenu();
      return true;
    });
    return () => subscription.remove();
  }, [menuOpen, closeMenu]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setArticle(null);
    async function loadArticle() {
      if (id === 'web') {
        // Direct WebURL Mode (e.g. clicked notification link)
        if (url) {
          setArticle({
            title: queryTitle || localized.articleDetails,
            category: 'general',
            content: null,
            link: url,
            created_at: new Date().toISOString(),
          });
        }
        setLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('articles')
          .select('*')
          .eq(wordpressPostId ? 'wordpress_post_id' : 'id', wordpressPostId ?? id)
          .eq('is_published', true)
          .maybeSingle();

        if (!active) return;
        if (data) {
          setArticle(data as ArticleData);
        } else if (!wordpressPostId) {
          // 如果 articles 表找不到，退一步去 notifications 表查找
          const { data: notifData, error: notifError } = await supabase
            .from('notifications')
            .select('*')
            .eq('id', id)
            .maybeSingle();

          if (!active) return;
          if (notifError) throw notifError;
          if (notifData) {
            setArticle({
              title: notifData.title,
              category: notifData.category || 'general',
              content: notifData.content || null,
              link: notifData.link || null,
              created_at: notifData.created_at,
            });
          } else {
            console.warn('Article/Notification not found in both tables');
          }
        }
      } catch (e) {
        console.warn('Failed to load article/notification detail:', e);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadArticle();
    return () => { active = false; };
  }, [id, url, queryTitle, language, revision, wordpressPostId]);

  const hasWebLink = !!article?.link && /^https?:\/\//i.test(article.link);
  const refresh = () => {
    closeMenu();
    if (article?.link && webView.current) webView.current.reload();
    else setRevision(value => value + 1);
  };
  const share = () => {
    closeMenu();
    if (!article) return;
    const postId = article.link && getWebsitePostId(article.link);
    const message = [article.title, postId ? shareLink('article', postId) : hasWebLink ? article.link : notificationShareText(article.content)].filter(Boolean).join('\n\n');
    void Share.share({ title: article.title, message }).catch(() => console.warn('Could not share article'));
  };

  const menuButton = (
    <Pressable style={styles.moreButton} accessibilityRole="button" accessibilityLabel={localized.more} accessibilityState={{ expanded: menuOpen }} onPress={menuOpen ? closeMenu : openMenu}>
      <MaterialCommunityIcons name="dots-horizontal" size={25} color={colors.primaryLight} />
    </Pressable>
  );
  const menu = menuOpen && (
    <View style={styles.menuOverlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={closeMenu} accessible={false} />
      <Animated.View style={[styles.menu, {
        top: insets.top + 56,
        backgroundColor: colors.surface,
        borderColor: colors.border,
        opacity: menuProgress,
        transform: [{ translateY: menuProgress.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }],
      }]}>
        <Pressable style={styles.menuItem} accessibilityRole="button" onPress={share}>
          <MaterialCommunityIcons name="share-variant-outline" size={20} color={colors.primaryLight} />
          <Text style={{ color: colors.textPrimary }}>{localized.share}</Text>
        </Pressable>
        <Pressable style={styles.menuItem} accessibilityRole="button" onPress={refresh}>
          <MaterialCommunityIcons name="refresh" size={20} color={colors.primaryLight} />
          <Text style={{ color: colors.textPrimary }}>{localized.refresh}</Text>
        </Pressable>
        <Pressable style={styles.menuItem} accessibilityRole="button" disabled={!hasWebLink} onPress={() => {
          closeMenu();
          if (article?.link) openExternalLink(article.link);
        }}>
          <MaterialCommunityIcons name="open-in-new" size={20} color={hasWebLink ? colors.primaryLight : colors.textMuted} />
          <Text style={{ color: hasWebLink ? colors.textPrimary : colors.textMuted }}>{localized.browser}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, styles.center, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (!article) {
    return (
      <SafeAreaView style={[styles.container, styles.center, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        <Text style={{ color: colors.textSecondary }}>
          {wordpressPostId ? localized.websiteArticleUnavailable : localized.articleNotFound}
        </Text>
        {wordpressPostId && (
          <Pressable
            style={[styles.backTextButton, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
            onPress={() => openExternalLink(`https://asscubo.it/archives/${wordpressPostId}`)}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>{localized.browser}</Text>
          </Pressable>
        )}
        <Pressable style={[styles.backTextButton, { backgroundColor: colors.primary }]} onPress={refresh}>
          <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>{localized.refresh}</Text>
        </Pressable>
        <Pressable style={[styles.backTextButton, { backgroundColor: colors.primary }]} onPress={goBack}>
          <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>{t('back')}</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  // 1. If it's a WeChat or Web Link, load it in WebView
  if (article.link) {
    // Custom JS injection to hide unwanted WeChat page components and apply dark mode style early
    const injectedJSBeforeContent = `
      (function() {
        const cssRules = \`
          #js_pc_qr_code, .qr_code_pc_outer, #js_share_app_msg, #js_profile_qrcode, .profile_qrcode_area, .global_share_dialog, .global_share_btn, .qr_code_pc_inner, .qr_code_pc {
            display: none !important;
          }
          ${isDark ? `
            /* Dark Mode Overrides */
            html, body, .rich_media, .rich_media_inner, .rich_media_area_primary, .rich_media_content, #img-content, .rich_media_tool, .appmsg_tool, .appmsg_tool_wrp, .tool_wrp, .rich_media_extra, .rich_media_extra_inside, .like_comment_area, .like_comment_wrapper, #js_unshare_area, #js_to_share, .reward_area,
            .appmsg_bottom_bar, .appmsg_bottom_bar_wrp, .js_cmt_input_wrp, .cmt_input_wrp, .comment_input_wrp, .js_comment_input_wrp, .bottom_bar, .appmsg_bottom, .js_cmt_mine, .cmt_mine, .js_cmt_list, .cmt_list, .js_cmt_area, .cmt_area, .js_cmt_wrp, .cmt_wrp, .rich_media_area_extra, .rich_media_area_extra_inside, .js_cmt_footer, .cmt_footer, .bottom_grid, .cmt_grid, .cmt_bar, .comment_area, .comment_wrp {
              background-color: #0F0F0F !important;
              color: #F5F5F5 !important;
            }
            .rich_media_title, .rich_media_meta_text, .rich_media_meta_nickname, .rich_media_content, .rich_media_content p, .rich_media_content span, .rich_media_content section, .rich_media_content h1, .rich_media_content h2, .rich_media_content h3, .rich_media_content h4 {
              color: #F5F5F5 !important;
              background-color: transparent !important;
            }
            .appmsg_tool *, .rich_media_tool *, .rich_media_extra *, .rich_media_meta_list *, .profile_container *,
            .appmsg_bottom_bar *, .appmsg_bottom_bar_wrp *, .js_cmt_input_wrp *, .cmt_input_wrp *, .comment_input_wrp *, .js_comment_input_wrp *, .bottom_bar *, .appmsg_bottom *, .js_cmt_mine *, .cmt_mine *, .js_cmt_list *, .cmt_list *, .js_cmt_area *, .cmt_area *, .js_cmt_wrp *, .cmt_wrp *, .rich_media_area_extra *, .rich_media_area_extra_inside *, .js_cmt_footer *, .cmt_footer *, .bottom_grid *, .cmt_grid *, .cmt_bar *, .comment_area *, .comment_wrp * {
              background-color: transparent !important;
              color: #A0A0A0 !important;
            }
            a {
              color: #C41E2A !important;
            }
          ` : ''}
        \`;

        function injectStyle() {
          const styleId = 'injected-wechat-styles';
          if (document.getElementById(styleId)) return;
          const style = document.createElement('style');
          style.id = styleId;
          style.innerHTML = cssRules;
          if (document.head) {
            document.head.appendChild(style);
          } else if (document.documentElement) {
            document.documentElement.appendChild(style);
          }
        }

        function applyStyles() {
          injectStyle();
          ${isDark ? `
            if (!document.documentElement || !document.body) return;
            document.documentElement.setAttribute('data-theme', 'dark');
            document.body.setAttribute('data-theme', 'dark');
            document.documentElement.classList.add('theme-dark');
            document.body.classList.add('theme-dark');
          ` : ''}
        }

        if (window.__boxueWechatReader) {
          window.__boxueWechatReader();
          return;
        }
        window.__boxueWechatReader = applyStyles;
        applyStyles();
        if (document.readyState === 'loading') {
          window.addEventListener('DOMContentLoaded', applyStyles, { once: true });
        }

        // Set up periodic check to ensure dynamically rendered parts are overridden
        const interval = setInterval(applyStyles, 50);
        setTimeout(() => clearInterval(interval), 3000);
      })();
      true;
    `;

    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        {/* Custom Header */}
        <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <Pressable style={styles.backButton} onPress={goBack}>
            <View style={[styles.backArrow, { borderColor: colors.primaryLight }]} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>
            {article.title}
          </Text>
          {menuButton}
        </View>

        {/* WebView */}
        <WebView<unknown>
          ref={webView}
          originWhitelist={['*']}
          source={{ uri: article.link }}
          injectedJavaScriptBeforeContentLoaded={isWebsiteArticleUrl(article.link) ? websiteArticleReaderScript(colors, isDark) : injectedJSBeforeContent}
          injectedJavaScript={isWebsiteArticleUrl(article.link) ? websiteArticleReaderScript(colors, isDark) : injectedJSBeforeContent}
          style={{ flex: 1, backgroundColor: colors.background }}
          startInLoadingState
          renderLoading={() => (
            <ActivityIndicator style={StyleSheet.absoluteFill} size="large" color={colors.primary} />
          )}
          // Enable prefers-color-scheme media query handling on webviews
          forceDarkOn={isDark}
          mixedContentMode="never"
          domStorageEnabled={true}
          javaScriptEnabled={true}
          onShouldStartLoadWithRequest={(request) => {
            if (/^https:\/\//i.test(request.url)) return true;
            if (/^(mailto:|tel:)/i.test(request.url)) openExternalLink(request.url);
            return false;
          }}
          onOpenWindow={({ nativeEvent }) => openExternalLink(nativeEvent.targetUrl)}
        />
        {menu}
      </SafeAreaView>
    );
  }

  // 2. If it is local HTML/text content, load a styled local HTML in WebView
  const imageLabels = imageLoadingMessages[language];
  const localHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
        <style>
          body {
            color: ${colors.textPrimary};
            background-color: ${colors.background};
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            padding: 16px;
            margin: 0;
            line-height: 1.6;
            font-size: 15px;
          }
          h1 {
            font-size: 22px;
            font-weight: bold;
            color: ${colors.textPrimary};
            margin-bottom: 8px;
            margin-top: 8px;
            line-height: 1.3;
          }
          .meta {
            font-size: 12px;
            color: ${colors.textMuted};
            margin-bottom: 24px;
            border-bottom: 1px solid ${colors.border};
            padding-bottom: 12px;
          }
          img {
            max-width: 100%;
            height: auto;
            border-radius: 8px;
            margin-top: 12px;
            margin-bottom: 12px;
          }
          p {
            margin-top: 0;
            margin-bottom: 16px;
          }
          ${articleImageLoadingStyles(colors.border, colors.primary, colors.textSecondary)}
        </style>
      </head>
      <body data-image-loading="${imageLabels.loading}" data-image-failed="${imageLabels.failed}">
        <div class="meta">
          ${localized.publishDate}${getLocalDateString(article.created_at, language)}
        </div>
        <div>
          ${article.content || `<p>${t('noContent') || '暂无内容'}</p>`}
        </div>
        <script>${articleImageLoadingScript}</script>
      </body>
    </html>
  `;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Custom Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable style={styles.backButton} onPress={goBack}>
          <View style={[styles.backArrow, { borderColor: colors.primaryLight }]} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>
          {article.title}
        </Text>
        {menuButton}
      </View>

      {/* Styled Local Web Content */}
      <WebView
        originWhitelist={['*']}
        source={{ html: localHtml }}
        onShouldStartLoadWithRequest={({ url }) => {
          if (url === 'about:blank' || url.startsWith('about:blank#') || url.startsWith('data:text/html')) return true;
          openExternalLink(url);
          return false;
        }}
        onOpenWindow={({ nativeEvent }) => openExternalLink(nativeEvent.targetUrl)}
        style={{ flex: 1, backgroundColor: colors.background }}
        startInLoadingState
      />
      {menu}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  backButton: {
    paddingVertical: 8,
    paddingRight: 16,
  },
  backArrow: {
    width: 10,
    height: 10,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '45deg' }],
    marginHorizontal: 8,
    marginVertical: 4,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    maxWidth: '70%',
  },
  moreButton: {
    width: 50,
    height: 48,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  menuOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
  menu: {
    position: 'absolute',
    right: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 4,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
  },
  menuItem: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  backTextButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 12,
  },
});
