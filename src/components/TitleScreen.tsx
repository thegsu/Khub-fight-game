import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { CHARACTERS, CHARACTER_ORDER } from '../game/constants';
import type { CharacterId } from '../game/types';
import { CharacterPortrait } from './CharacterPortrait';

interface Props {
  selectedCharacter: CharacterId;
  bestScore: number;
  onSelectCharacter: (id: CharacterId) => void;
  onStart: () => void;
}

function StatBar({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="flex items-center gap-2 text-[10px] font-mono-tabular">
      <span className="text-slate-400 w-6">{label}</span>
      <div className="flex items-center gap-0.5 flex-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            className="h-1.5 flex-1 rounded-[1px]"
            style={{
              backgroundColor: n <= value ? color : 'rgba(255,255,255,0.12)',
            }}
          />
        ))}
      </div>
    </div>
  );
}

export function TitleScreen({
  selectedCharacter,
  bestScore,
  onSelectCharacter,
  onStart,
}: Props) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const chosen = CHARACTERS[selectedCharacter];
  const currentIdx = CHARACTER_ORDER.indexOf(selectedCharacter);

  const cycleCharacter = (delta: -1 | 1) => {
    const nextIdx = (currentIdx + delta + CHARACTER_ORDER.length) % CHARACTER_ORDER.length;
    onSelectCharacter(CHARACTER_ORDER[nextIdx]);
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-4 md:p-8 pointer-events-none">
      {/* Movie-Poster Title Lockup */}
      <div className="pointer-events-auto max-w-lg">
        <div className="text-[11px] font-mono-tabular uppercase tracking-[0.26em] text-amber-300/85 mb-2">
          Chapter I · Jungle Highway
        </div>
        <h1 className="font-pixel text-2xl md:text-[34px] text-white leading-[1.16] tracking-wide drop-shadow-[0_3px_0_#070a0f]">
          WHAT SHOULD HAVE DONE{' '}
          <span className="text-amber-300">THAT NIGHT</span>
        </h1>
        {bestScore > 0 && (
          <div className="mt-2.5 text-xs font-mono-tabular font-semibold tracking-wider text-slate-300">
            BEST SCORE <span className="text-amber-300">{bestScore}</span>
          </div>
        )}
      </div>

      {/* Bottom Dock: Left Dropdown Character Selector + Subtle Right Key Hint */}
      <div className="flex items-end justify-between gap-4">
        <div className="pointer-events-auto w-full max-w-[292px] sm:max-w-[320px] flex flex-col gap-3">
          <div className="relative">
            {/* Expandable Dropdown Card List (opens upward cleanly) */}
            {dropdownOpen && (
              <div
                role="listbox"
                aria-label="Character selection list"
                className="absolute bottom-full left-0 right-0 mb-2 max-h-[54vh] overflow-y-auto bg-[#070b10]/96 border border-white/20 rounded-md p-1.5 shadow-2xl flex flex-col gap-1"
              >
                {CHARACTER_ORDER.map((id) => {
                  const char = CHARACTERS[id];
                  const isSelected = id === selectedCharacter;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelectCharacter(id);
                        setDropdownOpen(false);
                      }}
                      className={`flex items-center gap-3 p-2 rounded text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#13201d] border border-amber-400 text-white'
                          : 'bg-[#0c1317] border border-transparent text-slate-300 hover:bg-[#121d22]'
                      }`}
                    >
                      <CharacterPortrait charId={id} size={38} />
                      <div className="min-w-0 flex-1">
                        <div className="font-pixel text-xs text-white truncate">
                          {char.name}
                        </div>
                        <div
                          className="text-[10.5px] font-semibold truncate"
                          style={{ color: char.accentHex }}
                        >
                          {char.superName}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Selected Character Card with Dropdown Toggle & Upper/Down Arrows */}
            <div className="flex items-stretch bg-[#070b10]/94 border border-amber-400/75 rounded-md shadow-2xl overflow-hidden">
              <button
                type="button"
                data-char-dropdown="true"
                aria-expanded={dropdownOpen}
                aria-haspopup="listbox"
                onClick={() => setDropdownOpen((v) => !v)}
                className="flex-1 flex items-center gap-3 p-3 text-left hover:bg-[#0f191d] transition-colors cursor-pointer min-w-0"
              >
                <CharacterPortrait charId={selectedCharacter} size={54} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-pixel text-sm text-white truncate">
                      {chosen.name}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-amber-300 shrink-0 transition-transform ${
                        dropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                  <div
                    className="text-[11px] font-semibold truncate mt-0.5"
                    style={{ color: chosen.accentHex }}
                  >
                    {chosen.superName}
                  </div>
                  <div className="mt-2 flex flex-col gap-1">
                    <StatBar label="SPD" value={chosen.speedRating} color="#38bdf8" />
                    <StatBar label="ATK" value={chosen.powerRating} color="#facc15" />
                    <StatBar label="DEF" value={chosen.defenseRating} color="#4ade80" />
                  </div>
                </div>
              </button>

              {/* Upper & Down Arrow Controls */}
              <div className="flex flex-col border-l border-white/15 w-11 shrink-0 bg-[#0b1216]">
                <button
                  type="button"
                  data-char-prev="true"
                  aria-label="Previous character"
                  onClick={() => cycleCharacter(-1)}
                  className="flex-1 flex items-center justify-center text-slate-200 hover:text-amber-300 hover:bg-[#142026] border-b border-white/15 transition-colors cursor-pointer"
                >
                  <ChevronUp className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  data-char-next="true"
                  aria-label="Next character"
                  onClick={() => cycleCharacter(1)}
                  className="flex-1 flex items-center justify-center text-slate-200 hover:text-amber-300 hover:bg-[#142026] transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="w-full py-3 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-pixel text-base font-bold tracking-widest transition-colors cursor-pointer shadow-xl focus-visible:outline-2 focus-visible:outline-white"
          >
            START
          </button>
        </div>

        <div className="hidden md:block text-[10.5px] font-mono-tabular tracking-[0.18em] text-slate-300/70">
          ↑↓ SELECT · ENTER START
        </div>
      </div>
    </div>
  );
}
