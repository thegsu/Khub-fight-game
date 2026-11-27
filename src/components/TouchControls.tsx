import { useCallback, useEffect, useRef, useState } from 'react';
import { CHARACTERS } from '../game/constants';
import type { HudSnapshot } from '../game/types';

interface Props {
  hud: HudSnapshot;
  onVirtualKey: (code: string, pressed: boolean) => void;
  onDash: () => void;
  onSuper: () => void;
}

const JOY_TRAVEL_RATIO = 0.33;
const JOY_DEADZONE = 0.3;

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

export function TouchControls({ hud, onVirtualKey, onDash, onSuper }: Props) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const joyKeysRef = useRef<Set<string>>(new Set());
  const joyPointerRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [stickActive, setStickActive] = useState(false);

  const char = CHARACTERS[hud.selectedCharacter];
  const superReady = hud.superReady;

  const applyJoystickKeys = useCallback(
    (next: Set<string>) => {
      const prev = joyKeysRef.current;
      prev.forEach((code) => {
        if (!next.has(code)) onVirtualKey(code, false);
      });
      next.forEach((code) => {
        if (!prev.has(code)) onVirtualKey(code, true);
      });
      joyKeysRef.current = next;
    },
    [onVirtualKey]
  );

  const resetJoystick = useCallback(() => {
    joyPointerRef.current = null;
    setStickActive(false);
    setKnob({ x: 0, y: 0 });
    applyJoystickKeys(new Set());
  }, [applyJoystickKeys]);

  const moveJoystick = useCallback(
    (clientX: number, clientY: number) => {
      const base = baseRef.current;
      if (!base) return;

      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const travel = Math.max(24, rect.width * JOY_TRAVEL_RATIO);

      const dx = clientX - cx;
      const dy = clientY - cy;
      const length = Math.hypot(dx, dy);
      const clamped = Math.min(length, travel);
      const ux = length > 0 ? dx / length : 0;
      const uy = length > 0 ? dy / length : 0;

      setKnob({ x: ux * clamped, y: uy * clamped });

      const nx = dx / travel;
      const ny = dy / travel;
      const next = new Set<string>();
      if (Math.hypot(nx, ny) > JOY_DEADZONE) {
        if (nx < -0.35) next.add('KeyA');
        if (nx > 0.35) next.add('KeyD');
        if (ny < -0.55) next.add('KeyW');
        if (ny > 0.55) next.add('KeyS');
      }
      applyJoystickKeys(next);
    },
    [applyJoystickKeys]
  );

  // If the controls unmount (pause, KO, round transition) make sure no virtual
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
              accent={char.accentHex}
              ready={superReady}
              badge={!superReady && !hud.superActiveName ? `${Math.ceil(hud.superCooldown)}s` : null}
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

      {/* Transparent analog joystick — bottom left */}
      <div
        className="fixed z-20 flex select-none flex-col items-center gap-1"
        style={{
          left: 'calc(env(safe-area-inset-left, 0px) + 12px)',
          bottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)',
        }}
      >
        <div
          ref={baseRef}
          aria-label="Movement joystick"
          role="application"
          className="touch-stick touch-action-none relative flex items-center justify-center rounded-full border border-white/35 bg-[#06100f]/20 backdrop-blur-[3px] transition-colors duration-100"
          style={{
            borderColor: stickActive ? `${char.accentHex}aa` : undefined,
            boxShadow: stickActive ? `inset 0 0 28px ${char.accentHex}22` : undefined,
          }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (joyPointerRef.current !== null) return;
            joyPointerRef.current = e.pointerId;
            setStickActive(true);
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId);
            } catch {
              // Synthetic / unsupported pointer ids can't be captured.
            }
            moveJoystick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (joyPointerRef.current !== e.pointerId) return;
            e.preventDefault();
            moveJoystick(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (joyPointerRef.current !== e.pointerId) return;
            e.preventDefault();
            resetJoystick();
          }}
          onPointerCancel={() => resetJoystick()}
          onLostPointerCapture={() => resetJoystick()}
        >
          {/* Guide cross */}
          <span aria-hidden="true" className="absolute inset-y-3 left-1/2 w-px -translate-x-1/2 bg-white/10" />
          <span aria-hidden="true" className="absolute inset-x-3 top-1/2 h-px -translate-y-1/2 bg-white/10" />

          <span
            aria-hidden="true"
            className="touch-stick-knob pointer-events-none absolute rounded-full border border-white/55 bg-white/15 backdrop-blur-[2px]"
            style={{
              transform: `translate(-50%, -50%) translate(${knob.x}px, ${knob.y}px)`,
              borderColor: stickActive ? '#ffffff' : undefined,
              boxShadow: stickActive ? `0 0 16px ${char.accentHex}66` : undefined,
            }}
          />
        </div>
        <span className="font-pixel text-[9px] uppercase tracking-[0.22em] text-white/45">Move</span>
      </div>
    </>
  );
}
