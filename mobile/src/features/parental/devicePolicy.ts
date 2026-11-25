import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { createPolicy } from './policy';

const key = 'ai-tutor.parental.v1';
export const devicePolicy = createPolicy({
  read: () => SecureStore.getItemAsync(key),
  write: value => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
}, () => getRandomBytes(16));
