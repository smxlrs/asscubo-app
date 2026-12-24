<?php
/**
 * Plugin Name: Boxue App Links
 * Description: Verifies the Boxue app domain and handles shared article and tool links.
 * Version: 1.0.6
 * Author: smxlrs
 */

if ( ! defined( 'ABSPATH' ) ) { exit; }

function boxue_share_preview_request( $agent ) {
    return preg_match( '/bot|crawler|spider|preview|scrap|WhatsApp|facebookexternalhit|Mastodon|Mattermost|Viber|Line-Poker/i', $agent );
}

function boxue_share_preview_page( $title, $description, $image, $url, $article_url = null, $type = 'website' ) {
    status_header( 200 );
    header( 'Content-Type: text/html; charset=UTF-8' );
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
    echo '<title>' . esc_html( $title ) . '</title><meta name="description" content="' . esc_attr( $description ) . '">';
    $properties = [
        'og:site_name' => '博学 ASSCUBO', 'og:type' => $type, 'og:title' => $title,
        'og:description' => $description, 'og:image' => $image, 'og:url' => $url,
    ];
    foreach ( $properties as $property => $value ) {
        echo '<meta property="' . esc_attr( $property ) . '" content="' . esc_attr( $value ) . '">';
    }
    echo '<meta name="twitter:card" content="' . ( $type === 'article' ? 'summary_large_image' : 'summary' ) . '"><meta name="twitter:title" content="' . esc_attr( $title ) . '"><meta name="twitter:description" content="' . esc_attr( $description ) . '"><meta name="twitter:image" content="' . esc_attr( $image ) . '">';
    echo '<style>body{font:16px system-ui,sans-serif;max-width:440px;margin:12vh auto;padding:24px;color:#222}a{display:block;padding:14px;margin:12px 0;background:#A31621;color:white;border-radius:10px;text-decoration:none;text-align:center}</style></head><body>';
    echo '<h1>' . esc_html( $title ) . '</h1><p>' . esc_html( $description ) . '</p>';
    if ( $article_url !== null ) {
        echo '<a href="' . esc_url( $article_url ) . '">阅读原文 · Read article · Leggi l’articolo</a>';
    } else {
        echo '<p>请使用浏览器打开分享链接，或下载博学 App。<br>請使用瀏覽器開啟分享連結，或下載博學 App。<br>Open the shared link in your browser or download the app.<br>Apri il link nel browser o scarica l’app.</p><a href="https://play.google.com/store/apps/details?id=com.asscuboxue.app">Google Play</a><a href="https://apps.apple.com/app/id6811974711">App Store</a>';
    }
    echo '</body></html>';
    exit;
}

add_action( 'init', function () {
    $path = explode( '?', $_SERVER['REQUEST_URI'] ?? '', 2 )[0];
    if ( $path === '/.well-known/assetlinks.json' ) {
        status_header( 200 );
        header( 'Content-Type: application/json' );
        readfile( __DIR__ . '/assetlinks.json' );
        exit;
    }

    if ( $path === '/.well-known/apple-app-site-association' ) {
        $association = __DIR__ . '/apple-app-site-association';
        if ( ! is_readable( $association ) ) {
            return;
        }
        status_header( 200 );
        header( 'Content-Type: application/json' );
        readfile( $association );
        exit;
    }

    $agent = $_SERVER['HTTP_USER_AGENT'] ?? '';
    $preview = boxue_share_preview_request( $agent );
    $image = set_url_scheme( plugins_url( 'share-image.png', __FILE__ ), 'https' );

    if ( preg_match( '~^/open/article/([1-9][0-9]{0,14})/?$~D', $path, $match ) ) {
        nocache_headers();
        header( 'Vary: User-Agent' );
        $article_url = 'https://asscubo.it/archives/' . $match[1];
        if ( $preview ) {
            $post = get_post( (int) $match[1] );
            if ( $post && $post->post_type === 'post' && $post->post_status === 'publish' && $post->post_password === '' ) {
                $title = wp_strip_all_tags( get_the_title( $post ) );
                $description = wp_html_excerpt( wp_strip_all_tags( strip_shortcodes( $post->post_excerpt ?: $post->post_content ), true ), 180, '…' );
                $cover = get_the_post_thumbnail_url( $post, 'large' );
                boxue_share_preview_page( $title, $description ?: '博学 ASSCUBO', $cover ? set_url_scheme( $cover, 'https' ) : $image, 'https://asscubo.it' . $path, $article_url, 'article' );
            }
        }
        wp_redirect( $article_url, 302 );
        exit;
    }

    if ( ! preg_match( '~^/open/(?:(?:classroom|studyroom)/[A-Za-z0-9_-]{1,128}|bus/(?:[0-9]{1,10}(?:/[A-Za-z0-9-]{1,12})?|alert/[0-9A-Fa-f]{8}-(?:[0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12})|train/(?:[0-9]{1,8}/[A-Za-z0-9_-]{1,128}/[0-9]{13}|station/[A-Za-z0-9_-]{1,128}/(?:departures|arrivals)|strike/[0-9a-f]{16}))/?$~D', $path ) ) {
        return;
    }

    $android = 'https://play.google.com/store/apps/details?id=com.asscuboxue.app';
    $ios = 'https://apps.apple.com/app/id6811974711';
    nocache_headers();
    header( 'Vary: User-Agent' );
    if ( ! $preview && stripos( $agent, 'MicroMessenger' ) === false ) {
        if ( stripos( $agent, 'Android' ) !== false ) {
            wp_redirect( $android, 302 );
            exit;
        }
        if ( preg_match( '/iPhone|iPad|iPod/i', $agent ) ) {
            wp_redirect( $ios, 302 );
            exit;
        }
    }
    $parts = explode( '/', trim( $path, '/' ) );
    $kind = $parts[1];
    $labels = [
        'classroom' => [ '空教室', '空教室', 'Classroom', 'Aula' ],
        'studyroom' => [ '自习室', '自習室', 'Study room', 'Sala studio' ],
        'bus' => [ '公交站牌', '公車站牌', 'Bus stop', 'Fermata autobus' ],
        'train' => [ '火车', '火車', 'Train', 'Treno' ],
        'station' => [ '火车站', '火車站', 'Train station', 'Stazione ferroviaria' ],
        'alert' => [ '公交线路变动', '公車路線變動', 'Bus service change', 'Modifica al servizio autobus' ],
        'strike' => [ '交通罢工公告', '交通罷工公告', 'Transport strike notice', 'Avviso di sciopero dei trasporti' ],
    ];
    if ( $kind === 'train' && $parts[2] === 'station' ) { $kind = 'station'; }
    if ( $kind === 'train' && $parts[2] === 'strike' ) { $kind = 'strike'; }
    if ( $kind === 'bus' && $parts[2] === 'alert' ) { $kind = 'alert'; }
    $language = isset( $_GET['lang'] ) && is_string( $_GET['lang'] ) ? $_GET['lang'] : 'zh';
    $languages = [ 'zh' => 0, 'zh-Hant' => 1, 'en' => 2, 'it' => 3 ];
    if ( ! isset( $languages[ $language ] ) ) { $language = 'zh'; }
    $index = $languages[ $language ];
    $label = isset( $_GET['label'] ) && is_string( $_GET['label'] ) ? wp_html_excerpt( sanitize_text_field( wp_unslash( $_GET['label'] ) ), 120, '…' ) : '';
    $title = $labels[ $kind ][ $index ];
    if ( $label ) { $title .= ' · ' . $label; }
    elseif ( $kind !== 'alert' && $kind !== 'strike' ) { $title .= ' · ' . ( $kind === 'station' ? $parts[3] : $parts[2] ); }
    $description = [ '在博学 App 中查看最新信息。', '在博學 App 中查看最新資訊。', 'View the latest information in the Boxue app.', 'Consulta le informazioni aggiornate nell’app Boxue.' ][ $index ];
    $query = [ 'lang' => $language, 'label' => rawurlencode( $label ) ];
    if ( $kind === 'bus' && isset( $parts[3] ) ) {
        foreach ( [ 'vehicle', 'time', 'date' ] as $key ) {
            if ( isset( $_GET[ $key ] ) && is_string( $_GET[ $key ] ) ) {
                $query[ $key ] = rawurlencode( wp_html_excerpt( sanitize_text_field( wp_unslash( $_GET[ $key ] ) ), 32, '' ) );
            }
        }
    }
    $url = add_query_arg( $query, 'https://asscubo.it' . $path );
    boxue_share_preview_page( $title, $description, $image, $url );
}, 0 );
