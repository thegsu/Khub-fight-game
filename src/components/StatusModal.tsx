import { CHARACTERS } from '../game/constants';
import type { HudSnapshot } from '../game/types';

interface Props {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
}

export function StatusModal({ hud, onResume, onRestart, onReturnTitle }: Props) {
  if (hud.gameState !== 'paused' && hud.gameState !== 'gameover') {
    return null;
  }

  const isPaused = hud.gameState === 'paused';
  const isVictory = hud.gameState === 'gameover' && hud.outcome === 'victory';
  const char = CHARACTERS[hud.selectedCharacter];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isPaused ? 'Game Paused' : isVictory ? 'Victory' : 'Defeat'}
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="w-full max-w-md bg-[#0f1917] border border-white/20 rounded-lg p-6 shadow-2xl">
        <div className="text-xs font-mono-tabular uppercase tracking-wider text-amber-300 mb-1">
          What Should Have Done That Night · {char.name}
        </div>
        <h2 className="font-pixel text-xl text-white">
          {isPaused ? 'Paused' : isVictory ? 'Ambush Crushed!' : 'Knocked Out'}
        </h2>

        <p className="text-sm text-slate-300 mt-2">
          {isPaused
            ? 'Take a breather or review your fighter’s Super before jumping back into the brawl.'
            : isVictory
            ? hud.selectedCharacter === 'M'
              ? '“Bye bye!” Both jungle raiders are down—time to get back to watching anime.'
              : 'Both jungle raiders are down for the count. The road is yours.'
            : hud.selectedCharacter === 'M'
            ? `“Bye bye...” ${hud.defeatReason || 'The jungle raiders overwhelmed you.'}`
            : hud.defeatReason || 'The jungle raiders overwhelmed you.'}
        </p>

        {/* 3 Tabular Stat Tiles */}
        <div className="grid grid-cols-3 gap-2.5 mt-5">
          <div className="bg-[#162421] border border-white/10 rounded p-2.5">
            <div className="text-[10px] uppercase text-slate-400">Damage Dealt</div>
            <div className="font-mono-tabular text-sm font-bold text-white mt-0.5">
              {hud.totalDamageDealt}
            </div>
          </div>
          <div className="bg-[#162421] border border-white/10 rounded p-2.5">
            <div className="text-[10px] uppercase text-slate-400">Max Combo</div>
            <div className="font-mono-tabular text-sm font-bold text-white mt-0.5">
              {hud.maxCombo} Hits
            </div>
          </div>
          <div className="bg-[#162421] border border-white/10 rounded p-2.5">
            <div className="text-[10px] uppercase text-slate-400">
              {isPaused ? 'Time Left' : 'Score / Best'}
            </div>
            <div className="font-mono-tabular text-sm font-bold text-amber-300 mt-0.5">
              {isPaused ? `${hud.matchTimerSec}s` : `${hud.score} / ${hud.bestScore}`}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          {isPaused ? (
            <button
              type="button"
              onClick={onResume}
              className="flex-1 px-4 py-2.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-pixel text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Resume
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="flex-1 px-4 py-2.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-pixel text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              {isVictory ? 'Fight Again' : 'Try Again'}
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={onRestart}
              className="px-4 py-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Restart
            </button>
          )}

          <button
            type="button"
            onClick={onReturnTitle}
            className="px-4 py-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            Character Menu
          </button>
        </div>
      </div>
    </div>
  );
}
