import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import {
  CHARACTERS,
  CHARACTER_ORDER,
  DIFFICULTY_ORDER,
  DIFFICULTY_PROFILES,
} from '../game/constants';
import type { CharacterId, DifficultyMode } from '../game/types';
import { CharacterPortrait } from './CharacterPortrait';

interface Props {
  selectedCharacter: CharacterId;
  opponentCharacter: CharacterId;
  difficulty: DifficultyMode;
  bestScore: number;
  onSelectCharacter: (id: CharacterId) => void;
  onSelectOpponent: (id: CharacterId) => void;
  onSelectDifficulty: (mode: DifficultyMode) => void;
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
    <div className="flex items-center gap-1.5 text-[9.5px] font-mono-tabular">
      <span className="text-slate-400 w-6 shrink-0">{label}</span>
      <div className="flex items-center gap-0.5 flex-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            className="h-1 flex-1 rounded-[1px]"
            style={{
              backgroundColor: n <= value ? color : 'rgba(255,255,255,0.12)',
            }}
          />
        ))}
      </div>
    </div>
  );
}

function FighterSelectorCard({
  roleLabel,
  roleTone,
  selectedId,
  dropdownOpen,
  onToggleDropdown,
  onCloseDropdown,
  onSelect,
  testAttr,
}: {
  roleLabel: string;
  roleTone: 'p1' | 'cpu';
  selectedId: CharacterId;
  dropdownOpen: boolean;
  onToggleDropdown: () => void;
  onCloseDropdown: () => void;
  onSelect: (id: CharacterId) => void;
  testAttr: 'player' | 'opponent';
}) {
  const chosen = CHARACTERS[selectedId];
  const currentIdx = CHARACTER_ORDER.indexOf(selectedId);

  const cycle = (delta: -1 | 1) => {
    const nextIdx = (currentIdx + delta + CHARACTER_ORDER.length) % CHARACTER_ORDER.length;
    onSelect(CHARACTER_ORDER[nextIdx]);
  };

  const borderClass =
    roleTone === 'p1' ? 'border-amber-400/80' : 'border-rose-400/75';
  const kickerColor = roleTone === 'p1' ? 'text-amber-300' : 'text-rose-300';

  return (
    <div className="relative w-[240px] sm:w-[272px] lg:w-[328px] shrink-0">
      {dropdownOpen && (
        <div
          role="listbox"
          aria-label={`${roleLabel} fighter list`}
          className="absolute bottom-full left-0 right-0 mb-2 max-h-[44vh] overflow-y-auto bg-[#070b10]/96 border border-white/20 rounded-md p-1.5 shadow-2xl flex flex-col gap-1 z-30"
        >
          {CHARACTER_ORDER.map((id) => {
            const char = CHARACTERS[id];
            const isSelected = id === selectedId;
            return (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onSelect(id);
                  onCloseDropdown();
                }}
                className={`flex items-center gap-2.5 p-1.5 rounded text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#13201d] border border-amber-400 text-white'
                    : 'bg-[#0c1317] border border-transparent text-slate-300 hover:bg-[#121d22]'
                }`}
              >
                <CharacterPortrait charId={id} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="font-pixel text-[11px] text-white truncate">
                    {char.name}
                  </div>
                  <div
                    className="text-[10px] font-semibold truncate"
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

      <div
        className={`flex items-stretch bg-[#070b10]/94 border ${borderClass} rounded-md shadow-2xl overflow-hidden`}
      >
        <button
          type="button"
          data-char-dropdown={testAttr}
          aria-label={`Choose ${roleLabel} fighter: ${chosen.name}`}
          aria-expanded={dropdownOpen}
          aria-haspopup="listbox"
          onClick={onToggleDropdown}
          className="flex-1 flex items-center gap-2.5 p-2 sm:p-2.5 text-left hover:bg-[#0f191d] transition-colors cursor-pointer min-w-0"
        >
          <CharacterPortrait charId={selectedId} size={44} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className={`font-mono-tabular text-[9.5px] font-bold tracking-wider uppercase ${kickerColor}`}>
                {roleLabel}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-300 shrink-0 transition-transform ${
                  dropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
            <div className="font-pixel text-xs sm:text-sm text-white truncate mt-0.5">
              {chosen.name}
            </div>
            <div
              className="text-[9.5px] sm:text-[10px] font-semibold truncate"
              style={{ color: chosen.accentHex }}
            >
              {chosen.superName}
            </div>
            <div className="mt-1.5 flex flex-col gap-0.5">
              <StatBar label="SPD" value={chosen.speedRating} color="#38bdf8" />
              <StatBar label="ATK" value={chosen.powerRating} color="#facc15" />
              <StatBar label="DEF" value={chosen.defenseRating} color="#4ade80" />
            </div>
          </div>
        </button>

        <div className="flex flex-col border-l border-white/15 w-8 sm:w-9 shrink-0 bg-[#0b1216]">
          <button
            type="button"
            data-char-prev={testAttr}
            aria-label={`Previous ${roleLabel} fighter`}
            onClick={() => cycle(-1)}
            className="flex-1 flex items-center justify-center text-slate-200 hover:text-amber-300 hover:bg-[#142026] border-b border-white/15 transition-colors cursor-pointer"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-char-next={testAttr}
            aria-label={`Next ${roleLabel} fighter`}
            onClick={() => cycle(1)}
            className="flex-1 flex items-center justify-center text-slate-200 hover:text-amber-300 hover:bg-[#142026] transition-colors cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function TitleScreen({
  selectedCharacter,
  opponentCharacter,
  difficulty,
  bestScore,
  onSelectCharacter,
  onSelectOpponent,
  onSelectDifficulty,
  onStart,
}: Props) {
  const [openMenu, setOpenMenu] = useState<'player' | 'opponent' | null>(null);
  const diffProfile = DIFFICULTY_PROFILES[difficulty];

  const handleSwap = () => {
    const prevP1 = selectedCharacter;
    const prevCpu = opponentCharacter;
    onSelectCharacter(prevCpu);
    onSelectOpponent(prevP1);
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5 lg:p-6 pointer-events-none">
      {/* Compact Top-Left Header clear of P1 Idle Pose */}
      <div className="pointer-events-auto max-w-xs sm:max-w-md">
        <div className="text-[10px] font-mono-tabular uppercase tracking-[0.22em] text-amber-300/90 mb-0.5 drop-shadow-[0_2px_0_#05070c]">
          Jungle Highway · Best of 3 VS
        </div>
        <h1 className="font-pixel text-2xl sm:text-3xl md:text-4xl text-white leading-[1.08] tracking-wide drop-shadow-[0_3px_0_#05070c]">
          KHUB <span className="text-amber-300">FIGHT</span>
        </h1>
        {bestScore > 0 && (
          <div className="mt-1 text-[11px] font-mono-tabular font-semibold tracking-wider text-slate-200 drop-shadow-[0_2px_0_#05070c]">
            BEST SCORE <span className="text-amber-300">{bestScore}</span>
          </div>
        )}
      </div>

      {/* Pixelated VS Emblem Centered on the Lightning Split Line */}
      <button
        type="button"
        data-swap-fighters="true"
        aria-label="Swap You (P1) and Opponent (CPU) fighters"
        title="Click to swap P1 & CPU fighters"
        onClick={handleSwap}
        className="pointer-events-auto fixed left-1/2 top-[47%] -translate-x-1/2 -translate-y-1/2 z-30 group cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
      >
        <div className="relative px-3.5 py-2 sm:px-5 sm:py-2.5 bg-[#070b10]/95 border-2 border-amber-300 shadow-[0_0_24px_rgba(250,204,21,0.45),4px_4px_0_#05070c] group-hover:scale-105 group-hover:border-white transition-transform">
          <div className="font-pixel text-2xl sm:text-3xl md:text-4xl font-bold tracking-wider leading-none select-none drop-shadow-[0_3px_0_#05070c]">
            <span className="text-amber-300">V</span>
            <span className="text-rose-400">S</span>
          </div>
          <div className="mt-1 text-[8px] sm:text-[9px] font-mono-tabular tracking-[0.2em] text-slate-300 uppercase">
            SWAP
          </div>
        </div>
      </button>

      {/* Bottom Row: Bottom-Left P1 Card | Bottom-Center Difficulty + START | Bottom-Right CPU Card */}
      <div className="w-full flex items-end justify-between gap-2 sm:gap-4 pointer-events-auto">
        <FighterSelectorCard
          roleLabel="You (P1)"
          roleTone="p1"
          selectedId={selectedCharacter}
          dropdownOpen={openMenu === 'player'}
          onToggleDropdown={() => setOpenMenu((m) => (m === 'player' ? null : 'player'))}
          onCloseDropdown={() => setOpenMenu(null)}
          onSelect={onSelectCharacter}
          testAttr="player"
        />

        {/* Bottom-Center Bridge Bar */}
        <div className="flex-1 max-w-[340px] min-w-[205px] bg-[#070b10]/94 border border-white/15 rounded-md p-2 flex flex-col gap-1.5 shadow-2xl">
          <div
            className="grid grid-cols-3 gap-1"
            role="group"
            aria-label="CPU difficulty"
            title={diffProfile.summary}
          >
            {DIFFICULTY_ORDER.map((mode) => {
              const active = difficulty === mode;
              const prof = DIFFICULTY_PROFILES[mode];
              return (
                <button
                  key={mode}
                  type="button"
                  data-difficulty={mode}
                  aria-pressed={active}
                  onClick={() => onSelectDifficulty(mode)}
                  className={`py-1 rounded text-[9px] sm:text-[10px] font-pixel tracking-wide transition-colors cursor-pointer whitespace-nowrap text-center ${
                    active
                      ? mode === 'hard'
                        ? 'bg-rose-500 text-white'
                        : mode === 'moderate'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-emerald-400 text-slate-950'
                      : 'text-slate-300 bg-white/5 hover:bg-white/10'
                  }`}
                >
                  {prof.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="w-full py-2 sm:py-2.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-pixel text-xs sm:text-sm font-bold tracking-widest transition-colors cursor-pointer shadow-lg focus-visible:outline-2 focus-visible:outline-white"
          >
            START FIGHT
          </button>

          <div className="hidden md:block text-[9.5px] font-mono-tabular text-center leading-tight tracking-wide text-slate-300">
            {diffProfile.summary}
          </div>
        </div>

        <FighterSelectorCard
          roleLabel="Opponent (CPU)"
          roleTone="cpu"
          selectedId={opponentCharacter}
          dropdownOpen={openMenu === 'opponent'}
          onToggleDropdown={() => setOpenMenu((m) => (m === 'opponent' ? null : 'opponent'))}
          onCloseDropdown={() => setOpenMenu(null)}
          onSelect={onSelectOpponent}
          testAttr="opponent"
        />
      </div>
    </div>
  );
}
