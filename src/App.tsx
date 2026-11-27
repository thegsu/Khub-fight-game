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

  useEffect(() => {
    const media = window.matchMedia('(any-pointer: coarse), (max-width: 1100px)');
    const forcedTouch = new URLSearchParams(window.location.search).get('touch') === '1';
    const sync = () => setTouchMode(forcedTouch || media.matches);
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
