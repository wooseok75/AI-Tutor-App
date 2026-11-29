import type { useVoice as useNativeVoice } from './useVoice';

export const useVoice: typeof useNativeVoice = () => ({
  stage: 'idle', seconds: 0, notice: '',
  start: async () => {}, stop: () => {}, cancel: () => {},
});
