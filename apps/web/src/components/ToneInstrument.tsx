import { useEffect, useRef, useState } from 'react';
import { speak, stopSpeaking } from '../lib/speech';
import { TONES } from '../content/pronunciation';
import Icon from './Icons';

/** 六个声调像琴键一样可直接试听；再次点击可停止，点击空白处不打断阅读。 */
export default function ToneInstrument({ compact = false }: { compact?: boolean }) {
  const [playing, setPlaying] = useState<number | null>(null);
  const token = useRef(0);

  const play = async (index: number, text: string) => {
    if (playing === index) {
      token.current += 1;
      stopSpeaking();
      setPlaying(null);
      return;
    }
    const id = ++token.current;
    setPlaying(index);
    await speak(text, 0.7);
    if (token.current === id) setPlaying(null);
  };

  useEffect(() => () => {
    token.current += 1;
    stopSpeaking();
  }, []);

  return (
    <div className={`tone-instrument${compact ? ' tone-compact' : ''}`}>
      {TONES.map((tone, index) => (
        <button
          type="button"
          key={tone.name}
          className={`tone-key${playing === index ? ' is-playing' : ''}`}
          aria-label={`${playing === index ? '停止' : '朗读'}${tone.name} ${tone.example.vi}`}
          aria-pressed={playing === index}
          onClick={() => { void play(index, tone.example.vi); }}
        >
          <svg viewBox="0 0 70 54" aria-hidden="true">
            <path className="tone-guide" d="M2 27h66" />
            <path className="tone-contour" d={tone.contour} />
          </svg>
          <span className="vi tone-word">{tone.example.vi}</span>
          <span className="tone-name">{tone.name.split(' ')[1]}</span>
          <span className="tone-play" aria-hidden="true">
            <Icon name={playing === index ? 'pause' : 'play'} size={11} />
          </span>
        </button>
      ))}
    </div>
  );
}
