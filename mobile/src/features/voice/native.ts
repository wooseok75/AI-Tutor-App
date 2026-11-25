import { AudioModule, RecordingPresets, setAudioModeAsync } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { MAX_SECONDS, type Capture } from './session';

const prefix = 'tutor-voice-';
const directory = () => new Directory(Paths.cache, Platform.OS === 'ios' ? 'ExpoAudio' : 'Audio');
// 강제 종료 후에는 이 앱의 질문 녹음만 다시 찾아 정리한다.
export function sweepRecordings() {
  const dir = directory();
  if (dir.exists) for (const entry of dir.list()) {
    if (entry instanceof File && entry.name.startsWith(prefix) && entry.name.endsWith('.m4a')) entry.delete();
  }
}
export function createCapture(signal: AbortSignal): Capture {
  const fileName = prefix + randomUUID();
  const preset = RecordingPresets.HIGH_QUALITY;
  const options = { ...preset, ...(Platform.OS === 'ios' ? preset.ios : preset.android),
    fileName, directory: 'cache' as const, bitRate: 64000, numberOfChannels: 1 };
  const recorder = new AudioModule.AudioRecorder(options);
  const file = new File(directory(), fileName + '.m4a');
  let prepared = false;
  return {
    async start() {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: false });
      if (signal.aborted) return;
      await recorder.prepareToRecordAsync();
      prepared = true;
      if (!signal.aborted) recorder.record({ forDuration: MAX_SECONDS - 0.1 });
    },
    async finish() {
      if (recorder.isRecording) await recorder.stop();
      prepared = false;
      if (!file.exists || file.size === 0 || file.size > 2 * 1024 * 1024) throw new Error('녹음 크기를 확인해 주세요. 최대 2 MiB예요.');
      return file.uri;
    },
    async dispose() {
      try { if (prepared) await recorder.stop(); } catch { /* 이미 OS가 중단했을 수 있다. */ }
      try { recorder.release(); } finally {
        try { if (file.exists) file.delete(); } finally { await setAudioModeAsync({ allowsRecording: false }); }
      }
    },
  };
}
