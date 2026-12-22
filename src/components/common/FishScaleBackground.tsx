import React from 'react';
import { useLiquidGlass } from '../../context/LiquidGlassContext';

export type FishScaleStrength = 'whisper' | 'visible' | 'bold';
export type FishScaleSize = 'sm' | 'md' | 'lg';
export type FishScaleVariant = 'smooth' | 'toothed';

export interface FishScaleBackgroundProps {
  /** Pattern prominence token: whisper (working screens), visible (hero/headers), bold (hero accent option) */
  strength?: FishScaleStrength;
  /** Scale tile size token: sm (working screens), md (dashboard headers), lg (hero/welcome) */
  scaleSize?: FishScaleSize;
  /** Scale edge geometry: smooth rounded (default) or subtly toothed */
  variant?: FishScaleVariant;
  /** Slow diagonal wet-skin sheen highlight (animates only transform & opacity) */
  sheen?: boolean;
  /** Renders subtle curved gill-line motif in the top-left corner */
  gillAccent?: boolean;
  /** Optional positioning mode: 'fixed' for global app backdrop, 'absolute' for bands/headers/heroes */
  mode?: 'fixed' | 'absolute';
  /** Extra classes for the backdrop wrapper */
  className?: string;
}

const STRENGTH_CLASS: Record<FishScaleStrength, string> = {
  whisper: 'fish-scale-strength-whisper',
  visible: 'fish-scale-strength-visible',
  bold: 'fish-scale-strength-bold',
};

const SIZE_CLASS: Record<FishScaleSize, string> = {
  sm: 'fish-scale-size-sm',
  md: 'fish-scale-size-md',
  lg: 'fish-scale-size-lg',
};

/**
 * Reusable fish-skin overlapping scale backdrop layer.
 * Purely decorative (aria-hidden, pointer-events-none, print:hidden).
 * Automatically hides when Plain Background or Reduce Transparency is active,
 * and stops sheen animation when Reduce Motion is active or on mobile viewports.
 */
export const FishScaleBackground: React.FC<FishScaleBackgroundProps> = ({
  strength = 'whisper',
  scaleSize = 'sm',
  variant = 'smooth',
  sheen = false,
  gillAccent = false,
  mode = 'absolute',
  className = '',
}) => {
  const { plainBackground, reduceTransparency, reduceMotion } = useLiquidGlass();

  if (plainBackground || reduceTransparency) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className={`fish-scale-backdrop ${
        mode === 'fixed' ? 'fixed inset-0 z-0' : 'absolute inset-0 z-0'
      } ${STRENGTH_CLASS[strength]} ${SIZE_CLASS[scaleSize]} ${
        variant === 'toothed' ? 'fish-scale-variant-toothed' : 'fish-scale-variant-smooth'
      } print:hidden ${className}`}
    >
      <div className="fish-scale-pattern-layer" />
      {sheen && !reduceMotion && <div className="fish-scale-sheen-layer" />}
      {gillAccent && <GillCurveAccent />}
    </div>
  );
};

/**
 * Subtle curved gill-cover motif placed in the top-left corner of the home hero.
 * Uses only blush (#F6DADA) and extremely faint rose (#B23A48) strokes.
 */
export const GillCurveAccent: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { plainBackground, reduceTransparency } = useLiquidGlass();
  if (plainBackground || reduceTransparency) return null;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 220"
      fill="none"
      className={`fish-gill-accent pointer-events-none select-none absolute -top-4 -left-4 w-44 h-44 sm:w-56 sm:h-56 print:hidden ${className}`}
    >
      <path
        d="M -10 175 C 58 148, 102 88, 118 -10"
        stroke="#B23A48"
        strokeOpacity="0.10"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        d="M -10 142 C 42 118, 76 70, 88 -10"
        stroke="#F6DADA"
        strokeOpacity="0.85"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M -10 108 C 28 88, 52 50, 60 -10"
        stroke="#B23A48"
        strokeOpacity="0.065"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <path
        d="M -10 205 C 76 174, 130 104, 150 -10"
        stroke="#F6DADA"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeDasharray="4 6"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * Thin "lateral line" divider: a delicate dotted/curved sensory-line accent
 * used sparingly between major page sections.
 */
export const LateralLineDivider: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { plainBackground, reduceTransparency } = useLiquidGlass();

  if (plainBackground || reduceTransparency) {
    return <div className={`border-b border-gray-100 ${className}`} aria-hidden="true" />;
  }

  return (
    <div aria-hidden="true" className={`w-full overflow-hidden py-1 print:hidden ${className}`}>
      <svg
        viewBox="0 0 1200 18"
        preserveAspectRatio="none"
        className="w-full h-[14px] block"
        fill="none"
      >
        <path
          d="M 0 9 Q 300 2, 600 9 T 1200 9"
          stroke="#F6DADA"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M 0 9 Q 300 2, 600 9 T 1200 9"
          stroke="#B23A48"
          strokeOpacity="0.22"
          strokeWidth="1"
          strokeDasharray="2 10"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};

/**
 * Interactive preview card for the fish-scale design tokens:
 * shows all 3 strengths (whisper / visible / bold) and 3 scale sizes (sm / md / lg).
 */
export const ScalePatternPreview: React.FC = () => {
  const { plainBackground, reduceTransparency, reduceMotion } = useLiquidGlass();

  const strengths: { key: FishScaleStrength; label: string; note: string }[] = [
    { key: 'whisper', label: 'Whisper', note: 'Working screens (default)' },
    { key: 'visible', label: 'Visible', note: 'Hero & header bands' },
    { key: 'bold', label: 'Bold', note: 'Home accent option' },
  ];

  const sizes: { key: FishScaleSize; label: string; px: string }[] = [
    { key: 'sm', label: 'Small (sm)', px: '56px tile' },
    { key: 'md', label: 'Medium (md)', px: '80px tile' },
    { key: 'lg', label: 'Large (lg)', px: '116px tile' },
  ];

  return (
    <div className="space-y-3 pt-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-bold text-ink-700">
          Fish-Scale Pattern Token Preview
        </span>
        <span className="text-[10px] font-semibold text-ink-500">
          {plainBackground
            ? 'Hidden (Plain background active)'
            : reduceTransparency
            ? 'Hidden (Reduce transparency active)'
            : reduceMotion
            ? 'Static (Reduce motion active)'
            : 'Live diagonal sheen active'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {strengths.map((st, idx) => {
          const sz = sizes[idx];
          return (
            <div
              key={st.key}
              className="relative h-24 rounded-xl border border-rose-200/70 bg-[#FBFBFB] overflow-hidden p-3 flex flex-col justify-between"
            >
              <FishScaleBackground
                strength={st.key}
                scaleSize={sz.key}
                sheen={st.key !== 'whisper'}
                gillAccent={st.key === 'bold'}
              />
              <div className="relative z-10 flex items-center justify-between">
                <span className="text-[11px] font-bold text-ink-900 bg-white/85 px-2 py-0.5 rounded-full border border-rose-100">
                  {st.label}
                </span>
                <span className="text-[10px] font-mono text-ink-600 bg-white/85 px-1.5 py-0.5 rounded border border-gray-100">
                  {sz.label}
                </span>
              </div>
              <div className="relative z-10 flex items-center justify-between text-[10px] text-ink-600">
                <span className="bg-white/80 px-1.5 py-0.5 rounded">{st.note}</span>
                <span className="font-mono text-rose-700 bg-white/80 px-1.5 py-0.5 rounded">
                  {sz.px}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
