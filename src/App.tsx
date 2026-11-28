import { useCallback, useEffect, useRef, useState } from 'react';
import { FullscreenButton } from './components/FullscreenButton';
import { GameHud } from './components/GameHud';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { TouchControls } from './components/TouchControls';
import { DetourGameEngine } from './game/engine';
import type { CharacterId, HudSnapshot } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  gameState: 'title',
  phase: 'cutscene_intro',
  selectedCharacter: 'J',
  cutsceneIndex: 0,
  cutsceneBeat: null,
  playerHp: 320,
  playerTrailingHp: 320,
  playerMaxHp: 320,
  playerGuard: 100,
  playerDizzy: 0,
  playerState: 'idle',
  superName: 'THUNDER SPEED',
  superCooldown: 0,
  superMaxCooldown: 12,
  superReady: true,
  superActiveName: null,
  comboCount: 0,
  maxCombo: 0,
  totalDamageDealt: 0,
  lastCallout: null,
  enemies: [],
  enemiesAlive: 2,
  enemiesTotal: 2,
  matchTimerSec: 99,
  alertBanner: null,
  muted: false,
  outcome: null,
  defeatReason: null,
  elapsedSeconds: 0,
  score: 0,
  bestScore: 0,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<DetourGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [touchMode, setTouchMode] = useState(false);
  const [portraitMode, setPortraitMode] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(orientation: portrait)').matches
  );

  useEffect(() => {
    const media = window.matchMedia('(any-pointer: coarse), (max-width: 1100px)');
    const forcedTouch = new URLSearchParams(window.location.search).get('touch') === '1';
    const sync = () => setTouchMode(forcedTouch || media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  // Show a mobile-only hint while the device is held in portrait. The browser
  // may lock to landscape after the user taps the fullscreen control, but it
  // cannot reliably rotate the device automatically on page load.
  useEffect(() => {
    const media = window.matchMedia('(orientation: portrait)');
    const sync = () => setPortraitMode(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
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

    const engine = new DetourGameEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    engine.startLoop();

    const params = new URLSearchParams(window.location.search);
    const charParam = params.get('char');
    const validChars: CharacterId[] = ['J', 'N', 'P', 'S'];
    const initialChar: CharacterId = validChars.includes(charParam as CharacterId)
      ? (charParam as CharacterId)
      : 'J';

    if (charParam && validChars.includes(charParam as CharacterId)) {
      engine.selectCharacter(initialChar);
    }
    if (params.get('autostart') === '1') {
      engine.startNewRun(initialChar, params.get('skipcutscene') === '1');
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0b1312] flex items-center justify-center">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        aria-label="What Should Have Done That Night fighting arena viewport"
        className="pixel-canvas w-full h-full object-cover block"
      />

      {hud.gameState === 'title' && (
        <TitleScreen
          selectedCharacter={hud.selectedCharacter}
          bestScore={hud.bestScore}
          onSelectCharacter={(id) => engineRef.current?.selectCharacter(id)}
          onStart={() => engineRef.current?.startNewRun()}
        />
      )}

      {hud.gameState !== 'playing' && hud.gameState !== 'paused' && (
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
          <div className="w-full max-w-sm rounded-xl border border-amber-300/35 bg-[#050909]/90 px-6 py-7 text-center shadow-2xl backdrop-blur-md">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-xl border border-amber-300/30 bg-amber-300/10 text-amber-300">
              <svg viewBox="0 0 48 48" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="5" y="13" width="25" height="22" rx="3" />
                <path d="M15 30h5" />
                <path d="M34 10a10 10 0 0 1 7 9" />
                <path d="m40 8 1 11-10-2" />
              </svg>
            </div>
            <div className="font-pixel text-sm tracking-wider text-amber-300">
              PLAY IN LANDSCAPE
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-100">
              Turn your phone sideways for a wider game screen and easier controls.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              You can tap the expand icon in the top-right to enter fullscreen. Supported browsers will also try to switch to landscape automatically.
            </p>
          </div>
        </div>
      )}

      {(hud.gameState === 'playing' || hud.gameState === 'paused') && (
        <GameHud
          hud={hud}
          touchMode={touchMode}
          onAdvanceCutscene={() => engineRef.current?.advanceCutscene()}
          onSkipCutscene={() => engineRef.current?.skipCutscene()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => engineRef.current?.pauseGame()}
          onRestart={() => engineRef.current?.startNewRun()}
          onTriggerSuper={() => engineRef.current?.triggerSuper()}
        />
      )}

      {touchMode && hud.gameState === 'playing' && hud.phase === 'fight' && (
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
