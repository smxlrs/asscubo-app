import type { ImageURISource } from 'react-native';

const avatarPrefix = '/storage/v1/object/authenticated/avatars/';

export function avatarImageSource(uri: string | null | undefined, accessToken?: string): ImageURISource | undefined {
  if (!uri) return undefined;
  const storageUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (storageUrl && uri.startsWith(storageUrl + avatarPrefix)) {
    if (!accessToken) return undefined;
    return {
      uri,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      },
    };
  }
  return { uri };
}
