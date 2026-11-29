import { CHARACTERS, DIFFICULTY_PROFILES } from '../game/constants';
import type { HudSnapshot } from '../game/types';
import { CharacterPortrait } from './CharacterPortrait';
import { FullscreenButton } from './FullscreenButton';

interface Props {
  hud: HudSnapshot;
  touchMode: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onTriggerSuper: () => void;
}

function RoundPips({ wins, total, alignRight = false }: { wins: number; total: number; alignRight?: boolean }) {
  return (
    <div
      className={`flex items-center gap-1 ${alignRight ? 'justify-end' : ''}`}
      aria-label={`${wins} of ${total} rounds won`}
    >
      {Array.from({ length: total }).map((_, idx) => (
        <span
          key={idx}
          className={`w-2.5 h-2.5 rounded-xs border ${
            idx < wins
              ? 'bg-amber-400 border-amber-200 shadow-[0_0_6px_rgba(250,204,21,0.55)]'
              : 'bg-[#101918] border-white/25'
          }`}
        />
      ))}
    </div>
  );
}

export function GameHud({
  hud,
  touchMode,
  onToggleMute,
  onPause,
  onRestart,
  onTriggerSuper,
}: Props) {
  const pChar = CHARACTERS[hud.selectedCharacter];
  const oChar = CHARACTERS[hud.opponentCharacter];
  const diffLabel = DIFFICULTY_PROFILES[hud.difficulty].label;

  const pHpPct = Math.max(0, Math.min(100, (hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100));
  const pTrailPct = Math.max(
    pHpPct,
    Math.min(100, (hud.playerTrailingHp / Math.max(1, hud.playerMaxHp)) * 100)
  );

  const oHpPct = Math.max(0, Math.min(100, (hud.opponentHp / Math.max(1, hud.opponentMaxHp)) * 100));
  const oTrailPct = Math.max(
    oHpPct,
    Math.min(100, (hud.opponentTrailingHp / Math.max(1, hud.opponentMaxHp)) * 100)
  );

  const pSuperPct = Math.max(0, Math.min(100, hud.playerSuperMeter));
  const oSuperPct = Math.max(0, Math.min(100, hud.opponentSuperMeter));

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 md:p-4">
      {/* Top Symmetrical Street Fighter Arcade Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex-1 grid grid-cols-[1fr_auto_1fr] items-start gap-2.5 md:gap-3">
          {/* Player 1 Vitality + Guard + Super Meter + Round Wins */}
          <div
            className={`bg-[#0b1312]/90 border rounded-md p-2 flex items-center gap-2.5 max-w-[380px] transition-colors ${
              hud.selectedCharacter === 'M' && hud.playerSuperActiveName
                ? 'border-purple-400/80 shadow-[0_0_16px_rgba(168,85,247,0.35)]'
                : 'border-white/15'
            }`}
          >
            <CharacterPortrait charId={hud.selectedCharacter} size={40} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 text-[11px] font-pixel text-white">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate">{pChar.name}</span>
                  <RoundPips wins={hud.playerWins} total={hud.roundWinsNeeded} />
                </div>
                <span className="font-mono-tabular text-emerald-300 shrink-0">
                  {hud.playerHp}/{hud.playerMaxHp}
                </span>
              </div>

              {/* HP Bar with trailing damage */}
              <div className="relative w-full h-2.5 bg-slate-800 rounded-sm overflow-hidden mt-1">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-300/80 transition-all duration-150"
                  style={{ width: `${pTrailPct}%` }}
                />
                <div
                  className={`relative h-full transition-all duration-75 ${
                    pHpPct < 30 ? 'bg-red-500' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${pHpPct}%` }}
                />
              </div>

              {/* Guard & Super Meter row */}
              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
                <span className="text-sky-300 shrink-0">GUARD {hud.playerGuard}%</span>
                <span
                  className={`truncate ${
                    hud.playerSuperActiveName
                      ? 'text-purple-300 font-bold'
                      : hud.playerSuperReady
                      ? 'text-amber-300 font-bold'
                      : 'text-slate-300'
                  }`}
                >
                  {hud.playerSuperActiveName
                    ? hud.playerSuperActiveName
                    : hud.playerSuperReady
                    ? `${hud.playerSuperName} READY`
                    : `SUPER ${pSuperPct}%`}
                </span>
              </div>
              <div className="mt-0.5 h-1 w-full bg-slate-800 rounded-xs overflow-hidden">
                <div
                  className="h-full transition-all duration-100"
                  style={{
                    width: `${hud.playerSuperActiveName ? 100 : pSuperPct}%`,
                    backgroundColor:
                      hud.selectedCharacter === 'M' && hud.playerSuperActiveName
                        ? '#c084fc'
                        : pChar.accentHex,
                  }}
                />
              </div>
            </div>
          </div>

          {/* Center Round + Match Clock + Combo Counter */}
          <div className="flex flex-col items-center shrink-0">
            <div className="bg-[#0b1312]/92 border-2 border-amber-400/50 rounded-md px-3 py-1 text-center shadow-lg">
              <div className="text-[9px] font-mono-tabular uppercase tracking-[0.2em] text-slate-300 leading-none mb-0.5">
                {hud.roundNumber >= 3 ? 'FINAL RD' : `ROUND ${hud.roundNumber}`}
              </div>
              <div className="font-pixel text-lg md:text-xl text-amber-300 leading-none">
                {String(hud.matchTimerSec).padStart(2, '0')}
              </div>
            </div>
            {hud.comboCount >= 2 && (
              <div className="mt-1.5 font-pixel text-xs md:text-sm text-amber-300 drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)] whitespace-nowrap">
                {hud.comboCount} HIT COMBO!
              </div>
            )}
            {hud.lastCallout && (
              <div className="mt-0.5 font-pixel text-[11px] text-cyan-300 drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)] whitespace-nowrap">
                {hud.lastCallout}
              </div>
            )}
          </div>

          {/* Opponent (CPU) Vitality + Guard + Super Meter + Round Wins */}
          <div className="flex justify-end">
            <div
              className={`w-full max-w-[380px] bg-[#0b1312]/90 border rounded-md p-2 flex items-center gap-2.5 transition-colors ${
                hud.opponentCharacter === 'M' && hud.opponentSuperActiveName
                  ? 'border-purple-400/80 shadow-[0_0_16px_rgba(168,85,247,0.35)]'
                  : 'border-white/15'
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[11px] font-pixel text-white">
                  <span className="font-mono-tabular text-rose-300 shrink-0">
                    {hud.opponentHp <= 0 ? 'K.O.' : `${hud.opponentHp}/${hud.opponentMaxHp}`}
                  </span>
                  <div className="flex items-center gap-2 min-w-0">
                    <RoundPips wins={hud.opponentWins} total={hud.roundWinsNeeded} alignRight />
                    <span className="truncate">{oChar.name}</span>
                  </div>
                </div>

                {/* Mirrored HP Bar draining toward center */}
                <div className="relative w-full h-2.5 bg-slate-800 rounded-sm overflow-hidden mt-1">
                  <div
                    className="absolute inset-y-0 right-0 bg-amber-300/80 transition-all duration-150"
                    style={{ width: `${oTrailPct}%` }}
                  />
                  <div
                    className="absolute inset-y-0 right-0 bg-rose-500 transition-all duration-75"
                    style={{ width: `${oHpPct}%` }}
                  />
                </div>

                <div className="mt-1 flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
                  <span
                    className={`truncate ${
                      hud.opponentSuperActiveName
                        ? 'text-purple-300 font-bold'
                        : oSuperPct >= 100
                        ? 'text-rose-300 font-bold'
                        : 'text-slate-300'
                    }`}
                  >
                    {hud.opponentSuperActiveName
                      ? hud.opponentSuperActiveName
                      : oSuperPct >= 100
                      ? 'CPU SUPER READY'
                      : `SUPER ${oSuperPct}%`}
                  </span>
                  <span className="text-slate-300 shrink-0">
                    CPU · {diffLabel} · {hud.opponentGuard}%
                  </span>
                </div>
                <div className="mt-0.5 h-1 w-full bg-slate-800 rounded-xs overflow-hidden flex justify-end">
                  <div
                    className="h-full transition-all duration-100"
                    style={{
                      width: `${hud.opponentSuperActiveName ? 100 : oSuperPct}%`,
                      backgroundColor:
                        hud.opponentCharacter === 'M' && hud.opponentSuperActiveName
                          ? '#c084fc'
                          : '#f43f5e',
                    }}
                  />
                </div>
              </div>
              <CharacterPortrait charId={hud.opponentCharacter} size={40} />
            </div>
          </div>
        </div>

        {/* Top-Right Utility Controls */}
        <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
          <FullscreenButton className="w-9 h-9 bg-[#0b1312]/88 hover:bg-[#1a2926]" />

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            title="Mute [M]"
            className="w-9 h-9 flex items-center justify-center rounded bg-[#0b1312]/88 border border-white/15 text-slate-200 hover:bg-[#1a2926] cursor-pointer"
          >
            {hud.muted ? (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              </svg>
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game"
            title="Pause [P / Esc]"
            className="w-9 h-9 flex items-center justify-center rounded bg-[#0b1312]/88 border border-white/15 text-slate-200 hover:bg-[#1a2926] cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
              <rect x="6" y="5" width="4" height="14" />
              <rect x="14" y="5" width="4" height="14" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="Restart match"
            title="Restart"
            className="w-9 h-9 flex items-center justify-center rounded bg-[#0b1312]/88 border border-white/15 text-slate-200 hover:bg-[#1a2926] cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
        </div>
      </div>

      {/* Transient Round / K.O. Alert Banner */}
      {hud.alertBanner && (
        <div className="self-center mt-1 bg-[#140e0e]/90 border border-amber-400/50 rounded px-3.5 py-1 text-xs font-pixel text-amber-300 shadow-lg">
          {hud.alertBanner}
        </div>
      )}

      <div className="flex-1" />

      {/* Bottom Area: P1 Super Meter Trigger */}
      {!touchMode && (
        <div className="flex items-center justify-center pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            data-testid="super-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerSuper();
            }}
            disabled={!hud.playerSuperReady}
            className="relative overflow-hidden px-4 py-1.5 rounded border border-white/20 bg-[#0b1312]/95 font-pixel text-xs cursor-pointer disabled:opacity-75 whitespace-nowrap"
            style={{
              borderColor:
                hud.selectedCharacter === 'M' && hud.playerSuperActiveName
                  ? '#c084fc'
                  : hud.playerSuperReady
                  ? pChar.accentHex
                  : 'rgba(255,255,255,0.18)',
              color:
                hud.selectedCharacter === 'M' && hud.playerSuperActiveName
                  ? '#f3e8ff'
                  : hud.playerSuperReady
                  ? '#ffffff'
                  : '#cbd5e1',
            }}
          >
            <span
              className="absolute inset-y-0 left-0 opacity-30 transition-all duration-100"
              style={{
                width: `${hud.playerSuperActiveName ? 100 : pSuperPct}%`,
                backgroundColor:
                  hud.selectedCharacter === 'M' && hud.playerSuperActiveName ? '#a855f7' : pChar.accentHex,
              }}
            />
            <span className="relative">
              {hud.playerSuperActiveName
                ? hud.playerSuperActiveName
                : `[Space] ${hud.playerSuperName}${!hud.playerSuperReady ? ` (${pSuperPct}%)` : ' READY!'}`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
