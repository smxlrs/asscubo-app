import React, { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export function RegisteredUserAvatar({ uri, color, size }: { uri: string | null; color: string; size: number }) {
  const [failed, setFailed] = useState(false);
  if (!uri || failed) return <MaterialCommunityIcons name="account" size={size} color={color} />;
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} />;
}
