import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAudio, type AudioVoice } from '@/features/audio';
import { colors } from '@/theme';

type Props = {
  compact?: boolean;
  /** 要播放的越南语文本；缺省时按钮仍可点击，但不会播放。 */
  text?: string;
  voice?: AudioVoice;
};

export function AudioButton({ compact = false, text, voice }: Props) {
  const { play, playingText, stop } = useAudio();
  const isPlaying = Boolean(text) && playingText === text;

  const handlePress = () => {
    if (!text) return;
    if (isPlaying) {
      stop();
      return;
    }
    play(text, voice);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="播放越南语发音"
      accessibilityState={{ selected: isPlaying }}
      onPress={handlePress}
      style={[styles.button, compact && styles.compact, isPlaying && styles.playing]}
    >
      <Ionicons name={isPlaying ? 'pause' : 'volume-high'} size={compact ? 17 : 21} color="#FFFFFF" />
      {!compact && !isPlaying && <View style={styles.dot} />}
    </Pressable>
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
  compact: { width: 38, height: 38, borderRadius: 19 },
  playing: { backgroundColor: colors.orangeDeep, borderColor: colors.ink },
  dot: { position: 'absolute', right: 8, top: 7, width: 6, height: 6, borderRadius: 3, backgroundColor: colors.yellow },
});
