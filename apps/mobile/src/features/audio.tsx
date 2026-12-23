import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Platform } from 'react-native';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { bytesToBase64, fetchAudioBytes } from '@/api/audio';
import { apiRequest } from '@/api/client';
import { useLearning } from './learning';

export type AudioVoice = 'female' | 'male';
export type AudioPhase = 'idle' | 'loading' | 'playing';

type Audio = {
  playingText: string | null;
  phase: AudioPhase;
  error: string | null;
  play: (text: string, voice?: AudioVoice) => Promise<boolean>;
  stop: () => void;
  clearError: () => void;
};

const AudioContext = createContext<Audio | null>(null);

export function AudioProvider({ children }: PropsWithChildren) {
  const { audioIndex } = useLearning();
  const player = useAudioPlayer(null, { downloadFirst: true, updateInterval: 100 });
  const playback = useAudioPlayerStatus(player);
  const browserAudio = useRef<HTMLAudioElement | null>(null);
  const [playingText, setPlayingText] = useState<string | null>(null);
  const [phase, setPhase] = useState<AudioPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  useEffect(() => {
    if (Platform.OS !== 'web') void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'duckOthers' });
    return () => {
      request.current += 1;
      browserAudio.current?.pause();
      browserAudio.current?.removeAttribute('src');
    };
  }, []);

  const stop = useCallback(() => {
    request.current += 1;
    browserAudio.current?.pause();
    try {
      player.pause();
    } catch {
      // 播放器尚未加载时忽略。
    }
    setPlayingText(null);
    setPhase('idle');
  }, [player]);

  const play = useCallback(
    async (text: string, voice: AudioVoice = 'female') => {
      const voices = audioIndex?.[text];
      const path = voices?.[voice] ?? voices?.female ?? voices?.male;
      if (!path) {
        setError('这段发音还没有准备好，请试试其他词条');
        return false;
      }
      const current = ++request.current;
      setPlayingText(text);
      setPhase('loading');
      setError(null);
      try {
        const bytes = await fetchAudioBytes(path, (requestPath, init, options) => apiRequest<Response>(requestPath, init, options));
        if (current !== request.current) return false;
        const uri = `data:audio/mpeg;base64,${bytesToBase64(bytes)}`;
        if (Platform.OS === 'web') {
          browserAudio.current?.pause();
          const element = new Audio(uri);
          browserAudio.current = element;
          await element.play();
          element.addEventListener('ended', () => {
            if (current !== request.current) return;
            setPlayingText(null);
            setPhase('idle');
          }, { once: true });
        } else {
          await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
          player.replace({ uri });
          player.play();
        }
        if (current !== request.current) return false;
        setPhase('playing');
        return true;
      } catch {
        if (current !== request.current) return false;
        setPlayingText(null);
        setPhase('idle');
        setError('发音没能播放，请检查网络并再点一次');
        return false;
      }
    },
    [audioIndex, player],
  );

  useEffect(() => {
    if (playback.error) {
      setPlayingText(null);
      setPhase('idle');
      setError('发音加载失败，请再点一次');
      return;
    }
    if (playback.didJustFinish) {
      setPlayingText(null);
      setPhase('idle');
    }
  }, [playback.didJustFinish, playback.error]);

  return (
    <AudioContext.Provider value={{ playingText, phase, error, play, stop, clearError: () => setError(null) }}>
      {children}
    </AudioContext.Provider>
  );
}

export function useAudio() {
  const audio = useContext(AudioContext);
  if (!audio) throw new Error('useAudio 必须在 AudioProvider 内使用');
  return audio;
}
