import { COLOR_HEX, COLOR_NAMES, COLOR_SHORT } from '../lib/r2Cases';

export function CubeBadge({ colorIndex, size = 'md' }: { colorIndex: number; size?: 'sm' | 'md' }) {
  const isYellow = colorIndex === 1;
  const dim = size === 'sm' ? 'w-5 h-5 text-[10px]' : 'w-6 h-6 text-[11px]';

  return (
    <span
      className={`${dim} inline-grid place-items-center rounded font-extrabold border border-black/20 shadow-[inset_0_2px_0_rgba(255,255,255,0.28)] select-none shrink-0 ${
        isYellow ? 'text-[#3b3000]' : 'text-white'
      }`}
      style={{ backgroundColor: COLOR_HEX[colorIndex] }}
      title={COLOR_NAMES[colorIndex]}
    >
      {COLOR_SHORT[colorIndex]}
    </span>
  );
}

export function ColorSwatch({ colorIndex }: { colorIndex: number }) {
  return (
    <span
      className="inline-block w-3 h-3 rounded-[3px] border border-black/15 shrink-0"
      style={{ backgroundColor: COLOR_HEX[colorIndex] }}
    />
  );
}
