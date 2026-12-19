import React, { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { avatarImageSource } from '../../lib/avatarImageSource';

export function RegisteredUserAvatar({ uri, color, size }: { uri: string | null; color: string; size: number }) {
  const [failed, setFailed] = useState(false);
  const { session } = useAuth();
  const source = avatarImageSource(uri, session?.access_token);
  if (!source || failed) return <MaterialCommunityIcons name="account" size={size} color={color} />;
  return <Image source={source} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} />;
}
