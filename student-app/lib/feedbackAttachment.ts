import { Linking, type ImageURISource } from 'react-native';
import { supabase } from './supabase';

const bucket = 'feedback-attachments';
const prefix = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '') + '/storage/v1/object/authenticated/' + bucket + '/';

export function feedbackImageSource(uri: string, accessToken?: string): ImageURISource | undefined {
  if (!uri.startsWith(prefix)) return { uri };
  if (!accessToken) return undefined;
  return { uri, headers: { Authorization: `Bearer ${accessToken}`, apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '' } };
}

export async function openFeedbackAttachment(uri: string) {
  if (uri.startsWith(prefix)) {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(uri.slice(prefix.length), 60);
    if (error || !data) throw error ?? new Error('Attachment unavailable');
    await Linking.openURL(data.signedUrl);
  } else {
    await Linking.openURL(uri);
  }
}
