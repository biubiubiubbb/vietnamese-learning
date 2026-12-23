import type { CSSProperties } from 'react';

export type IconName =
  | 'home' | 'map' | 'sound' | 'book' | 'practice' | 'review' | 'chart'
  | 'arrow' | 'back' | 'check' | 'close' | 'play' | 'pause' | 'spark'
  | 'search' | 'filter' | 'user' | 'more' | 'headphones' | 'mic' | 'eye'
  | 'eye-off' | 'shuffle' | 'repeat' | 'keyboard' | 'volume'
  | 'history' | 'clipboard' | 'copy' | 'eraser' | 'trash';

const PATHS: Record<IconName, string> = {
  home: 'M3 10.5 12 3l9 7.5M5.5 9.5V21h13V9.5M9 21v-7h6v7',
  map: 'm3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15',
  sound: 'M4 10v4h4l5 4V6L8 10H4Zm12-1a4.2 4.2 0 0 1 0 6m2-8a7.5 7.5 0 0 1 0 10',
  book: 'M12 5v15M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2V4Z',
  practice: 'm14 3 7 7-11 11H3v-7L14 3Zm-8 12 4 4m4-12 3 3',
  review: 'M4 10a8 8 0 1 1 1 7M4 4v6h6m2-1v5l3 2',
  chart: 'M4 20V10m6 10V4m6 16v-7m5 7H2',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  back: 'M20 12H5m6-6-6 6 6 6',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M6 18 18 6',
  play: 'm8 5 11 7-11 7V5Z',
  pause: 'M8 5v14m8-14v14',
  spark: 'm12 2 2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4L12 2Z',
  search: 'm20 20-4.2-4.2M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z',
  filter: 'M3 5h18M6 12h12m-8 7h4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9c0-4 3-6 8-6s8 2 8 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  headphones: 'M4 14v-3a8 8 0 0 1 16 0v3M4 12H2v7h5v-7H4Zm16 0h2v7h-5v-7h3Z',
  mic: 'M12 15a4 4 0 0 0 4-4V6a4 4 0 0 0-8 0v5a4 4 0 0 0 4 4Zm-7-4a7 7 0 0 0 14 0m-7 7v4m-4 0h8',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  'eye-off': 'm3 3 18 18M10 5.2 12 5c6.5 0 10 7 10 7a20 20 0 0 1-3 3.6M6.3 6.4C3.4 8.4 2 12 2 12s3.5 7 10 7a12 12 0 0 0 4-.7M10 10a3 3 0 0 0 4 4',
  shuffle: 'm17 3 4 4-4 4m0 2 4 4-4 4M3 7h3c5 0 7 10 12 10h3M3 17h3c2.4 0 4-2.4 5.5-5M14 7h7',
  repeat: 'm17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3',
  keyboard: 'M3 5h18v14H3V5Zm4 4h.01M11 9h.01M15 9h.01M7 13h.01M11 13h.01M15 13h.01M7 16h10',
  volume: 'M3 9h4l5-4v14l-5-4H3V9Zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  history: 'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-4v6l4 2',
  clipboard: 'M9 5H5v16h14V5h-4M9 3h6v4H9V3Z',
  copy: 'M8 8h13v13H8V8ZM5 16H3V3h13v2',
  eraser: 'm15 4 5 5L10 19H5l-2-2L15 4ZM9 19l-6-6m7-7 8 8',
  trash: 'M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7m4 4v6m4-6v6',
};

export default function Icon({ name, size = 20, className, style }: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
