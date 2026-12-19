import * as SecureStore from 'expo-secure-store';

const signupKey = 'pending_signup';
const lifetimeMs = 30 * 60 * 1000;
type PendingSignup = { email: string; password: string; expiresAt: number };

export async function savePendingSignup(email: string, password: string) {
  await SecureStore.setItemAsync(signupKey, JSON.stringify({ email, password, expiresAt: Date.now() + lifetimeMs }));
}

export async function clearPendingSignup() {
  await Promise.allSettled([
    SecureStore.deleteItemAsync(signupKey),
    SecureStore.deleteItemAsync('temp_signup_email'),
    SecureStore.deleteItemAsync('temp_signup_password'),
  ]);
}

export async function readPendingSignup(): Promise<PendingSignup | null> {
  const raw = await SecureStore.getItemAsync(signupKey);
  if (raw) {
    try {
      const data = JSON.parse(raw);
      if (typeof data?.email === 'string' && typeof data.password === 'string' && data.expiresAt > Date.now()) return data;
    } catch {
      // Discard unreadable records along with expired credentials.
    }
  }
  await clearPendingSignup();
  return null;
}
