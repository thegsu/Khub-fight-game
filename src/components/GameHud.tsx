import { CHARACTERS } from '../game/constants';
import type { HudSnapshot } from '../game/types';
import { CharacterPortrait } from './CharacterPortrait';
import { FullscreenButton } from './FullscreenButton';

interface Props {
  hud: HudSnapshot;
  touchMode: boolean;
  onAdvanceCutscene: () => void;
  onSkipCutscene: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onTriggerSuper: () => void;
}

export function GameHud({
  hud,
  touchMode,
  onAdvanceCutscene,
  onSkipCutscene,
  onToggleMute,
  onPause,
  onRestart,
  onTriggerSuper,
}: Props) {
  const char = CHARACTERS[hud.selectedCharacter];
  const hpPct = Math.max(0, Math.min(100, (hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100));
  const trailPct = Math.max(
    hpPct,
    Math.min(100, (hud.playerTrailingHp / Math.max(1, hud.playerMaxHp)) * 100)
  );
  const superProgress =
    hud.superMaxCooldown > 0
      ? Math.max(0, Math.min(100, ((hud.superMaxCooldown - hud.superCooldown) / hud.superMaxCooldown) * 100))
      : 100;

  const speakerCharId =
    hud.cutsceneBeat?.speaker === 'JISHU'
      ? 'J'
      : hud.cutsceneBeat?.speaker === 'Nikita'
      ? 'N'
      : hud.cutsceneBeat?.speaker === 'Pallabi'
      ? 'P'
      : hud.cutsceneBeat?.speaker === 'Smartabya'
      ? 'S'
      : null;

  if (hud.phase === 'cutscene_intro') {
    return (
      <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between">
        {/* Top 2.35:1 Cinema Letterbox Bar */}
        <header className="pointer-events-auto h-12 md:h-14 bg-[#05070b] border-b border-white/10 px-4 md:px-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-[10.5px] font-mono-tabular uppercase tracking-[0.22em] text-amber-300/90 truncate">
              Chapter I · Jungle Highway
            </span>
            <div className="hidden sm:flex items-center gap-1" aria-hidden="true">
              {[0, 1, 2, 3].map((step) => (
                <span
                  key={step}
                  className={`h-1 rounded-full transition-all duration-300 ${
                    step === hud.cutsceneIndex
                      ? 'w-5 bg-amber-300'
                      : step < hud.cutsceneIndex
                      ? 'w-2 bg-amber-300/45'
                      : 'w-2 bg-white/15'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <FullscreenButton className="w-8 h-8 bg-[#0c1218] hover:bg-[#16212b]" />

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              title="Mute [M]"
              className="w-8 h-8 flex items-center justify-center rounded bg-[#0c1218] border border-white/15 text-slate-200 hover:bg-[#16212b] cursor-pointer"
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
              className="w-8 h-8 flex items-center justify-center rounded bg-[#0c1218] border border-white/15 text-slate-200 hover:bg-[#16212b] cursor-pointer"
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
              aria-label="Restart scene"
              title="Restart"
              className="w-8 h-8 flex items-center justify-center rounded bg-[#0c1218] border border-white/15 text-slate-200 hover:bg-[#16212b] cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>
          </div>
        </header>

        <div className="flex-1" />

        {/* Bottom 2.35:1 Cinema Letterbox Bar & Subtitle Strip */}
        {hud.cutsceneBeat && (
          <footer className="pointer-events-auto min-h-24 md:min-h-26 bg-[#05070b] border-t border-white/10 px-4 md:px-7 py-3 flex items-center">
            <div className="max-w-5xl w-full mx-auto flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                {speakerCharId ? (
                  <CharacterPortrait charId={speakerCharId} size={46} />
                ) : hud.cutsceneBeat.speaker === 'Road Raider' ? (
                  <div
                    aria-hidden="true"
                    className="relative w-[46px] h-[46px] shrink-0 rounded bg-[#180d10] border border-rose-500/35 overflow-hidden"
                  >
                    <img
                      src="/assets/sprites/bandit_1a.png"
                      alt=""
                      draggable={false}
                      className="pixel-canvas absolute left-1/2 -translate-x-1/2 top-[2px] h-[225%] w-auto max-w-none pointer-events-none"
                    />
                  </div>
                ) : (
                  <span
                    aria-hidden="true"
                    className="w-1 h-10 rounded-full shrink-0"
                    style={{ backgroundColor: hud.cutsceneBeat.speakerColor }}
                  />
                )}

                <div className="min-w-0 flex-1">
                  <div
                    className="font-pixel text-[11px] uppercase tracking-wider mb-1"
                    style={{ color: hud.cutsceneBeat.speakerColor }}
                  >
                    {hud.cutsceneBeat.speaker}
                  </div>
                  <p className="text-sm md:text-[15px] text-slate-100 leading-snug">
                    {hud.cutsceneBeat.line}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onAdvanceCutscene}
                  className="px-3.5 py-2 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-pixel text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {hud.cutsceneIndex < 3 ? 'Next [Space]' : 'Fight!'}
                </button>
                <button
                  type="button"
                  onClick={onSkipCutscene}
                  className="px-3 py-2 rounded bg-[#111820] border border-white/15 hover:bg-[#1a2430] text-slate-200 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Skip
                </button>
              </div>
            </div>
          </footer>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 md:p-4">
      {/* Top Arcade Fighting Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 grid grid-cols-[1fr_auto_1fr] items-start gap-3">
          {/* Player 1 Vitality + Guard + Super Gauge */}
          <div
            className={`bg-[#0b1312]/90 border rounded-md p-2 flex items-center gap-2.5 max-w-[358px] transition-colors ${
              hud.selectedCharacter === 'M' && hud.superActiveName
                ? 'border-purple-400/80 shadow-[0_0_16px_rgba(168,85,247,0.35)]'
                : 'border-white/15'
            }`}
          >
            <CharacterPortrait charId={hud.selectedCharacter} size={40} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between text-[11px] font-pixel text-white">
                <span className="truncate">{char.name}</span>
                <span className="font-mono-tabular text-emerald-300">
                  {hud.playerHp}/{hud.playerMaxHp}
                </span>
              </div>
              {/* HP Bar with trailing damage */}
              <div className="relative w-full h-2.5 bg-slate-800 rounded-sm overflow-hidden mt-1">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-300/80 transition-all duration-150"
                  style={{ width: `${trailPct}%` }}
                />
                <div
                  className={`relative h-full transition-all duration-75 ${
                    hpPct < 30 ? 'bg-red-500' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
              {/* Guard & Super Cooldown row */}
              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
                <span className="text-sky-300">GUARD {hud.playerGuard}%</span>
                <span
                  className={
                    hud.superActiveName
                      ? 'text-purple-300 font-bold'
                      : hud.superReady
                      ? 'text-amber-300 font-bold'
                      : 'text-slate-400'
                  }
                >
                  {hud.superActiveName
                    ? hud.superActiveName
                    : hud.superReady
                    ? `${hud.superName} READY`
                    : `${hud.superCooldown.toFixed(1)}s`}
                </span>
              </div>
            </div>
          </div>

          {/* Center Match Clock + Combo Counter */}
          <div className="flex flex-col items-center">
            <div className="bg-[#0b1312]/92 border-2 border-amber-400/50 rounded-md px-3.5 py-1 text-center shadow-lg">
              <div className="font-pixel text-lg md:text-xl text-amber-300 leading-none">
                {String(hud.matchTimerSec).padStart(2, '0')}
              </div>
            </div>
            {hud.comboCount >= 2 && (
              <div className="mt-1.5 font-pixel text-sm text-amber-300 drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                {hud.comboCount} HIT COMBO!
              </div>
            )}
            {hud.lastCallout && (
              <div className="mt-0.5 font-pixel text-xs text-cyan-300 drop-shadow-[0_2px_2px_rgba(0,0,0,0.95)]">
                {hud.lastCallout}
              </div>
            )}
          </div>

          {/* Enemies Health Bars */}
          <div className="flex flex-col gap-1.5 items-end">
            {hud.enemies.map((e) => {
              const ePct = Math.max(0, Math.min(100, (e.hp / Math.max(1, e.maxHp)) * 100));
              const eTrail = Math.max(
                ePct,
                Math.min(100, (e.trailingHp / Math.max(1, e.maxHp)) * 100)
              );
              return (
                <div
                  key={e.id}
                  className={`w-full max-w-[270px] bg-[#0b1312]/90 border border-white/15 rounded-md px-2.5 py-1.5 ${
                    e.isDead ? 'opacity-50' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-[10.5px] font-pixel text-white">
                    <span className="truncate">{e.name}</span>
                    <span className="font-mono-tabular text-rose-300">
                      {e.isDead ? 'K.O.' : `${e.hp}/${e.maxHp}`}
                    </span>
                  </div>
                  <div className="relative w-full h-2 bg-slate-800 rounded-sm overflow-hidden mt-1">
                    <div
                      className="absolute inset-y-0 right-0 bg-amber-300/80 transition-all duration-150"
                      style={{ width: `${eTrail}%` }}
                    />
                    <div
                      className="absolute inset-y-0 right-0 bg-rose-500 transition-all duration-75"
                      style={{ width: `${ePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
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
            aria-label="Restart fight"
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

      {/* Transient Alert Banner */}
      {hud.alertBanner && (
        <div className="self-center mt-1 bg-[#140e0e]/90 border border-amber-400/50 rounded px-3.5 py-1 text-xs font-pixel text-amber-300 shadow-lg">
          {hud.alertBanner}
        </div>
      )}

      <div className="flex-1" />

      {/* Bottom Area: Super Trigger (hidden on touch layouts — the SPIN button covers it) */}
      {hud.phase === 'fight' && !touchMode && (
        <div className="flex items-center justify-center pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            data-testid="super-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerSuper();
            }}
            disabled={!hud.superReady}
            className="relative overflow-hidden px-4 py-1.5 rounded border border-white/20 bg-[#0b1312]/95 font-pixel text-xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
            style={{
              borderColor:
                hud.selectedCharacter === 'M' && hud.superActiveName
                  ? '#c084fc'
                  : hud.superReady
                  ? char.accentHex
                  : 'rgba(255,255,255,0.15)',
              color:
                hud.selectedCharacter === 'M' && hud.superActiveName
                  ? '#f3e8ff'
                  : hud.superReady
                  ? '#ffffff'
                  : '#94a3b8',
            }}
          >
            <span
              className="absolute inset-y-0 left-0 opacity-25 transition-all duration-100"
              style={{
                width: `${hud.selectedCharacter === 'M' && hud.superActiveName ? 100 : superProgress}%`,
                backgroundColor:
                  hud.selectedCharacter === 'M' && hud.superActiveName ? '#a855f7' : char.accentHex,
              }}
            />
            <span className="relative">
              {hud.superActiveName
                ? hud.superActiveName
                : `[Space] ${hud.superName}${!hud.superReady ? ` (${hud.superCooldown.toFixed(1)}s)` : ''}`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
