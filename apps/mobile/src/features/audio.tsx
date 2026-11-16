import { useAudioPlayer } from 'expo-audio';
import { createContext, type PropsWithChildren, useCallback, useContext, useState } from 'react';
import { API_BASE_URL, getAccessToken } from '@/api/client';
import { useLearning } from './learning';

export type AudioVoice = 'female' | 'male';

type Audio = {
  playingText: string | null;
  play: (text: string, voice?: AudioVoice) => boolean;
  stop: () => void;
};

const AudioContext = createContext<Audio | null>(null);

export function AudioProvider({ children }: PropsWithChildren) {
  const { audioIndex } = useLearning();
  // 全应用共用一个播放器，新的播放会替换上一个音源。
  const player = useAudioPlayer();
  const [playingText, setPlayingText] = useState<string | null>(null);

  const play = useCallback(
    (text: string, voice: AudioVoice = 'female') => {
      const voices = audioIndex?.[text];
      const path = voices?.[voice] ?? voices?.female ?? voices?.male;
      // 没有对应音频时静默失败，避免打断阅读。
      if (!path) return false;
      try {
        const uri = `${API_BASE_URL}${path}`;
        const token = getAccessToken();
        player.replace(token ? { uri, headers: { Authorization: `Bearer ${token}` } } : { uri });
        player.play();
        setPlayingText(text);
        return true;
      } catch {
        return false;
      }
    },
    [audioIndex, player],
  );

  const stop = useCallback(() => {
    try {
      player.pause();
    } catch {
      // 播放器尚未加载时忽略。
    }
    setPlayingText(null);
  }, [player]);

  return (
    <AudioContext.Provider value={{ playingText, play, stop }}>{children}</AudioContext.Provider>
  );
}

export function useAudio() {
  const audio = useContext(AudioContext);
  if (!audio) throw new Error('useAudio 必须在 AudioProvider 内使用');
  return audio;
}
