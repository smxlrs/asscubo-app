import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, InputAccessoryView, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../lib/supabase';
import { showCustomAlert } from '../lib/customAlert';
import { HandbookTableComposer } from './HandbookTableComposer';
import { HandbookTable, parseHandbookTable } from '../lib/handbookTable';
import { HandbookMarkdownPreview } from './HandbookMarkdownPreview';

type ToolbarFormat = 'bold' | 'italic' | 'strike' | 'code' | 'h1' | 'h2' | 'h3'
  | 'bullet' | 'number' | 'quote' | 'divider' | 'link' | 'table' | 'details' | 'image';

const getActiveToolbarFormats = (markdown: string, selection: { start: number; end: number }): Set<ToolbarFormat> => {
  const active = new Set<ToolbarFormat>();
  const start = Math.min(selection.start, markdown.length);
  const end = Math.min(selection.end, markdown.length);
  const containsSelection = (contentStart: number, contentEnd: number, tokenStart: number, tokenEnd: number) => start === end
    ? start >= contentStart && start <= contentEnd
    : (start >= contentStart && end <= contentEnd) || (start <= tokenStart && end >= tokenEnd);

  const inline = /`([^`\n]+)`|~~([^\n]+?)~~|\*\*\*([^*\n]+?)\*\*\*|\*\*([^\n]+?)\*\*|\*([^*\n]+?)\*/g;
  let match: RegExpExecArray | null;
  while ((match = inline.exec(markdown))) {
    const markerLength = match[1] !== undefined ? 1 : match[2] !== undefined ? 2 : match[3] !== undefined ? 3 : match[4] !== undefined ? 2 : 1;
    const contentStart = match.index + markerLength;
    const contentEnd = inline.lastIndex - markerLength;
    if (!containsSelection(contentStart, contentEnd, match.index, inline.lastIndex)) continue;
    if (match[1] !== undefined) active.add('code');
    if (match[2] !== undefined) active.add('strike');
    if (match[3] !== undefined) { active.add('bold'); active.add('italic'); }
    if (match[4] !== undefined) active.add('bold');
    if (match[5] !== undefined) active.add('italic');
  }

  const links = /\[([^\]\n]+)\]\(([^)\n]+)\)/g;
  while ((match = links.exec(markdown))) {
    const labelEnd = match.index + 1 + match[1].length;
    if (containsSelection(match.index + 1, labelEnd, match.index, links.lastIndex)) active.add('link');
  }

  const lineStart = start === 0 ? 0 : markdown.lastIndexOf('\n', start - 1) + 1;
  const lineEndMarker = markdown.indexOf('\n', end);
  const lineEnd = lineEndMarker < 0 ? markdown.length : lineEndMarker;
  const line = markdown.slice(lineStart, lineEnd).trimStart();
  const heading = line.match(/^(#{1,3})\s/);
  if (heading) active.add(`h${heading[1].length}` as ToolbarFormat);
  if (/^-\s/.test(line)) active.add('bullet');
  if (/^\d+\.\s/.test(line)) active.add('number');
  if (/^>\s/.test(line)) active.add('quote');
  if (/^---+$/.test(line.trim())) active.add('divider');

  const blockStartMarker = markdown.lastIndexOf('\n\n', Math.max(0, start - 1));
  const blockStart = blockStartMarker < 0 ? 0 : blockStartMarker + 2;
  const blockEndMarker = markdown.indexOf('\n\n', end);
  const blockEnd = blockEndMarker < 0 ? markdown.length : blockEndMarker;
  const block = markdown.slice(blockStart, blockEnd).trim();
  if (parseHandbookTable(block)) active.add('table');
  if (/^!\[[^\]]*\]\([^)]+\)$/.test(block)) active.add('image');

  const detailsStart = markdown.lastIndexOf('<details', start);
  const detailsEnd = detailsStart >= 0 ? markdown.indexOf('</details>', detailsStart) : -1;
  if (detailsStart >= 0 && detailsEnd >= end) active.add('details');
  return active;
};

const normalizeWebUrl = (text: string): string | null => {
  const candidate = text.trim();
  if (!candidate || /\s/.test(candidate)) return null;
  const hasProtocol = /^https?:\/\//i.test(candidate);
  const looksLikeDomain = /^(?:www\.)?(?:[a-z\d](?:[a-z\d-]{0,62}[a-z\d])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#].*)?$/i.test(candidate);
  if (!hasProtocol && !looksLikeDomain) return null;
  try {
    const parsed = new URL(hasProtocol ? candidate : `https://${candidate}`);
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
};

type LinkMode = 'web' | 'chapter' | 'map' | 'email' | 'phone';

type HandbookLinkChapter = { id: string; title: string; is_published: boolean; content_body?: string | null; order_index?: number; parent_id?: string | null };

type HandbookHeading = { level: number; title: string; index: number };

const cleanDetectedText = (text: string): string => text
  .normalize('NFKC')
  .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
  .replace(/\u00A0/g, ' ')
  .trim();

const extractHandbookHeadings = (markdown: string): HandbookHeading[] => {
  const counts = new Map<string, number>();
  const headings: HandbookHeading[] = [];
  for (const line of (markdown || '').replace(/\r\n/g, '\n').split('\n')) {
    const match = line.match(/^(#{1,3})\s+(.+?)\s*$/);
    if (!match) continue;
    const level = match[1].length;
    const title = match[2].trim();
    const key = `${level}:${title}`;
    const index = counts.get(key) || 0;
    counts.set(key, index + 1);
    headings.push({ level, title, index });
  }
  return headings;
};

const normalizeEmail = (text: string): string | null => {
  const candidate = cleanDetectedText(text);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : null;
};

const normalizePhone = (text: string): string | null => {
  const candidate = cleanDetectedText(text);
  const compact = candidate.replace(/[()\s-]/g, '');
  return /^[+]?\d{5,15}$/.test(compact) && /\d/.test(candidate) ? candidate : null;
};

const extractMapSearchText = (text: string): string | null => {
  const candidate = text.trim();
  if (!candidate) return null;
  if (/^map:\/\//i.test(candidate)) {
    try { return decodeURIComponent(candidate.slice(6)); } catch { return candidate.slice(6); }
  }
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    const isMapUrl = host.includes('google.') && (parsed.pathname.includes('/maps') || parsed.hostname.startsWith('maps.'))
      || host.includes('apple.') && parsed.pathname.includes('maps')
      || host === 'maps.apple.com' || host.includes('waze.com');
    if (!isMapUrl) return null;
    for (const key of ['q', 'query', 'destination', 'daddr', 'll']) {
      const value = parsed.searchParams.get(key);
      if (value) return value;
    }
    return decodeURIComponent(parsed.pathname.replace(/^\/maps?\/?/i, '').replace(/^\/+/, '').replace(/\+/g, ' ')) || candidate;
  } catch {
    return null;
  }
};

const looksLikeMapLocation = (text: string): boolean => {
  const candidate = text.trim();
  if (!candidate || candidate.length < 3 || /\n/.test(candidate)) return false;
  if (/[\u8def\u8857\u53f7\u5df7\u5927\u5b66\u8f66\u7ad9\u673a\u573a]/.test(candidate)) return true;
  return /\b(via|viale|piazza|corso|strada|street|road|avenue|square|station|airport)\b/i.test(candidate)
    || (/\d/.test(candidate) && /[,،]/.test(candidate));
};

const detectLinkInput = (text: string): { mode: LinkMode; value: string } | null => {
  const candidate = cleanDetectedText(text);
  if (/^mailto:/i.test(candidate)) {
    const email = normalizeEmail(candidate.replace(/^mailto:/i, ''));
    return email ? { mode: 'email', value: email } : null;
  }
  if (/^tel:/i.test(candidate)) {
    const phone = normalizePhone(candidate.replace(/^tel:/i, ''));
    return phone ? { mode: 'phone', value: phone } : null;
  }
  const email = normalizeEmail(candidate);
  if (email) return { mode: 'email', value: email };
  const phone = normalizePhone(candidate);
  if (phone) return { mode: 'phone', value: phone };
  const mapSearch = extractMapSearchText(candidate);
  if (mapSearch) return { mode: 'map', value: mapSearch };
  if (looksLikeMapLocation(candidate)) return { mode: 'map', value: candidate };
  const web = normalizeWebUrl(candidate);
  return web ? { mode: 'web', value: web } : null;
};

const detectLinkAtCursor = (markdown: string, cursor: number): { mode: LinkMode; value: string; start: number; end: number } | null => {
  const lineStart = markdown.lastIndexOf('\n', Math.max(0, cursor - 1)) + 1;
  const lineEndIndex = markdown.indexOf('\n', cursor);
  const lineEnd = lineEndIndex === -1 ? markdown.length : lineEndIndex;
  const line = markdown.slice(lineStart, lineEnd);
  const localCursor = Math.max(0, Math.min(cursor - lineStart, line.length));
  const candidates = [
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig,
    /(?:https?:\/\/|www\.)[^\s<>()[\]{}]+/ig,
    /(?:^|\s)(\+?\d[\d\s().-]{4,}\d)(?=\s|$)/g,
  ];
  for (const pattern of candidates) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(line))) {
      const raw = match[1] && /^\+?\d/.test(match[1]) ? match[1] : match[0];
      const offset = match[1] && raw !== match[0] ? match.index + match[0].indexOf(raw) : match.index;
      const start = lineStart + offset;
      const end = start + raw.length;
      if (cursor < start || cursor > end) continue;
      const detected = detectLinkInput(raw.replace(/[.,;:!?]+$/, ''));
      if (detected) return { ...detected, start, end };
    }
  }
  return null;
};

const findLinkAtSelection = (markdown: string, start: number, end: number) => {
  const links = /\[([^\]\n]+)\]\(([^)\n]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = links.exec(markdown))) {
    const labelStart = match.index + 1;
    const labelEnd = labelStart + match[1].length;
    const linkEnd = links.lastIndex;
    const insideLabel = start === end
      ? start >= labelStart && start <= labelEnd
      : start >= labelStart && end <= labelEnd;
    const coversLink = start <= match.index && end >= linkEnd;
    if (insideLabel || coversLink) {
      return { start: match.index, end: linkEnd, label: match[1], url: match[2] };
    }
  }
  return null;
};

export function HandbookMarkdownEditor({ value, onChange, onBusyChange, chapters, disabled = false, preview = false, enableChapterLinks = true, inputPlaceholder = '输入手册正文', onEditorFocus, onEditorBlur }: {
  value: string; onChange: (value: string) => void; onBusyChange: (busy: boolean) => void;
  chapters: HandbookLinkChapter[];
  disabled?: boolean;
  preview?: boolean;
  enableChapterLinks?: boolean;
  inputPlaceholder?: string;
  onEditorFocus?: (input: React.ComponentRef<typeof TextInput> | null) => void;
  onEditorBlur?: () => void;
}) {
  const { colors } = useTheme();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const contentScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const previousPreview = useRef(preview);
  const scrollY = useRef(0);
  const restoreScroll = useRef(false);
  const selection = useRef({ start: 0, end: 0 });
  const linkRange = useRef({ start: 0, end: 0 });
  const [activeSelection, setActiveSelection] = useState({ start: 0, end: 0 });
  const [cursor, setCursor] = useState<{ start: number; end: number }>();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [tableVisible, setTableVisible] = useState(false);
  const tableAnchor = useRef(0);
  const tableRange = useRef<{ start: number; end: number } | null>(null);
  const [tableInitial, setTableInitial] = useState<HandbookTable | null>(null);
  const [linkMode, setLinkMode] = useState<LinkMode | null>(null);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [query, setQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState<HandbookLinkChapter | null>(null);
  const [chapterFolderId, setChapterFolderId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState('');
  const activeFormats = getActiveToolbarFormats(value, activeSelection);
  useEffect(() => {
    restoreScroll.current = true;
    const timer = setTimeout(() => contentScroll.current?.scrollTo({ y: scrollY.current, animated: false }), 30);
    // Do not open the keyboard when the editor screen is first shown. Restore
    // focus only when returning from preview mode.
    if (!preview && previousPreview.current) {
      setCursor({ ...selection.current });
      setTimeout(() => input.current?.focus(), 0);
    }
    previousPreview.current = preview;
    return () => clearTimeout(timer);
  }, [preview]);
  const openLink = () => {
    if (disabled) return;
    const rawStart = Math.min(selection.current.start, value.length);
    const rawEnd = Math.min(selection.current.end, value.length);
    const rawSelected = value.slice(rawStart, rawEnd);
    const cursorDetected = rawStart === rawEnd ? detectLinkAtCursor(value, rawStart) : null;
    const leadingWhitespace = rawSelected.search(/\S|$/);
    const trailingWhitespace = rawSelected.length - rawSelected.replace(/\s+$/, '').length;
    const trimmedStart = rawStart + leadingWhitespace;
    const trimmedEnd = Math.max(trimmedStart, rawEnd - trailingWhitespace);
    const existingLink = findLinkAtSelection(value, trimmedStart, trimmedEnd);
    linkRange.current = existingLink
      ? { start: existingLink.start, end: existingLink.end }
      : cursorDetected
        ? { start: cursorDetected.start, end: cursorDetected.end }
        : { start: trimmedStart, end: trimmedEnd };
    const selected = existingLink
      ? value.slice(existingLink.start, existingLink.end)
      : cursorDetected
        ? value.slice(cursorDetected.start, cursorDetected.end)
        : value.slice(trimmedStart, trimmedEnd);
    const label = existingLink?.label ?? selected;
    const detected = existingLink ? detectLinkInput(existingLink.url) : cursorDetected ?? detectLinkInput(selected);
    setLinkLabel(label);
    setLinkUrl(detected?.value ?? '');
    setQuery(''); setSelectedChapter(null); setChapterFolderId(null); setLinkError('');
    Keyboard.dismiss();
    requestAnimationFrame(() => setLinkMode(detected?.mode ?? 'web'));
  };
  const closeLink = () => {
    setLinkMode(null);
    setSelectedChapter(null);
    setChapterFolderId(null);
    requestAnimationFrame(() => {
      setCursor({ ...selection.current });
      input.current?.focus();
    });
  };
  const commitLink = (url: string, fallback: string) => {
    const label = (linkLabel.trim() || fallback).replace(/[\[\]\n\r]/g, ' ');
    const text = `[${label}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
    const { start, end } = linkRange.current;
    replace(start, end, text, start + text.length, start + text.length);
    setLinkMode(null);
  };
  const insertWebLink = () => {
    const url = normalizeWebUrl(linkUrl);
    if (!url) {
      setLinkError('请输入完整网址或域名。'); return;
    }
    commitLink(url, url);
  };
  const insertMapLink = () => {
    const location = (linkUrl.trim() || linkLabel.trim()).replace(/[\n\r]/g, ' ');
    if (!location) {
      setLinkError('请输入地图搜索词，或先选择要设置为地图链接的文字。');
      return;
    }
    commitLink(`map://${encodeURIComponent(location)}`, location);
  };
  const insertEmailLink = () => {
    const email = linkUrl.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setLinkError('请输入完整的邮箱地址。');
      return;
    }
    commitLink(`mailto:${email}`, email);
  };
  const insertPhoneLink = () => {
    const displayPhone = linkUrl.trim();
    const phone = displayPhone.replace(/[()\s-]/g, '');
    if (!/^\+?\d{5,15}$/.test(phone)) {
      setLinkError('请输入完整的电话号码，可包含国家区号。');
      return;
    }
    commitLink(`tel:${phone}`, displayPhone);
  };
  const blockFormat = (kind: 'bullet' | 'number' | 'quote' | 'divider') => {
    if (disabled) return;
    const { start, end } = selection.current;
    if (kind === 'divider') {
      const text = '\n\n---\n\n';
      replace(start, start, text, start + text.length, start + text.length);
      return;
    }
    const first = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
    const last = value.indexOf('\n', end);
    const stop = last < 0 ? value.length : last;
    const lines = (value.slice(first, stop) || '内容').split('\n');
    const body = lines.map((line, i) =>
      (kind === 'bullet' ? '- ' : kind === 'number' ? `${i + 1}. ` : '> ') + line.replace(/^(?:- |\d+\. |> )/, '')).join('\n');
    const text = '\n\n' + body + '\n\n';
    replace(first, stop, text, first + 2, first + 2 + body.length);
  };

  const insertDetails = () => {
    if (disabled) return;
    const start = Math.min(selection.current.start, value.length);
    const end = Math.min(selection.current.end, value.length);
    const selected = value.slice(start, end).trim() || '- 列表内容';
    const text = `<details>\n<summary>点击展开</summary>\n\n${selected}\n\n</details>`;
    replace(start, end, text, start + 19, start + 23);
  };

  const openTable = () => {
    if (disabled) return;
    const { start, end } = selection.current;
    const blockStartMarker = value.lastIndexOf('\n\n', Math.max(0, start - 1));
    const blockStart = blockStartMarker < 0 ? 0 : blockStartMarker + 2;
    const blockEndMarker = value.indexOf('\n\n', end);
    const blockEnd = blockEndMarker < 0 ? value.length : blockEndMarker;
    const parsed = parseHandbookTable(value.slice(blockStart, blockEnd));

    tableAnchor.current = start;
    tableRange.current = parsed ? { start: blockStart, end: blockEnd } : null;
    setTableInitial(parsed);
    setTableVisible(true);
  };

  const replace = (start: number, end: number, text: string, selectedStart: number, selectedEnd: number) => {
    onChange(value.slice(0, start) + text + value.slice(end));
    const next = { start: selectedStart, end: selectedEnd };
    selection.current = next;
    setActiveSelection(next);
    setCursor(next);
    input.current?.focus();
  };
  const format = (marker: string, heading = false) => {
    if (disabled) return;
    const start = Math.min(selection.current.start, value.length);
    const end = Math.min(selection.current.end, value.length);
    if (heading) {
      const lineStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = value.indexOf('\n', end);
      const stop = lineEnd < 0 ? value.length : lineEnd;
      const text = value.slice(lineStart, stop).replace(/^#{1,6}\s+/gm, '');
      const replacement = '\n\n' + (text || '标题').split('\n').map(line => marker + line).join('\n\n') + '\n\n';
      replace(lineStart, stop, replacement, lineStart + 2 + marker.length, lineStart + replacement.length - 2);
    } else {
      const text = value.slice(start, end) || '文字';
      if (start >= marker.length && value.slice(start - marker.length, start) === marker && value.slice(end, end + marker.length) === marker) {
        replace(start - marker.length, end + marker.length, text, start - marker.length, end - marker.length);
        return;
      }
      replace(start, end, marker + text + marker, start + marker.length, start + marker.length + text.length);
    }
  };
  const upload = async () => {
    if (locked.current || disabled) return;
    locked.current = true;
    setBusy(true);
    onBusyChange(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (result.canceled) return;
      const asset = result.assets[0];
      const mime = asset.mimeType || 'image/jpeg';
      const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
      if (!extensions[mime]) throw new Error('请选择 JPG、PNG、WebP 或 GIF 图片。');
      if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) throw new Error('图片不能超过 10 MB。');
      const bytes = Platform.OS === 'web'
        ? await (await fetch(asset.uri)).arrayBuffer()
        : await new File(asset.uri).arrayBuffer();
      if (bytes.byteLength > 10 * 1024 * 1024) throw new Error('图片不能超过 10 MB。');
      const path = `handbook/${Date.now()}-${Math.random().toString(36).slice(2)}.${extensions[mime]}`;
      const { error } = await supabase.storage.from('covers').upload(path, bytes, { contentType: mime, upsert: false });
      if (error) throw error;
      const { data } = supabase.storage.from('covers').getPublicUrl(path);
      const start = Math.min(selection.current.start, value.length);
      const text = `\n\n![图片](${data.publicUrl})\n\n`;
      // Insert without replacing selected prose.
      replace(start, start, text, start + text.length, start + text.length);
    } catch (error) {
      showCustomAlert('上传失败', error instanceof Error ? error.message : '图片上传失败，请重试。');
    } finally {
      locked.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  };
  const keyboardAccessory = !preview && Platform.OS === 'ios' ? (
    <InputAccessoryView nativeID="handbook-markdown-keyboard">
      <View style={{ height: 42, width: '100%', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="收起键盘" onPress={() => { input.current?.blur(); Keyboard.dismiss(); }} hitSlop={8}>
          <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '600' }}>收起键盘</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  ) : null;

  return (
    <>
    <View style={{ height: 520, position: 'relative', paddingBottom: preview ? 0 : 76 }}>
      <ScrollView ref={contentScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        contentContainerStyle={{ paddingBottom: 12 }}
        onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
        onContentSizeChange={() => {
          if (!restoreScroll.current) return;
          restoreScroll.current = false;
          contentScroll.current?.scrollTo({ y: scrollY.current, animated: false });
        }}>
      {preview ? <HandbookMarkdownPreview value={value} /> : <>
      <TextInput ref={input} value={value} editable={!busy && !disabled} multiline textAlignVertical="top"
        inputAccessoryViewID={Platform.OS === 'ios' ? 'handbook-markdown-keyboard' : undefined}
        onFocus={() => onEditorFocus?.(input.current)} onBlur={onEditorBlur}
        selection={cursor} onSelectionChange={({ nativeEvent }) => {
          selection.current = nativeEvent.selection;
          setActiveSelection(nativeEvent.selection);
          setCursor(undefined);
        }}
        onChangeText={onChange} placeholder={inputPlaceholder} placeholderTextColor={colors.textMuted}
        autoCapitalize="none" autoCorrect={false}
        style={{ minHeight: 430, borderWidth: 1, borderRadius: 7, padding: 12, fontSize: 14, lineHeight: 21,
          backgroundColor: colors.surface, borderColor: colors.border, color: colors.textPrimary }} />
      </>}
      </ScrollView>
      {!preview && <View pointerEvents={disabled ? 'none' : 'auto'} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 68, opacity: disabled ? 0.5 : 1,
        backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingVertical: 8 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8, gap: 7 }} keyboardShouldPersistTaps="handled">
        {([['加粗', '**', 'format-bold', 'bold'], ['斜体', '*', 'format-italic', 'italic'], ['删除线', '~~', 'format-strikethrough', 'strike'], ['行内代码', '`', 'code-tags', 'code'], ['H1', '# ', 'format-header-1', 'h1'], ['H2', '## ', 'format-header-2', 'h2'], ['H3', '### ', 'format-header-3', 'h3']] as const).map(([label, marker, icon, formatKey]) => (
          <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={busy}
            accessibilityState={{ selected: activeFormats.has(formatKey) }}
            onPress={() => format(marker, marker.startsWith('#'))}
            style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: activeFormats.has(formatKey) ? colors.primary : colors.surfaceElevated }}>
            <MaterialCommunityIcons name={icon as any} size={22} color={activeFormats.has(formatKey) ? '#FFFFFF' : colors.textPrimary} />
          </Pressable>
        ))}
        {([['无序列表', 'bullet', 'format-list-bulleted'], ['有序列表', 'number', 'format-list-numbered'], ['引用', 'quote', 'format-quote-close'], ['分隔线', 'divider', 'minus']] as const).map(([label, kind, icon]) => (
          <Pressable key={kind} accessibilityRole="button" disabled={busy} onPress={() => blockFormat(kind)}
            accessibilityLabel={label} accessibilityState={{ selected: activeFormats.has(kind) }}
            style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: activeFormats.has(kind) ? colors.primary : colors.surfaceElevated }}>
            <MaterialCommunityIcons name={icon} size={22} color={activeFormats.has(kind) ? '#FFFFFF' : colors.textPrimary} />
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel="添加链接" accessibilityState={{ selected: activeFormats.has('link') }} disabled={busy} onPress={openLink} style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: activeFormats.has('link') ? colors.primary : colors.surfaceElevated, borderRadius: 7 }}>
          <MaterialCommunityIcons name="link-variant" size={22} color={activeFormats.has('link') ? '#FFFFFF' : colors.primaryLight} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="插入或编辑表格" disabled={busy || disabled} onPress={openTable}
          accessibilityState={{ selected: activeFormats.has('table') }}
          style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: activeFormats.has('table') ? colors.primary : colors.surfaceElevated, borderRadius: 7 }}>
          <MaterialCommunityIcons name="table" size={22} color={activeFormats.has('table') ? '#FFFFFF' : colors.primaryLight} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="插入收起区块" disabled={busy} onPress={insertDetails}
          accessibilityState={{ selected: activeFormats.has('details') }}
          style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: activeFormats.has('details') ? colors.primary : colors.surfaceElevated, borderRadius: 7 }}>
          <MaterialCommunityIcons name="chevron-down-box" size={22} color={activeFormats.has('details') ? '#FFFFFF' : colors.primaryLight} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="上传图片" disabled={busy} onPress={upload}
          accessibilityState={{ selected: activeFormats.has('image') }}
          style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: activeFormats.has('image') ? colors.primary : colors.surfaceElevated }}>
          {busy ? <ActivityIndicator color={colors.primary} /> : <MaterialCommunityIcons name="image-plus" size={22} color={activeFormats.has('image') ? '#FFFFFF' : colors.primaryLight} />}
        </Pressable>
      </ScrollView></View>}
      {!preview && <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 8 }}>选中文字设置格式，或在光标处插入。工具栏可左右滑动。</Text>}
      {tableVisible && <HandbookTableComposer initialTable={tableInitial} onCancel={() => setTableVisible(false)} onInsert={markdown => {
        const range = tableRange.current;
        if (range) {
          replace(range.start, range.end, markdown, range.start, range.start + markdown.length);
        } else {
          const start = tableAnchor.current;
          const text = `\n\n${markdown}\n\n`;
          replace(start, start, text, start + text.length, start + text.length);
        }
        tableRange.current = null;
        setTableInitial(null);
        setTableVisible(false);
      }} />}
      <Modal visible={linkMode !== null} transparent animationType="fade" onRequestClose={closeLink}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <View style={{ maxHeight: '85%', padding: 18, borderRadius: 12, backgroundColor: colors.surface }}>
            <Text style={{ color: colors.textPrimary, fontSize: 18, fontWeight: '700' }}>添加链接</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 12, columnGap: 20 }}>
              {(['web', ...(enableChapterLinks ? ['chapter'] : []), 'map', 'email', 'phone'] as LinkMode[]).map(mode => <Pressable key={mode} onPress={() => {
                const detected = detectLinkInput(linkLabel);
                setLinkMode(mode);
                setLinkUrl(detected?.mode === mode ? detected.value : '');
                setSelectedChapter(null); setChapterFolderId(null); setLinkError('');
              }} style={{ paddingVertical: 10 }}>
                <Text style={{ color: linkMode === mode ? colors.primaryLight : colors.textSecondary }}>
                  {mode === 'web' ? '网址' : mode === 'chapter' ? '手册章节' : mode === 'map' ? '地图地点' : mode === 'email' ? '邮箱' : '电话'}
                </Text>
              </Pressable>)}
            </View>
            <TextInput value={linkLabel} onChangeText={setLinkLabel} placeholder="显示文字（可选）" placeholderTextColor={colors.textMuted}
              style={{ color: colors.textPrimary, borderColor: colors.border, borderWidth: 1, padding: 12, marginBottom: 10 }} />
            {linkMode === 'web' ? <>
              {linkError !== '' && <Text accessibilityRole="alert" style={{ color: '#EF4444', marginBottom: 8 }}>{linkError}</Text>}
              <TextInput value={linkUrl} onChangeText={setLinkUrl} placeholder="https://..." placeholderTextColor={colors.textMuted}
                autoCapitalize="none" autoCorrect={false} keyboardType="url" style={{ color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, padding: 12 }} />
              <Pressable onPress={insertWebLink} style={{ padding: 14 }}><Text style={{ color: colors.primaryLight }}>插入网址链接</Text></Pressable>
            </> : linkMode === 'chapter' ? <>
              {!selectedChapter ? <>
                <TextInput value={query} onChangeText={setQuery} placeholder="搜索章节（可直接查找）" placeholderTextColor={colors.textMuted} style={{ color: colors.textPrimary, padding: 12 }} />
                <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 280 }}>
                  {query.trim() ? chapters.filter(chapter => chapter.title.includes(query.trim())).map(chapter => <Pressable key={chapter.id}
                    onPress={() => setSelectedChapter(chapter)} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border }}>
                    <Text style={{ color: colors.textPrimary }}>{chapter.title}{chapter.is_published ? '' : '（未发布）'}</Text>
                  </Pressable>) : chapters
                    .filter(chapter => (chapter.parent_id || null) === chapterFolderId)
                    .sort((a, b) => (a.order_index || 0) - (b.order_index || 0))
                    .map(chapter => {
                      const hasChildren = chapters.some(child => child.parent_id === chapter.id);
                      return <Pressable key={chapter.id}
                        onPress={() => hasChildren ? setChapterFolderId(chapter.id) : setSelectedChapter(chapter)} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center' }}>
                        <MaterialCommunityIcons name={hasChildren ? 'folder-outline' : 'file-document-outline'} size={21} color={hasChildren ? colors.primaryLight : colors.textSecondary} style={{ marginRight: 10 }} />
                        <Text style={{ flex: 1, color: colors.textPrimary }}>{chapter.title}{chapter.is_published ? '' : '（未发布）'}</Text>
                        {hasChildren && <MaterialCommunityIcons name="chevron-right" size={21} color={colors.textMuted} />}
                      </Pressable>;
                    })}
                  {query.trim() && !chapters.some(chapter => chapter.title.includes(query.trim())) && <Text style={{ color: colors.textSecondary }}>没有匹配的章节</Text>}
                  {!query.trim() && !chapters.some(chapter => (chapter.parent_id || null) === chapterFolderId) && <Text style={{ color: colors.textSecondary, paddingVertical: 14 }}>当前目录没有章节</Text>}
                </ScrollView>
                {chapterFolderId && !query.trim() && <Pressable onPress={() => {
                  const parent = chapters.find(chapter => chapter.id === chapterFolderId)?.parent_id || null;
                  setChapterFolderId(parent);
                }} style={{ paddingVertical: 8 }}><Text style={{ color: colors.primaryLight }}>‹ 返回上一级目录</Text></Pressable>}
              </> : <>
                <Pressable onPress={() => setSelectedChapter(null)} style={{ paddingVertical: 8 }}>
                  <Text style={{ color: colors.primaryLight }}>‹ 返回章节列表</Text>
                </Pressable>
                <Text style={{ color: colors.textPrimary, fontWeight: '700', paddingVertical: 8 }}>{selectedChapter.title}</Text>
                <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 280 }}>
                  <Pressable onPress={() => commitLink(`handbook://${selectedChapter.id}`, selectedChapter.title)} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border }}>
                    <Text style={{ color: colors.textPrimary }}>章节顶部</Text>
                  </Pressable>
                  {extractHandbookHeadings(selectedChapter.content_body || '').map((heading) => (
                    <Pressable key={`${heading.level}-${heading.title}-${heading.index}`} onPress={() => commitLink(`handbook://${selectedChapter.id}?heading=${encodeURIComponent(heading.title)}&level=${heading.level}&index=${heading.index}`, heading.title)} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border }}>
                      <Text style={{ color: colors.textPrimary, paddingLeft: (heading.level - 1) * 12 }}>{`${'#'.repeat(heading.level)} ${heading.title}`}</Text>
                    </Pressable>
                  ))}
                  {extractHandbookHeadings(selectedChapter.content_body || '').length === 0 && <Text style={{ color: colors.textSecondary, paddingVertical: 14 }}>本章节没有可跳转的标题</Text>}
                </ScrollView>
              </>}
            </> : linkMode === 'map' ? <>
              {linkError !== '' && <Text accessibilityRole="alert" style={{ color: '#EF4444', marginBottom: 8 }}>{linkError}</Text>}
              <TextInput value={linkUrl} onChangeText={setLinkUrl} placeholder="地图搜索词（不填则使用显示文字）" placeholderTextColor={colors.textMuted}
                autoCorrect={false} style={{ color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, padding: 12 }} />
              <Pressable onPress={insertMapLink} style={{ padding: 14 }}><Text style={{ color: colors.primaryLight }}>插入地图链接</Text></Pressable>
            </> : linkMode === 'email' ? <>
              {linkError !== '' && <Text accessibilityRole="alert" style={{ color: '#EF4444', marginBottom: 8 }}>{linkError}</Text>}
              <TextInput value={linkUrl} onChangeText={setLinkUrl} placeholder="name@example.com" placeholderTextColor={colors.textMuted}
                autoCapitalize="none" autoCorrect={false} keyboardType="email-address" style={{ color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, padding: 12 }} />
              <Pressable onPress={insertEmailLink} style={{ padding: 14 }}><Text style={{ color: colors.primaryLight }}>插入邮箱链接</Text></Pressable>
            </> : <>
              {linkError !== '' && <Text accessibilityRole="alert" style={{ color: '#EF4444', marginBottom: 8 }}>{linkError}</Text>}
              <TextInput value={linkUrl} onChangeText={setLinkUrl} placeholder="+39 051 1234567" placeholderTextColor={colors.textMuted}
                autoCapitalize="none" autoCorrect={false} keyboardType="phone-pad" style={{ color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, padding: 12 }} />
              <Pressable onPress={insertPhoneLink} style={{ padding: 14 }}><Text style={{ color: colors.primaryLight }}>插入电话链接</Text></Pressable>
            </>}
            <Pressable onPress={closeLink} style={{ padding: 14 }}><Text style={{ color: colors.textSecondary }}>取消</Text></Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
    {keyboardAccessory}
    </>
  );
}
