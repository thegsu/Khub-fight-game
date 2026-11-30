import { useCallback, useEffect, useRef, useState } from 'react';
import { FullscreenButton } from './components/FullscreenButton';
import { GameHud } from './components/GameHud';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { TouchControls } from './components/TouchControls';
import { DetourGameEngine } from './game/engine';
import type { CharacterId, DifficultyMode, HudSnapshot } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  gameState: 'title',
  roundPhase: 'round_intro',
  roundNumber: 1,
  roundWinsNeeded: 2,
  selectedCharacter: 'J',
  opponentCharacter: 'N',
  difficulty: 'moderate',
  playerHp: 290,
  playerTrailingHp: 290,
  playerMaxHp: 290,
  playerGuard: 100,
  playerDizzy: 0,
  playerSuperMeter: 0,
  playerSuperReady: false,
  playerSuperName: 'THUNDER SPEED',
  playerSuperActiveName: null,
  playerState: 'idle',
  playerWins: 0,
  opponentHp: 295,
  opponentTrailingHp: 295,
  opponentMaxHp: 295,
  opponentGuard: 100,
  opponentDizzy: 0,
  opponentSuperMeter: 0,
  opponentSuperName: 'VOID DOMAIN',
  opponentSuperActiveName: null,
  opponentState: 'idle',
  opponentWins: 0,
  comboCount: 0,
  maxCombo: 0,
  totalDamageDealt: 0,
  lastCallout: null,
  matchTimerSec: 99,
  alertBanner: null,
  muted: false,
  outcome: null,
  defeatReason: null,
  elapsedSeconds: 0,
  score: 0,
  bestScore: 0,
};

function safeMatchMedia(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  try {
    return window.matchMedia(query);
  } catch {
    return null;
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<DetourGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [initError, setInitError] = useState<string | null>(null);
  const [touchMode, setTouchMode] = useState(false);
  const [portraitMode, setPortraitMode] = useState(
    () => safeMatchMedia('(orientation: portrait)')?.matches ?? false
  );

  useEffect(() => {
    const media = safeMatchMedia('(any-pointer: coarse), (max-width: 1100px)');
    const forcedTouch = new URLSearchParams(window.location.search).get('touch') === '1';
    const sync = () => setTouchMode(forcedTouch || Boolean(media?.matches));
    sync();
    if (!media) return;
    if (media.addEventListener) {
      media.addEventListener('change', sync);
      return () => media.removeEventListener('change', sync);
    }
    media.addListener?.(sync);
    return () => media.removeListener?.(sync);
  }, []);

  useEffect(() => {
    const media = safeMatchMedia('(orientation: portrait)');
    const sync = () => setPortraitMode(Boolean(media?.matches));
    sync();
    if (!media) return;
    if (media.addEventListener) {
      media.addEventListener('change', sync);
      return () => media.removeEventListener('change', sync);
    }
    media.addListener?.(sync);
    return () => media.removeListener?.(sync);
  }, []);

  const handleVirtualKey = useCallback((code: string, pressed: boolean) => {
    engineRef.current?.setVirtualKey(code, pressed);
  }, []);

  const handleDash = useCallback(() => {
    engineRef.current?.triggerDash();
  }, []);

  const handleSuper = useCallback(() => {
    engineRef.current?.triggerSuper();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let engine: DetourGameEngine;
    try {
      engine = new DetourGameEngine(canvas, (snapshot) => {
        setHud(snapshot);
      });
    } catch (err) {
      setInitError(err instanceof Error ? err.message : 'Unable to start 2D canvas engine.');
      return;
    }

    engineRef.current = engine;
    engine.startLoop();

    const params = new URLSearchParams(window.location.search);
    const charParam = params.get('char');
    const oppParam = params.get('opp');
    const diffParam = params.get('diff');
    const validChars: CharacterId[] = ['J', 'N', 'P', 'S', 'M', 'K', 'L'];
    const validDiffs: DifficultyMode[] = ['easy', 'moderate', 'hard'];

    const initialChar: CharacterId = validChars.includes(charParam as CharacterId)
      ? (charParam as CharacterId)
      : 'J';
    const initialOpp: CharacterId = validChars.includes(oppParam as CharacterId)
      ? (oppParam as CharacterId)
      : 'N';
    const initialDiff: DifficultyMode = validDiffs.includes(diffParam as DifficultyMode)
      ? (diffParam as DifficultyMode)
      : 'moderate';

    if (charParam && validChars.includes(charParam as CharacterId)) {
      engine.selectCharacter(initialChar, true);
    }
    if (oppParam && validChars.includes(oppParam as CharacterId)) {
      engine.selectOpponent(initialOpp, true);
    }
    if (diffParam && validDiffs.includes(diffParam as DifficultyMode)) {
      engine.setDifficulty(initialDiff);
    }
    if (params.get('autostart') === '1') {
      engine.startNewRun(initialChar, true, initialOpp, initialDiff);
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  if (initError) {
    return (
      <main className="w-screen h-screen bg-[#0b1312] text-[#f4f1ea] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-lg border border-amber-400/40 bg-[#101c1a] p-6 text-center shadow-2xl">
          <h1 className="font-pixel text-xl text-amber-300">KHUB FIGHT</h1>
          <p className="mt-3 text-sm text-slate-200">{initError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 px-5 py-2.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-pixel text-xs font-bold cursor-pointer"
          >
            RELOAD GAME
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0b1312] flex items-center justify-center">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        aria-label="KHUB FIGHT 1v1 fighting arena viewport"
        className="pixel-canvas w-full h-full object-cover block"
      />

      {hud.gameState === 'title' && (
        <TitleScreen
          selectedCharacter={hud.selectedCharacter}
          opponentCharacter={hud.opponentCharacter}
          difficulty={hud.difficulty}
          bestScore={hud.bestScore}
          onSelectCharacter={(id) => engineRef.current?.selectCharacter(id)}
          onSelectOpponent={(id) => engineRef.current?.selectOpponent(id)}
          onSelectDifficulty={(mode) => engineRef.current?.setDifficulty(mode)}
          onStart={() => engineRef.current?.startNewRun()}
        />
      )}

      {hud.gameState !== 'playing' && hud.gameState !== 'paused' && !(touchMode && portraitMode) && (
        <div className="fixed top-3 right-3 md:top-4 md:right-4 z-[60]">
          <FullscreenButton className="w-9 h-9 bg-[#0b1312]/88 hover:bg-[#1a2926]" />
        </div>
      )}

      {touchMode && portraitMode && (
        <div
          className="fixed inset-0 z-[40] flex items-center justify-center p-6 pointer-events-none"
          role="status"
          aria-live="polite"
        >
          <div className="pointer-events-auto w-full max-w-sm rounded-xl border border-amber-300/45 bg-[#050909]/95 px-6 py-6 text-center shadow-2xl backdrop-blur-md">
            <div className="mb-3 flex flex-col items-center gap-2">
              <span className="font-pixel text-[10px] tracking-[0.2em] text-amber-200">TAP TO PLAY</span>
              <FullscreenButton className="h-16 w-16 animate-pulse rounded-xl border-2 !border-amber-300 !bg-amber-300 !text-slate-950 shadow-[0_0_0_5px_rgba(252,211,77,0.16),0_0_28px_rgba(252,211,77,0.5)] hover:!bg-amber-200" />
            </div>
            <div className="font-pixel text-sm tracking-wider text-amber-300">
              PLAY IN LANDSCAPE
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-100">
              Click this button to play the game.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              On supported phones, this button also switches to landscape. If your phone does not rotate, turn it sideways.
            </p>
          </div>
        </div>
      )}

      {(hud.gameState === 'playing' || hud.gameState === 'paused') && (
        <GameHud
          hud={hud}
          touchMode={touchMode}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => engineRef.current?.pauseGame()}
          onRestart={() => engineRef.current?.startNewRun()}
          onTriggerSuper={() => engineRef.current?.triggerSuper()}
        />
      )}

      {touchMode && hud.gameState === 'playing' && (
        <TouchControls
          hud={hud}
          onVirtualKey={handleVirtualKey}
          onDash={handleDash}
          onSuper={handleSuper}
        />
      )}

      <StatusModal
        hud={hud}
        onResume={() => engineRef.current?.resumeGame()}
        onRestart={() => engineRef.current?.startNewRun()}
        onReturnTitle={() => engineRef.current?.returnToTitle()}
      />
    </main>
  );
}
