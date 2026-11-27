import type { CharacterId } from '../game/types';

interface Props {
  charId: CharacterId;
  size?: number;
}

export function CharacterPortrait({ charId, size = 44 }: Props) {
  return (
    <div
      style={{ width: size, height: size }}
      aria-hidden="true"
      className="relative shrink-0 rounded bg-[#10182b] border border-white/15 overflow-hidden"
    >
      <img
        src={`/assets/sprites/char_${charId}.png`}
        alt=""
        draggable={false}
        className="pixel-canvas absolute left-1/2 -translate-x-1/2 top-[2px] h-[225%] w-auto max-w-none pointer-events-none"
      />
    </div>
  );
}
