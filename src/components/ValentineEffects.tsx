import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';

/**
 * Returns the automatic Valentine's edition window for a given year:
 * February 10 through February 17 inclusive.
 */
export function getValentinePeriodWindow(year: number = new Date().getFullYear()): {
  valentinesDay: Date;
  start: Date;
  end: Date;
} {
  const valentinesDay = new Date(year, 1, 14);
  const start = new Date(year, 1, 10, 0, 0, 0, 0);
  const end = new Date(year, 1, 17, 23, 59, 59, 999);
  return { valentinesDay, start, end };
}

/**
 * Checks if a given date falls within the automatic Valentine's edition window (Feb 10 - Feb 17).
 */
export function isWithinValentinePeriod(date: Date = new Date()): boolean {
  const { start, end } = getValentinePeriodWindow(date.getFullYear());
  return date >= start && date <= end;
}

export function getValentineSeasonId(date: Date = new Date()): string {
  return String(date.getFullYear());
}

/**
 * Custom crisp SVG winged jewel-heart badge used for Valentine's edition branding & #1 leader badge.
 */
export function ValentineHeartBadge({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      {/* Subtle golden Cupid wings */}
      <path
        d="M5.5 14C3.2 12.2 2 9.8 3.2 7.8C5.2 8.2 7.5 10.2 8.8 12.8C7.2 12.6 5.9 13.1 5.5 14Z"
        fill="#FDE68A"
        opacity="0.9"
      />
      <path
        d="M26.5 14C28.8 12.2 30 9.8 28.8 7.8C26.8 8.2 24.5 10.2 23.2 12.8C24.8 12.6 26.1 13.1 26.5 14Z"
        fill="#FDE68A"
        opacity="0.9"
      />
      {/* Main crimson-rose faceted heart */}
      <path
        d="M16 27.5C15.5 27.5 5.5 20.8 5.5 12.8C5.5 8.9 8.5 6 12.1 6C14.1 6 15.4 7 16 8.2C16.6 7 17.9 6 19.9 6C23.5 6 26.5 8.9 26.5 12.8C26.5 20.8 16.5 27.5 16 27.5Z"
        fill="url(#valentineHeartGrad)"
        stroke="#FDE68A"
        strokeWidth="1.5"
      />
      {/* Inner glossy highlight */}
      <path
        d="M10.2 10.3C9.2 11.1 8.8 12.5 9.1 14"
        stroke="#FFF1F2"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.75"
      />
      <defs>
        <linearGradient id="valentineHeartGrad" x1="6" y1="6" x2="26" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FB7185" />
          <stop offset="52%" stopColor="#E11D48" />
          <stop offset="100%" stopColor="#881337" />
        </linearGradient>
      </defs>
    </svg>
  );
}

interface RoseParticle {
  x: number;
  y: number;
  size: number;
  speedY: number;
  speedX: number;
  opacity: number;
  swayPhase: number;
  swaySpeed: number;
  rotation: number;
  rotSpeed: number;
  glowPhase: number;
  kind: 'petal' | 'heart' | 'bokeh';
  tint: string;
}

const ROSE_PETAL_TINTS = [
  '225, 29, 72',   // Deep crimson rose
  '251, 113, 133', // Soft coral pink
  '244, 63, 94',   // Velvet rose red
  '253, 164, 175'  // Blush petal pink
];

const BOKEH_TINTS = [
  '253, 230, 138', // Warm candle gold
  '251, 113, 133', // Soft rose glow
  '254, 215, 170'  // Amber peach light
];

/**
 * 60fps calm, romantic Valentine canvas overlay behind UI (z-[5]):
 * - Gently falling velvet rose petals with organic petal curvature
 * - Softly breathing warm candlelight bokeh orbs (smooth upward float, no frantic zig-zags)
 * - Dreamy translucent floating hearts gliding smoothly upward along wide slow arcs
 */
export function ValentinePetalsCanvas({
  breezeMode = false,
  gustActive = false
}: {
  breezeMode?: boolean;
  gustActive?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const breezeRef = useRef(breezeMode);
  const gustRef = useRef(gustActive);

  useEffect(() => {
    breezeRef.current = breezeMode;
  }, [breezeMode]);

  useEffect(() => {
    gustRef.current = gustActive;
  }, [gustActive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animationFrameId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const maxCount = Math.min(72, Math.max(38, Math.floor((width * height) / 24000)));
    const baseCount = Math.min(48, Math.max(26, Math.floor((width * height) / 34000)));

    const particles: RoseParticle[] = Array.from({ length: maxCount }, (_, idx) => {
      const kind: RoseParticle['kind'] =
        idx % 9 === 0 ? 'heart' : idx % 4 === 0 ? 'bokeh' : 'petal';
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        size:
          kind === 'heart'
            ? 5.2 + Math.random() * 2.8
            : kind === 'bokeh'
              ? 4.0 + Math.random() * 6.5
              : 4.0 + Math.random() * 3.2,
        speedY:
          kind === 'heart'
            ? -(0.16 + Math.random() * 0.16)
            : kind === 'bokeh'
              ? -(0.07 + Math.random() * 0.12)
              : 0.34 + Math.random() * 0.38,
        speedX:
          kind === 'petal'
            ? (Math.random() - 0.35) * 0.16
            : (Math.random() - 0.5) * 0.08,
        opacity:
          kind === 'heart'
            ? 0.22 + Math.random() * 0.2
            : kind === 'bokeh'
              ? 0.16 + Math.random() * 0.22
              : 0.2 + Math.random() * 0.26,
        swayPhase: Math.random() * Math.PI * 2,
        // Much slower, gentler organic oscillation — zero frantic left-right darting
        swaySpeed:
          kind === 'petal'
            ? 0.008 + Math.random() * 0.007
            : 0.005 + Math.random() * 0.005,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: kind === 'petal' ? (Math.random() - 0.5) * 0.015 : 0,
        glowPhase: Math.random() * Math.PI * 2,
        kind,
        tint:
          kind === 'bokeh'
            ? BOKEH_TINTS[idx % BOKEH_TINTS.length]
            : ROSE_PETAL_TINTS[idx % ROSE_PETAL_TINTS.length]
      };
    });

    let windBlend = 0;
    let windWave = 0;

    const drawSoftHeart = (x: number, y: number, r: number, tint: string, alpha: number, tilt: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);

      // Soft warm halo behind floating heart
      const halo = ctx.createRadialGradient(0, r * 0.4, 0, 0, r * 0.4, r * 2.1);
      halo.addColorStop(0, `rgba(${tint}, ${alpha * 0.42})`);
      halo.addColorStop(1, `rgba(${tint}, 0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, r * 0.4, r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      const topCurveHeight = r * 0.32;
      ctx.moveTo(0, topCurveHeight);
      ctx.bezierCurveTo(0, 0, -r, 0, -r, topCurveHeight);
      ctx.bezierCurveTo(-r, (r + topCurveHeight) / 1.8, 0, r * 1.15, 0, r * 1.35);
      ctx.bezierCurveTo(0, r * 1.15, r, (r + topCurveHeight) / 1.8, r, topCurveHeight);
      ctx.bezierCurveTo(r, 0, 0, 0, 0, topCurveHeight);
      ctx.closePath();
      ctx.fillStyle = `rgba(${tint}, ${alpha})`;
      ctx.fill();
      ctx.restore();
    };

    const drawRosePetal = (x: number, y: number, r: number, rot: number, tint: string, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      // Natural curved rose-petal silhouette (tapered base + rounded lobed tip)
      ctx.moveTo(0, r * 0.85);
      ctx.bezierCurveTo(-r * 0.9, r * 0.35, -r * 0.95, -r * 0.65, -r * 0.15, -r * 0.82);
      ctx.quadraticCurveTo(0, -r * 0.55, r * 0.15, -r * 0.82);
      ctx.bezierCurveTo(r * 0.95, -r * 0.65, r * 0.9, r * 0.35, 0, r * 0.85);
      ctx.closePath();
      ctx.fillStyle = `rgba(${tint}, ${alpha})`;
      ctx.fill();
      ctx.restore();
    };

    const drawBokehOrb = (x: number, y: number, r: number, tint: string, alpha: number) => {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r * 1.8);
      grad.addColorStop(0, `rgba(${tint}, ${alpha})`);
      grad.addColorStop(0.45, `rgba(${tint}, ${alpha * 0.45})`);
      grad.addColorStop(1, `rgba(${tint}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.8, 0, Math.PI * 2);
      ctx.fill();
    };

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      const targetWind = gustRef.current ? 1.25 : breezeRef.current ? 0.95 : 0;
      windBlend += (targetWind - windBlend) * 0.035;
      windWave += 0.012;

      const activeCount = windBlend > 0.2 ? particles.length : baseCount;
      const horizontalWind = windBlend * (1.35 + Math.sin(windWave) * 0.35);

      for (let i = 0; i < activeCount; i++) {
        const p = particles[i];
        if (!prefersReducedMotion) {
          p.swayPhase += p.swaySpeed * (1 + windBlend * 0.35);
          p.glowPhase += 0.014;
          p.rotation += p.rotSpeed * (1 + windBlend * 0.6);

          if (p.kind === 'bokeh') {
            p.y += p.speedY;
            p.x += p.speedX + horizontalWind * 0.15 + Math.sin(p.swayPhase) * 0.1;
            if (p.y < -24) {
              p.y = height + 24;
              p.x = Math.random() * width;
            }
          } else if (p.kind === 'heart') {
            p.y += p.speedY * (1 + windBlend * 0.15);
            p.x += p.speedX + horizontalWind * 0.28 + Math.sin(p.swayPhase) * 0.16;
            if (p.y < -22) {
              p.y = height + 22;
              p.x = Math.random() * width;
            }
          } else {
            p.y += p.speedY * (1 + windBlend * 0.28);
            p.x += p.speedX + horizontalWind + Math.sin(p.swayPhase) * (0.28 + windBlend * 0.35);
            if (p.y > height + 18) {
              p.y = -18;
              p.x = Math.random() * width;
            }
          }

          if (p.x > width + 24) p.x = -24;
          else if (p.x < -24) p.x = width + 24;
        }

        if (p.kind === 'heart') {
          const heartTilt = Math.sin(p.swayPhase) * 0.12;
          const pulseAlpha = p.opacity * (0.85 + Math.sin(p.glowPhase) * 0.15);
          drawSoftHeart(p.x, p.y, p.size, p.tint, pulseAlpha, heartTilt);
        } else if (p.kind === 'bokeh') {
          const breathAlpha = p.opacity * (0.65 + 0.35 * Math.sin(p.glowPhase));
          drawBokehOrb(p.x, p.y, p.size, p.tint, breathAlpha);
        } else {
          drawRosePetal(p.x, p.y, p.size, p.rotation, p.tint, p.opacity);
        }
      }

      if (!prefersReducedMotion) {
        animationFrameId = requestAnimationFrame(render);
      }
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full pointer-events-none z-[5]"
      aria-hidden="true"
    />
  );
}

/**
 * Corner Blooming Rose Vines & Gently Swaying Golden-Heart Lockets framing the top-left
 * and top-right corners (never spanning across the center header like Christmas fairy lights).
 */
export function ValentineGarland() {
  return (
    <div
      className="fixed top-0 left-0 right-0 pointer-events-none z-[45] overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Top-Left Blooming Rose Vine & Hanging Heart Locket */}
      <svg
        viewBox="0 0 260 116"
        className="absolute top-0 left-0 w-44 md:w-64 h-auto opacity-90 drop-shadow-[0_4px_14px_rgba(0,0,0,0.55)]"
        fill="none"
      >
        {/* Dark crimson-mahogany curving vines */}
        <path d="M-8 8 Q68 28 144 16 Q196 9 234 26" stroke="#500724" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M-8 8 Q68 28 144 16 Q196 9 234 26" stroke="#9D174D" strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
        <path d="M26 15 Q60 52 106 64" stroke="#500724" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M122 18 Q154 42 182 48" stroke="#500724" strokeWidth="2.3" strokeLinecap="round" />

        {/* Velvet emerald & golden-tinted leaves */}
        <path d="M46 18 Q58 5 70 18 Q58 26 46 18 Z" fill="#15803D" fillOpacity="0.85" />
        <path d="M98 22 Q112 7 123 21 Q110 29 98 22 Z" fill="#166534" fillOpacity="0.9" />
        <path d="M168 18 Q182 5 194 18 Q181 26 168 18 Z" fill="#15803D" fillOpacity="0.82" />
        <path d="M68 48 Q80 35 92 47 Q80 57 68 48 Z" fill="#16A34A" fillOpacity="0.72" />
        <path d="M138 30 Q148 22 156 32 Q146 38 138 30 Z" fill="#FDE68A" fillOpacity="0.55" />

        {/* Layered Crimson Rose #1 */}
        <g transform="translate(36, 26)">
          <circle cx="0" cy="0" r="10.5" fill="#9F1239" />
          <circle cx="-3.5" cy="-2" r="5.5" fill="#E11D48" />
          <circle cx="3.5" cy="-1.5" r="5.5" fill="#F43F5E" />
          <circle cx="0" cy="3.5" r="5.5" fill="#BE123C" />
          <circle cx="0" cy="0" r="3.2" fill="#FDA4AF" />
        </g>

        {/* Blush Rose #2 */}
        <g transform="translate(108, 64)">
          <circle cx="0" cy="0" r="9.5" fill="#BE185D" />
          <circle cx="-3" cy="-2" r="5" fill="#FB7185" />
          <circle cx="3" cy="-1" r="5" fill="#FDA4AF" />
          <circle cx="0" cy="3" r="4.8" fill="#E11D48" />
          <circle cx="0" cy="0" r="2.6" fill="#FFF1F2" />
        </g>

        {/* Rosebud #3 */}
        <g transform="translate(202, 22)">
          <circle cx="0" cy="0" r="7" fill="#9F1239" />
          <circle cx="-2" cy="-1.5" r="4" fill="#FB7185" />
          <circle cx="2" cy="1" r="3.5" fill="#F43F5E" />
          <circle cx="0" cy="0" r="1.8" fill="#FDE68A" />
        </g>

        {/* Swaying Golden Ribbon & Heart Locket #1 */}
        <g transform="translate(64, 30)">
          <g className="valentine-sway">
            <line x1="0" y1="0" x2="0" y2="26" stroke="#FDE68A" strokeWidth="1.2" opacity="0.85" />
            <circle cx="0" cy="12" r="1.4" fill="#FDE68A" />
            <path
              d="M0 39 C-0.5 39 -8.5 33.8 -8.5 28 C-8.5 25 -6 22.8 -3.2 22.8 C-1.6 22.8 -0.4 23.6 0 24.6 C0.4 23.6 1.6 22.8 3.2 22.8 C6 22.8 8.5 25 8.5 28 C8.5 33.8 0.5 39 0 39 Z"
              fill="#E11D48"
              stroke="#FDE68A"
              strokeWidth="1.2"
            />
          </g>
        </g>

        {/* Swaying Mini Golden Heart Pendant #2 */}
        <g transform="translate(152, 22)">
          <g className="valentine-sway" style={{ animationDelay: '1.2s' }}>
            <line x1="0" y1="0" x2="0" y2="20" stroke="#FDA4AF" strokeWidth="1.1" opacity="0.8" />
            <path
              d="M0 30 C-0.3 30 -6 26.2 -6 22 C-6 19.8 -4.2 18.2 -2.2 18.2 C-1 18.2 -0.3 18.8 0 19.6 C0.3 18.8 1 18.2 2.2 18.2 C4.2 18.2 6 19.8 6 22 C6 26.2 0.3 30 0 30 Z"
              fill="#FDE68A"
              stroke="#FB7185"
              strokeWidth="1"
            />
          </g>
        </g>
      </svg>

      {/* Top-Right Mirrored Blooming Rose Vine & Hanging Heart Locket */}
      <svg
        viewBox="0 0 260 116"
        className="hidden md:block absolute top-0 right-0 w-44 md:w-64 h-auto opacity-85 -scale-x-100 drop-shadow-[0_4px_14px_rgba(0,0,0,0.55)]"
        fill="none"
      >
        <path d="M-8 8 Q68 28 144 16 Q196 9 234 26" stroke="#500724" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M-8 8 Q68 28 144 16 Q196 9 234 26" stroke="#9D174D" strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
        <path d="M36 18 Q72 52 114 60" stroke="#500724" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M52 16 Q64 4 74 16 Q62 24 52 16 Z" fill="#15803D" fillOpacity="0.85" />
        <path d="M124 18 Q138 6 148 18 Q136 26 124 18 Z" fill="#166534" fillOpacity="0.85" />

        <g transform="translate(42, 26)">
          <circle cx="0" cy="0" r="10" fill="#9F1239" />
          <circle cx="-3" cy="-2" r="5" fill="#E11D48" />
          <circle cx="3" cy="-1" r="5" fill="#FB7185" />
          <circle cx="0" cy="3" r="4.8" fill="#BE123C" />
          <circle cx="0" cy="0" r="2.8" fill="#FDE68A" />
        </g>

        <g transform="translate(114, 60)">
          <circle cx="0" cy="0" r="9" fill="#BE185D" />
          <circle cx="-2.5" cy="-1.5" r="4.6" fill="#FDA4AF" />
          <circle cx="2.5" cy="1" r="4.6" fill="#F43F5E" />
          <circle cx="0" cy="0" r="2.3" fill="#FFF1F2" />
        </g>

        <g transform="translate(76, 32)">
          <g className="valentine-sway" style={{ animationDelay: '0.7s' }}>
            <line x1="0" y1="0" x2="0" y2="24" stroke="#FDE68A" strokeWidth="1.2" opacity="0.85" />
            <path
              d="M0 37 C-0.5 37 -8 32.2 -8 26.8 C-8 23.8 -5.8 21.8 -3 21.8 C-1.5 21.8 -0.4 22.6 0 23.6 C0.4 22.6 1.5 21.8 3 21.8 C5.8 21.8 8 23.8 8 26.8 C8 32.2 0.5 37 0 37 Z"
              fill="#FB7185"
              stroke="#FDE68A"
              strokeWidth="1.2"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}

/**
 * Romantic bottom velvet rose-garden silhouette strip + ambient warm corner candlelight glow,
 * corner romantic candles, and a wax-sealed Valentine love letter.
 */
export function ValentineRoseStrip() {
  return (
    <>
      {/* Subtle warm romantic candlelight corner vignettes in deep background */}
      <div
        className="fixed inset-0 pointer-events-none z-[1] overflow-hidden"
        aria-hidden="true"
      >
        <div className="absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-rose-600/12 blur-3xl" />
        <div className="absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-amber-500/10 blur-3xl" />
        <div className="absolute -top-28 left-1/2 -translate-x-1/2 w-[520px] h-40 rounded-full bg-pink-600/10 blur-3xl" />
      </div>

      {/* Bottom Velvet Rose Garden + Candlelight Corner Accents */}
      <div
        className="fixed bottom-0 left-0 right-0 h-14 pointer-events-none z-[4] overflow-hidden select-none opacity-75"
        aria-hidden="true"
      >
        <div className="absolute inset-x-0 bottom-0 h-9 bg-gradient-to-t from-rose-950/75 via-pink-950/25 to-transparent" />

        <svg viewBox="0 0 1200 56" preserveAspectRatio="none" className="w-full h-full">
          {/* Dark rosebush foliage silhouettes along bottom edge */}
          <path
            d="M0 56 L0 44 Q32 30 64 46 Q98 28 136 46 Q180 34 220 48 Q268 28 310 47 Q360 32 405 46 Q455 30 500 48 Q550 32 595 46 Q648 28 692 47 Q742 32 786 46 Q836 28 880 48 Q932 30 976 46 Q1024 30 1068 48 Q1118 28 1158 46 Q1182 36 1200 44 L1200 56 Z"
            fill="#4C0519"
            fillOpacity="0.62"
          />

          {/* Scattered Velvet Roses peeking along bottom */}
          <g transform="translate(230, 38)">
            <circle cx="0" cy="0" r="7" fill="#9F1239" />
            <circle cx="-2.2" cy="-1.2" r="3.6" fill="#E11D48" />
            <circle cx="2.2" cy="0.8" r="3.4" fill="#FB7185" />
            <circle cx="0" cy="0" r="1.7" fill="#FDA4AF" />
          </g>
          <g transform="translate(475, 41)">
            <circle cx="0" cy="0" r="6" fill="#BE185D" />
            <circle cx="-1.8" cy="-1" r="3" fill="#FDA4AF" />
            <circle cx="1.8" cy="0.6" r="2.8" fill="#F43F5E" />
          </g>
          <g transform="translate(730, 39)">
            <circle cx="0" cy="0" r="7" fill="#9F1239" />
            <circle cx="-2" cy="-1.2" r="3.5" fill="#F43F5E" />
            <circle cx="2" cy="0.8" r="3.3" fill="#FB7185" />
            <circle cx="0" cy="0" r="1.6" fill="#FDE68A" />
          </g>
          <g transform="translate(970, 40)">
            <circle cx="0" cy="0" r="6.2" fill="#881337" />
            <circle cx="-1.8" cy="-1" r="3.2" fill="#E11D48" />
            <circle cx="1.8" cy="0.8" r="3" fill="#FDA4AF" />
          </g>

          {/* Subtle golden heart buds */}
          <circle cx="355" cy="43" r="1.6" fill="#FDE68A" opacity="0.7" />
          <circle cx="610" cy="42" r="1.8" fill="#FDA4AF" opacity="0.7" />
          <circle cx="855" cy="44" r="1.6" fill="#FDE68A" opacity="0.7" />
        </svg>

        {/* Bottom-Left Glowing Romantic Candle in Golden Holder */}
        <div className="hidden xl:flex items-end absolute bottom-1 left-4">
          <svg viewBox="0 0 36 44" className="w-9 h-11 drop-shadow-[0_0_12px_rgba(251,191,36,0.5)]">
            {/* Warm flame aura */}
            <circle cx="18" cy="11" r="10" fill="#FDE68A" opacity="0.18" className="valentine-candle-flicker" />
            {/* Flame */}
            <path
              d="M18 4 C20.5 8 21.5 11.5 18 14.5 C14.5 11.5 15.5 8 18 4 Z"
              fill="#FDE047"
              className="valentine-candle-flicker"
            />
            <path
              d="M18 7.5 C19.3 9.5 19.6 11.8 18 13.5 C16.4 11.8 16.7 9.5 18 7.5 Z"
              fill="#FFFBEB"
              className="valentine-candle-flicker"
            />
            {/* Rose-cream wax body */}
            <rect x="13" y="15" width="10" height="20" rx="2" fill="#FFE4E6" stroke="#FDA4AF" strokeWidth="1" />
            <path d="M13 18 Q15.5 21 18 18 Q20.5 20 23 17" fill="#FFF1F2" />
            {/* Golden saucer holder */}
            <ellipse cx="18" cy="36" rx="9" ry="2.5" fill="#F59E0B" stroke="#FDE68A" strokeWidth="1" />
            <rect x="15" y="38" width="6" height="3" rx="1" fill="#D97706" />
          </svg>
        </div>

        {/* Bottom-Right Wax-Sealed Love Letter + Mini Candle */}
        <div className="hidden xl:flex items-end gap-1.5 absolute bottom-1 right-4">
          <svg viewBox="0 0 42 30" className="w-10 h-7 drop-shadow-[0_2px_8px_rgba(225,29,72,0.4)]">
            {/* Parchment envelope */}
            <rect x="2" y="4" width="38" height="23" rx="3" fill="#FFF1F2" stroke="#FDA4AF" strokeWidth="1.4" />
            <path d="M3 5 L21 17 L39 5" fill="none" stroke="#FB7185" strokeWidth="1.3" />
            <path d="M3 26 L15 16 M39 26 L27 16" stroke="#FECDD3" strokeWidth="1.1" />
            {/* Crimson wax seal */}
            <circle cx="21" cy="16" r="4.6" fill="#E11D48" stroke="#FDE68A" strokeWidth="1" />
            <path
              d="M21 18.2 C20.8 18.2 18.8 16.9 18.8 15.4 C18.8 14.6 19.4 14 20.1 14 C20.5 14 20.8 14.2 21 14.5 C21.2 14.2 21.5 14 21.9 14 C22.6 14 23.2 14.6 23.2 15.4 C23.2 16.9 21.2 18.2 21 18.2 Z"
              fill="#FFF1F2"
            />
          </svg>
          <svg viewBox="0 0 32 40" className="w-8 h-10 drop-shadow-[0_0_12px_rgba(251,191,36,0.45)]">
            <circle cx="16" cy="10" r="9" fill="#FDE68A" opacity="0.18" className="valentine-candle-flicker" />
            <path
              d="M16 4 C18.2 7.5 19 10.8 16 13.5 C13 10.8 13.8 7.5 16 4 Z"
              fill="#FDE047"
              className="valentine-candle-flicker"
            />
            <rect x="12" y="14" width="8" height="17" rx="2" fill="#FECDD3" stroke="#FB7185" strokeWidth="1" />
            <ellipse cx="16" cy="32" rx="7.5" ry="2.2" fill="#F59E0B" stroke="#FDE68A" strokeWidth="1" />
          </svg>
        </div>
      </div>
    </>
  );
}

/**
 * Custom illustrated SVG Cupid (Cherub) aiming a golden bow with fluttering wings.
 */
function CupidArcherSvg({ className = 'w-20 h-20' }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 84" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="cupidWingGrad" x1="8" y1="8" x2="38" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="100%" stopColor="#FDE68A" />
        </linearGradient>
        <linearGradient id="cupidGoldBow" x1="56" y1="10" x2="84" y2="66" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FEF08A" />
        </linearGradient>
        <linearGradient id="cupidSash" x1="28" y1="36" x2="48" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FB7185" />
          <stop offset="100%" stopColor="#BE123C" />
        </linearGradient>
      </defs>

      {/* Fluttering Angel Wings */}
      <motion.g
        animate={{ rotate: [-5, 7, -5] }}
        transition={{ duration: 0.45, repeat: Infinity, ease: 'easeInOut' }}
        style={{ originX: '34px', originY: '34px' }}
      >
        <path
          d="M35 35 C22 18 8 12 4 20 C8 25 14 27 21 30 C11 29 5 32 7 38 C13 38 20 37 28 38 C19 42 15 47 21 50 C27 48 33 43 36 38 Z"
          fill="url(#cupidWingGrad)"
          stroke="#F59E0B"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </motion.g>

      {/* Halo */}
      <ellipse cx="43" cy="11" rx="9" ry="2.8" stroke="#FDE047" strokeWidth="2" opacity="0.92" />

      {/* Trailing Crimson Scarf / Sash */}
      <path
        d="M30 44 Q18 47 10 55 Q19 56 29 50 Z"
        fill="#E11D48"
        opacity="0.9"
      />

      {/* Cherub Body & Tunic */}
      <path
        d="M34 36 C30 44 30 56 36 62 L48 61 C51 54 51 43 47 36 Z"
        fill="#FFF1F2"
        stroke="#FDA4AF"
        strokeWidth="1.5"
      />
      <path d="M35 38 L47 54 L41 59 L32 45 Z" fill="url(#cupidSash)" />

      {/* Legs */}
      <path d="M36 61 Q31 69 25 71" stroke="#FED7AA" strokeWidth="5" strokeLinecap="round" />
      <path d="M44 61 Q42 70 36 74" stroke="#FDBA74" strokeWidth="5" strokeLinecap="round" />

      {/* Head & Golden Curls */}
      <circle cx="44" cy="26" r="10.5" fill="#FED7AA" stroke="#FDBA74" strokeWidth="1.2" />
      <path
        d="M34 25 C32 18 39 13 46 15 C51 15 55 19 53 24 C49 20 42 20 37 24 Z"
        fill="#FACC15"
        stroke="#CA8A04"
        strokeWidth="1"
      />
      <circle cx="35.5" cy="21" r="3.2" fill="#FDE047" />
      {/* Eye & Rosy Cheek */}
      <circle cx="48.5" cy="25.5" r="1.4" fill="#1F0B16" />
      <ellipse cx="46" cy="28.5" rx="2.3" ry="1.3" fill="#FB7185" opacity="0.65" />

      {/* Forward Arm holding Bow */}
      <path d="M46 40 L64 38" stroke="#FED7AA" strokeWidth="4.6" strokeLinecap="round" />
      {/* Drawing Arm */}
      <path d="M39 42 L51 40" stroke="#FDBA74" strokeWidth="4.2" strokeLinecap="round" />

      {/* Golden Bow & Bowstring */}
      <path
        d="M60 14 Q79 25 79 38 Q79 51 60 62"
        stroke="url(#cupidGoldBow)"
        strokeWidth="3.8"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M60 14 L52 38 L60 62" stroke="#FEF9C3" strokeWidth="1.2" opacity="0.85" />

      {/* Nocked Golden Arrow Ready / Launching */}
      <line x1="52" y1="38" x2="88" y2="38" stroke="#FDE047" strokeWidth="2.4" strokeLinecap="round" />
      {/* Heart Arrowhead */}
      <path
        d="M93 38 C89 35 85 33 83 35.5 C82.3 36.4 83.2 37.5 84.3 38 C83.2 38.5 82.3 39.6 83 40.5 C85 43 89 41 93 38 Z"
        fill="#E11D48"
        stroke="#FDE68A"
        strokeWidth="1"
      />
    </svg>
  );
}

/**
 * Full-screen celebratory Cupid & Golden Arrow Flyby ("STRZAŁ AMORA!")
 * shown on 100% board completion, Valentine pair victory, or Dev preview.
 * Glides cleanly across the top sky with ribbon banner, golden trail, Cupid archer, and leading heart arrow.
 */
export function ValentineCupidFlyby({ show }: { show: boolean }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ x: '-45vw', y: 12, opacity: 0 }}
          animate={{
            x: '115vw',
            y: [12, -16, 6, -12, 4, -8, 0],
            opacity: [0, 1, 1, 1, 1, 0]
          }}
          exit={{ opacity: 0 }}
          transition={{
            x: { duration: 4.8, ease: 'linear' },
            y: { duration: 4.8, ease: 'easeInOut' },
            opacity: { duration: 4.8, times: [0, 0.08, 0.45, 0.85, 0.94, 1] }
          }}
          aria-hidden="true"
          className="fixed top-16 left-0 z-[65] pointer-events-none flex items-center gap-2.5 select-none"
        >
          {/* Silk Crimson & Gold Ribbon Banner */}
          <div className="relative px-5 py-2 rounded-full bg-gradient-to-r from-rose-800/95 via-rose-600/95 to-amber-500/95 border border-amber-200/85 shadow-[0_0_26px_rgba(225,29,72,0.65)] flex items-center gap-2 backdrop-blur-md">
            <ValentineHeartBadge className="w-5 h-5 shrink-0 valentine-heartbeat" />
            <span className="text-xs font-black tracking-[0.2em] text-amber-50 uppercase whitespace-nowrap drop-shadow">
              STRZAŁ AMORA · 100% SERCA
            </span>
          </div>

          {/* Golden Stardust & Floating Mini-Hearts Trail */}
          <div className="flex items-center gap-1.5 drop-shadow-[0_0_10px_rgba(253,224,71,0.85)]">
            <span className="text-xs text-amber-200">✦</span>
            <div className="w-8 h-0.5 bg-gradient-to-r from-amber-300 via-rose-300 to-amber-200 rounded-full" />
            <span className="text-sm text-rose-300">💘</span>
            <div className="w-6 h-0.5 bg-gradient-to-r from-rose-300 to-amber-200 rounded-full" />
          </div>

          {/* Winged Cupid Archer SVG */}
          <CupidArcherSvg className="w-24 h-20 -my-3 drop-shadow-[0_0_22px_rgba(251,113,133,0.7)] shrink-0" />

          {/* Leading Streaking Golden Heart Arrow */}
          <svg viewBox="0 0 96 24" className="w-24 h-6 -ml-2 drop-shadow-[0_0_16px_rgba(253,224,71,0.85)] shrink-0" fill="none">
            <line x1="2" y1="12" x2="78" y2="12" stroke="#FDE047" strokeWidth="2.8" strokeLinecap="round" />
            <line x1="0" y1="7" x2="26" y2="7" stroke="#FDA4AF" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
            <line x1="6" y1="17" x2="32" y2="17" stroke="#FDE68A" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
            {/* Feather fletching */}
            <path d="M4 12 L14 6 L18 12 L14 18 Z" fill="#FB7185" stroke="#FFF1F2" strokeWidth="0.9" />
            {/* Crimson heart tip */}
            <path
              d="M93 12 C86 6 79 4 76 8 C75 9.4 76.5 11.2 78 12 C76.5 12.8 75 14.6 76 16 C79 20 86 18 93 12 Z"
              fill="#E11D48"
              stroke="#FDE68A"
              strokeWidth="1.2"
            />
          </svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Swift 1.5s Golden Arrow streak fired across the upper screen whenever Amor casts `!arrow` in-game.
 */
export function ValentineArrowStrike({ strikeKey }: { strikeKey: number }) {
  return (
    <AnimatePresence>
      {strikeKey > 0 && (
        <motion.div
          key={strikeKey}
          initial={{ x: '-30vw', y: 18, opacity: 0, scale: 0.9 }}
          animate={{
            x: '115vw',
            y: [18, -8, -22],
            opacity: [0, 1, 1, 0],
            scale: [0.95, 1.05, 1]
          }}
          exit={{ opacity: 0 }}
          transition={{ duration: 1.55, ease: 'easeOut' }}
          aria-hidden="true"
          className="fixed top-24 left-0 z-[70] pointer-events-none flex items-center gap-2 select-none"
        >
          <div className="px-3.5 py-1 rounded-full bg-gradient-to-r from-rose-700/90 to-amber-500/90 border border-amber-200/80 shadow-[0_0_20px_rgba(251,191,36,0.55)]">
            <span className="text-[11px] font-black tracking-widest text-amber-50 uppercase whitespace-nowrap">
              🏹 POLE AMORA (+5%)
            </span>
          </div>
          <svg viewBox="0 0 110 26" className="w-28 h-7 drop-shadow-[0_0_14px_rgba(253,224,71,0.9)]" fill="none">
            <line x1="2" y1="13" x2="90" y2="13" stroke="#FDE047" strokeWidth="3" strokeLinecap="round" />
            <line x1="0" y1="7" x2="36" y2="7" stroke="#FDA4AF" strokeWidth="1.3" strokeLinecap="round" opacity="0.75" />
            <line x1="8" y1="19" x2="44" y2="19" stroke="#FDE68A" strokeWidth="1.3" strokeLinecap="round" opacity="0.75" />
            <path d="M5 13 L17 6 L22 13 L17 20 Z" fill="#E11D48" stroke="#FFF1F2" strokeWidth="1" />
            <path
              d="M107 13 C99 6 91 4 88 8.5 C87 10 88.5 12 90.2 13 C88.5 14 87 16 88 17.5 C91 22 99 20 107 13 Z"
              fill="#E11D48"
              stroke="#FDE68A"
              strokeWidth="1.2"
            />
          </svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
