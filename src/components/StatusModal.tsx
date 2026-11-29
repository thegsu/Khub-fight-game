import { CHARACTERS, DIFFICULTY_PROFILES } from '../game/constants';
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
  const pChar = CHARACTERS[hud.selectedCharacter];
  const oChar = CHARACTERS[hud.opponentCharacter];
  const diffLabel = DIFFICULTY_PROFILES[hud.difficulty].label;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isPaused ? 'Game Paused' : isVictory ? 'Match Victory' : 'Match Defeat'}
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="w-full max-w-md bg-[#0f1917] border border-white/20 rounded-lg p-6 shadow-2xl">
        <div className="text-xs font-mono-tabular uppercase tracking-wider text-amber-300 mb-1">
          {pChar.name} vs {oChar.name} · {diffLabel}
        </div>
        <h2 className="font-pixel text-xl text-white">
          {isPaused
            ? `Paused · Round ${hud.roundNumber}`
            : isVictory
            ? `${pChar.name} Wins!`
            : `${oChar.name} Wins`}
        </h2>

        <p className="text-sm text-slate-300 mt-2">
          {isPaused
            ? `Match score ${hud.playerWins} - ${hud.opponentWins}. Catch your breath before resuming the duel.`
            : isVictory
            ? hud.selectedCharacter === 'M'
              ? `“Bye bye!” Manu takes the Best-of-3 match (${hud.playerWins} - ${hud.opponentWins})—back to watching anime.`
              : `${pChar.name} defeated ${oChar.name} ${hud.playerWins} - ${hud.opponentWins} on ${diffLabel} difficulty.`
            : hud.selectedCharacter === 'M'
            ? `“Bye bye...” ${hud.defeatReason || `${oChar.name} took the match.`}`
            : hud.defeatReason || `${oChar.name} took the match.`}
        </p>

        {/* 3 Tabular Stat Tiles */}
        <div className="grid grid-cols-3 gap-2.5 mt-5">
          <div className="bg-[#162421] border border-white/10 rounded p-2.5">
            <div className="text-[10px] uppercase text-slate-400">Rounds</div>
            <div className="font-mono-tabular text-sm font-bold text-white mt-0.5">
              {hud.playerWins} - {hud.opponentWins}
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
              {isVictory ? 'Fight Again' : 'Rematch'}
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
            Fighter Select
          </button>
        </div>
      </div>
    </div>
  );
}
