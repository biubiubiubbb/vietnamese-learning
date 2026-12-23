import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, View } from 'react-native';
import { useAudio, type AudioVoice } from '@/features/audio';
import { colors } from '@/theme';

type Props = {
  compact?: boolean;
  text?: string;
  voice?: AudioVoice;
};

export function AudioButton({ compact = false, text, voice }: Props) {
  const { play, playingText, phase, stop } = useAudio();
  const active = Boolean(text) && playingText === text;
  const loading = active && phase === 'loading';
  const isPlaying = active && phase === 'playing';
  const [failed, setFailed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const animate = (toValue: number) => {
    Animated.spring(scale, { toValue, speed: 35, bounciness: 4, useNativeDriver: true }).start();
  };
  useEffect(() => {
    if (active) setFailed(false);
  }, [active]);

  const handlePress = async () => {
    if (!text) {
      setFailed(true);
      return;
    }
    if (active) {
      stop();
      return;
    }
    const ok = await play(text, voice);
    setFailed(!ok);
  };

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={loading ? '正在准备越南语发音' : isPlaying ? '停止越南语发音' : failed ? '重试越南语发音' : '播放越南语发音'}
        accessibilityState={{ selected: active, busy: loading }}
        onPressIn={() => animate(0.91)}
        onPressOut={() => animate(1)}
        onPress={() => void handlePress()}
        style={[styles.button, compact && styles.compact, isPlaying && styles.playing, failed && styles.failed]}
      >
        {loading ? <ActivityIndicator color="#FFFFFF" size="small" /> : (
          <Ionicons name={isPlaying ? 'pause' : failed ? 'refresh' : 'volume-high'} size={compact ? 17 : 21} color="#FFFFFF" />
        )}
        {!compact && !active && !failed && <View style={styles.dot} />}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2.5,
    borderColor: colors.ink,
    backgroundColor: colors.teal,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.ink,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
  },
  compact: { width: 40, height: 40, borderRadius: 20 },
  playing: { backgroundColor: colors.orangeDeep, borderColor: colors.ink },
  failed: { backgroundColor: colors.red },
  dot: { position: 'absolute', right: 8, top: 7, width: 6, height: 6, borderRadius: 3, backgroundColor: colors.yellow },
});
