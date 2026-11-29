import { useCallback, useEffect, useRef, useState } from 'react';
import { CHARACTERS } from '../game/constants';
import type { HudSnapshot } from '../game/types';

interface Props {
  hud: HudSnapshot;
  onVirtualKey: (code: string, pressed: boolean) => void;
  onDash: () => void;
  onSuper: () => void;
}

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  onRelease?: () => void;
  large?: boolean;
  accent?: string;
  ready?: boolean;
  badge?: string | null;
};

function ActionButton({
  label,
  onPress,
  onRelease,
  large = false,
  accent,
  ready = true,
  badge,
}: ActionButtonProps) {
  const [active, setActive] = useState(false);
  const pressedRef = useRef(false);
  const onReleaseRef = useRef(onRelease);
  onReleaseRef.current = onRelease;

  const release = useCallback(() => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    setActive(false);
    onReleaseRef.current?.();
  }, []);

  useEffect(() => release, [release]);

  return (
    <button
      type="button"
      aria-label={label}
      data-active={active ? 'true' : 'false'}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pressedRef.current) return;
        pressedRef.current = true;
        setActive(true);
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // Synthetic / unsupported pointer ids can't be captured.
        }
        onPress();
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        release();
      }}
      onPointerCancel={() => release()}
      onLostPointerCapture={() => release()}
      className={`touch-action-none relative flex shrink-0 select-none flex-col items-center justify-center rounded-full border backdrop-blur-[3px] transition-[transform,background-color,border-color,opacity] duration-75 ${
        large ? 'touch-btn-lg' : 'touch-btn'
      } ${
        active
          ? 'scale-95 border-white/80 bg-white/25 text-white'
          : ready
          ? 'border-white/45 bg-[#06100f]/30 text-white/90'
          : 'border-white/20 bg-[#06100f]/25 text-white/45'
      }`}
      style={
        accent && ready
          ? {
              borderColor: `${accent}cc`,
              boxShadow: `0 0 0 1px ${accent}33, inset 0 0 18px ${accent}22`,
            }
          : undefined
      }
    >
      <span className="font-pixel leading-none tracking-wide" style={{ fontSize: large ? '0.72rem' : '0.6rem' }}>
        {label}
      </span>
      {badge && (
        <span className="mt-0.5 font-mono-tabular text-[9px] leading-none text-white/60">{badge}</span>
      )}
    </button>
  );
}

type DirectionButtonProps = {
  label: string;
  arrow: string;
  code: string;
  accent: string;
  onVirtualKey: (code: string, pressed: boolean) => void;
};

function DirectionButton({ label, arrow, code, accent, onVirtualKey }: DirectionButtonProps) {
  const [active, setActive] = useState(false);
  const pressedRef = useRef(false);
  const onVirtualKeyRef = useRef(onVirtualKey);
  onVirtualKeyRef.current = onVirtualKey;

  const release = useCallback(() => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    setActive(false);
    onVirtualKeyRef.current(code, false);
  }, [code]);

  useEffect(() => release, [release]);

  return (
    <button
      type="button"
      aria-label={`Move ${label.toLowerCase()}`}
      title={`Move ${label.toLowerCase()}`}
      data-active={active ? 'true' : 'false'}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pressedRef.current) return;
        pressedRef.current = true;
        setActive(true);
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // Synthetic / unsupported pointer ids can't be captured.
        }
        onVirtualKey(code, true);
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        release();
      }}
      onPointerCancel={() => release()}
      onLostPointerCapture={() => release()}
      className={`touch-action-none flex h-11 w-11 select-none items-center justify-center rounded-xl border backdrop-blur-[3px] transition-[transform,background-color,border-color] duration-75 ${
        active
          ? 'scale-95 bg-white/25 text-white border-white/90'
          : 'bg-[#06100f]/35 text-white/90 border-white/40 hover:bg-[#06100f]/55'
      }`}
      style={{
        borderColor: active ? '#ffffff' : `${accent}88`,
        boxShadow: active ? `0 0 14px ${accent}66` : `inset 0 0 12px ${accent}18`,
      }}
    >
      <span aria-hidden="true" className="text-2xl font-semibold leading-none">
        {arrow}
      </span>
    </button>
  );
}

export function TouchControls({ hud, onVirtualKey, onDash, onSuper }: Props) {
  const char = CHARACTERS[hud.selectedCharacter];
  const activeAccent =
    hud.selectedCharacter === 'M' && hud.playerSuperActiveName ? '#c084fc' : char.accentHex;
  const superReady = hud.playerSuperReady;

  // If the controls unmount (pause, KO, round transition), make sure no virtual
  // key is left stuck down in the engine.
  useEffect(() => {
    return () => {
      ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyU', 'KeyJ', 'KeyH', 'KeyL'].forEach((code) =>
        onVirtualKey(code, false)
      );
    };
  }, [onVirtualKey]);

  return (
    <>
      {/* Five attack buttons — bottom right */}
      <div
        className="fixed z-20 select-none"
        style={{
          right: 'calc(env(safe-area-inset-right, 0px) + 12px)',
          bottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)',
        }}
      >
        <div className="touch-cluster relative">
          <div className="absolute" style={{ left: 'calc(var(--b) * 0.63)', top: 0 }}>
            <ActionButton label="DASH" onPress={onDash} />
          </div>

          <div className="absolute right-0 top-0">
            <ActionButton
              label="SUPER"
              onPress={onSuper}
              accent={activeAccent}
              ready={superReady}
              badge={!superReady && !hud.playerSuperActiveName ? `${hud.playerSuperMeter}%` : null}
            />
          </div>

          <div className="absolute left-0" style={{ top: 'calc(var(--b) * 0.76)' }}>
            <ActionButton
              label="KICK"
              onPress={() => onVirtualKey('KeyJ', true)}
              onRelease={() => onVirtualKey('KeyJ', false)}
            />
          </div>

          <div className="absolute bottom-0 right-0">
            <ActionButton
              label="PUNCH"
              large
              onPress={() => onVirtualKey('KeyU', true)}
              onRelease={() => onVirtualKey('KeyU', false)}
            />
          </div>

          <div className="absolute bottom-0 left-0">
            <ActionButton
              label="BLOCK"
              onPress={() => onVirtualKey('KeyH', true)}
              onRelease={() => onVirtualKey('KeyH', false)}
            />
          </div>
        </div>
      </div>

      {/* Four-button directional pad — bottom left */}
      <div
        className="fixed z-20 flex select-none flex-col items-center gap-1"
        style={{
          left: 'calc(env(safe-area-inset-left, 0px) + 12px)',
          bottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)',
        }}
      >
        <div className="grid grid-cols-3 grid-rows-3 gap-1">
          <span aria-hidden="true" />
          <DirectionButton label="UP" arrow="↑" code="KeyW" accent={activeAccent} onVirtualKey={onVirtualKey} />
          <span aria-hidden="true" />

          <DirectionButton label="LEFT" arrow="←" code="KeyA" accent={activeAccent} onVirtualKey={onVirtualKey} />
          <span aria-hidden="true" className="h-11 w-11 rounded-xl border border-white/10 bg-[#06100f]/15" />
          <DirectionButton label="RIGHT" arrow="→" code="KeyD" accent={activeAccent} onVirtualKey={onVirtualKey} />

          <span aria-hidden="true" />
          <DirectionButton label="DOWN" arrow="↓" code="KeyS" accent={activeAccent} onVirtualKey={onVirtualKey} />
          <span aria-hidden="true" />
        </div>
        <span className="font-pixel text-[9px] uppercase tracking-[0.22em] text-white/45">Move</span>
      </div>
    </>
  );
}
