import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';

/**
 * Computes Gregorian Easter Sunday for a given year (Meeus/Jones/Butcher algorithm).
 */
export function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = March, 4 = April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/**
 * Returns the automatic Easter edition window for a given year:
 * 14 days (2 weeks) before Gregorian Easter Sunday through 7 days (1 week) after Easter Sunday.
 */
export function getEasterPeriodWindow(year: number = new Date().getFullYear()): {
  easterSunday: Date;
  start: Date;
  end: Date;
} {
  const easterSunday = getEasterSunday(year);
  const start = new Date(easterSunday.getFullYear(), easterSunday.getMonth(), easterSunday.getDate() - 14, 0, 0, 0, 0);
  const end = new Date(easterSunday.getFullYear(), easterSunday.getMonth(), easterSunday.getDate() + 7, 23, 59, 59, 999);
  return { easterSunday, start, end };
}

/**
 * Checks if a given date falls within the automatic Easter edition window
 * (2 weeks before Easter Sunday through 1 week after Easter Sunday, inclusive).
 */
export function isWithinEasterPeriod(date: Date = new Date()): boolean {
  const { start, end } = getEasterPeriodWindow(date.getFullYear());
  return date >= start && date <= end;
}

export function getEasterSeasonId(date: Date = new Date()): string {
  return String(date.getFullYear());
}

interface SpringParticle {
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
  kind: 'petal' | 'butterfly' | 'dew';
  tint: string;
}

const PETAL_TINTS = [
  '249, 168, 212', // Cherry blossom pink
  '254, 240, 138', // Daffodil yellow
  '216, 180, 254', // Crocus lavender
  '167, 243, 208'  // Fresh mint leaf glow
];

const BUTTERFLY_TINTS = [
  '250, 204, 21',  // Brimstone yellow butterfly
  '244, 114, 182', // Pink spring butterfly
  '192, 132, 252'  // Violet butterfly
];

/**
 * 60fps spring canvas overlay: drifting cherry/daffodil blossom petals,
 * fluttering pastel butterflies, and shimmering Śmigus-Dyngus water dew drops.
 */
export function EasterSpringParticles({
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

    let animationFrameId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const maxCount = Math.min(95, Math.max(50, Math.floor((width * height) / 19000)));
    const baseCount = Math.min(62, Math.max(36, Math.floor((width * height) / 28000)));

    const particles: SpringParticle[] = Array.from({ length: maxCount }, (_, idx) => {
      const kind: SpringParticle['kind'] =
        idx % 9 === 0 ? 'butterfly' : idx % 5 === 0 ? 'dew' : 'petal';
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        size: kind === 'butterfly' ? 4.5 + Math.random() * 2.5 : kind === 'dew' ? 1.5 + Math.random() * 1.6 : 2.8 + Math.random() * 2.8,
        speedY: kind === 'butterfly' ? -(0.22 + Math.random() * 0.35) : kind === 'dew' ? 0.65 + Math.random() * 0.7 : 0.34 + Math.random() * 0.62,
        speedX: kind === 'butterfly' ? (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.4) : (Math.random() - 0.5) * 0.35,
        opacity: kind === 'butterfly' ? 0.5 + Math.random() * 0.3 : kind === 'dew' ? 0.32 + Math.random() * 0.35 : 0.24 + Math.random() * 0.35,
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: kind === 'butterfly' ? 0.08 + Math.random() * 0.05 : 0.012 + Math.random() * 0.016,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.03,
        kind,
        tint: kind === 'butterfly' ? BUTTERFLY_TINTS[idx % BUTTERFLY_TINTS.length] : PETAL_TINTS[idx % PETAL_TINTS.length]
      };
    });

    let windBlend = 0;
    let windWave = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      const targetWind = gustRef.current ? 1.35 : breezeRef.current ? 1.0 : 0;
      windBlend += (targetWind - windBlend) * 0.04;
      windWave += 0.018;

      const activeCount = windBlend > 0.2 ? particles.length : baseCount;
      const horizontalWind = windBlend * (1.75 + Math.sin(windWave) * 0.6);

      for (let i = 0; i < activeCount; i++) {
        const p = particles[i];
        p.swayPhase += p.swaySpeed * (1 + windBlend * 0.45);
        p.rotation += p.rotSpeed * (1 + windBlend);

        if (p.kind === 'butterfly') {
          p.y += p.speedY + Math.sin(p.swayPhase * 0.45) * 0.4;
          p.x += p.speedX + horizontalWind * 0.4;
          if (p.y < -18) {
            p.y = height + 18;
            p.x = Math.random() * width;
          }
        } else {
          p.y += p.speedY * (1 + windBlend * 0.32);
          p.x += p.speedX + horizontalWind + Math.sin(p.swayPhase) * (0.42 + windBlend * 0.5);
          if (p.y > height + 14) {
            p.y = -14;
            p.x = Math.random() * width;
          }
        }

        if (p.x > width + 18) p.x = -18;
        else if (p.x < -18) p.x = width + 18;

        if (p.kind === 'butterfly') {
          // Animated 2-wing butterfly silhouette
          const flap = 0.35 + 0.65 * Math.abs(Math.sin(p.swayPhase));
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.sin(p.swayPhase * 0.2) * 0.25);
          ctx.fillStyle = `rgba(${p.tint}, ${p.opacity})`;
          // Left wing
          ctx.beginPath();
          ctx.ellipse(-p.size * 0.55 * flap, -p.size * 0.15, p.size * 0.65 * flap, p.size * 0.85, -0.35, 0, Math.PI * 2);
          ctx.fill();
          // Right wing
          ctx.beginPath();
          ctx.ellipse(p.size * 0.55 * flap, -p.size * 0.15, p.size * 0.65 * flap, p.size * 0.85, 0.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (p.kind === 'dew') {
          // Sparkling Śmigus-Dyngus water droplet
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(125, 211, 252, ${p.opacity * (0.7 + windBlend * 0.3)})`;
          ctx.fill();
        } else {
          // Blossom petal
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${p.tint}, ${p.opacity})`;
          ctx.fill();
          ctx.restore();
        }
      }

      animationFrameId = requestAnimationFrame(render);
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
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-[5]"
    />
  );
}

/**
 * Corner Pussy-Willow Branches ("Bazie"), Daffodils ("Żonkile"), and Cherry Blossoms
 * framing only the top-left and top-right corners (zero Christmas-style string lights across the header!).
 */
export function EasterGarland() {
  return (
    <div aria-hidden="true" className="fixed top-0 left-0 right-0 pointer-events-none z-[45] overflow-hidden select-none">
      {/* Top-left willow twig with pussy-willows (bazie) & yellow daffodil */}
      <svg
        viewBox="0 0 260 110"
        className="absolute top-0 left-0 w-44 md:w-64 h-auto opacity-85 drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)]"
        fill="none"
      >
        {/* Main arching willow branch */}
        <path d="M-8 6 Q70 28 148 16 Q198 10 236 28" stroke="#78350F" strokeWidth="4" strokeLinecap="round" />
        <path d="M24 14 Q62 56 108 66" stroke="#92400E" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M118 18 Q154 44 186 52" stroke="#92400E" strokeWidth="2.4" strokeLinecap="round" />

        {/* Fresh spring green leaves */}
        <path d="M44 18 Q56 4 68 18 Q56 26 44 18 Z" fill="#4ADE80" fillOpacity="0.85" />
        <path d="M98 22 Q112 8 122 22 Q110 28 98 22 Z" fill="#22C55E" fillOpacity="0.85" />
        <path d="M168 18 Q182 4 192 18 Q180 26 168 18 Z" fill="#4ADE80" fillOpacity="0.85" />
        <path d="M74 52 Q84 38 96 50 Q84 60 74 52 Z" fill="#34D399" fillOpacity="0.8" />

        {/* Fluffy white-silver Pussy Willows ("Bazie") */}
        <g className="easter-sway">
          <ellipse cx="32" cy="24" rx="5.5" ry="8" transform="rotate(20 32 24)" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1" />
          <ellipse cx="64" cy="40" rx="5" ry="7.5" transform="rotate(-15 64 40)" fill="#E2E8F0" stroke="#CBD5E1" strokeWidth="1" />
          <ellipse cx="92" cy="60" rx="5.5" ry="8" transform="rotate(25 92 60)" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
          <ellipse cx="142" cy="14" rx="5" ry="7.5" transform="rotate(12 142 14)" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1" />
          <ellipse cx="176" cy="46" rx="5" ry="7.5" transform="rotate(-22 176 46)" fill="#E2E8F0" stroke="#CBD5E1" strokeWidth="1" />
          <ellipse cx="222" cy="24" rx="4.5" ry="7" transform="rotate(30 222 24)" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
        </g>

        {/* Yellow Daffodil (Żonkil) */}
        <g transform="translate(116, 62)">
          <circle cx="0" cy="-9" r="5.5" fill="#FEF08A" />
          <circle cx="9" cy="-2" r="5.5" fill="#FDE047" />
          <circle cx="5" cy="8" r="5.5" fill="#FEF08A" />
          <circle cx="-5" cy="8" r="5.5" fill="#FDE047" />
          <circle cx="-9" cy="-2" r="5.5" fill="#FEF08A" />
          <circle cx="0" cy="0" r="5.2" fill="#F97316" stroke="#EA580C" strokeWidth="1" />
        </g>

        {/* Pink Spring Blossom */}
        <g transform="translate(198, 22)">
          <circle cx="0" cy="-6" r="4" fill="#FBCFE8" />
          <circle cx="6" cy="0" r="4" fill="#F9A8D4" />
          <circle cx="0" cy="6" r="4" fill="#FBCFE8" />
          <circle cx="-6" cy="0" r="4" fill="#F9A8D4" />
          <circle cx="0" cy="0" r="2.6" fill="#FACC15" />
        </g>

        {/* Fluttering Butterfly perched near branch */}
        <g transform="translate(148, 48)" className="easter-flutter">
          <ellipse cx="-5" cy="-2" rx="5" ry="6.5" transform="rotate(-20 -5 -2)" fill="#C084FC" fillOpacity="0.9" />
          <ellipse cx="5" cy="-2" rx="5" ry="6.5" transform="rotate(20 5 -2)" fill="#E879F9" fillOpacity="0.9" />
          <rect x="-1" y="-6" width="2" height="10" rx="1" fill="#1E1B4B" />
        </g>
      </svg>

      {/* Top-right mirrored willow twig with pussy-willows (bazie) & blossoms */}
      <svg
        viewBox="0 0 260 110"
        className="hidden md:block absolute top-0 right-0 w-44 md:w-64 h-auto opacity-80 -scale-x-100 drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)]"
        fill="none"
      >
        <path d="M-8 6 Q70 28 148 16 Q198 10 236 28" stroke="#78350F" strokeWidth="4" strokeLinecap="round" />
        <path d="M36 16 Q72 52 114 60" stroke="#92400E" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M52 16 Q64 4 74 16 Q62 24 52 16 Z" fill="#4ADE80" fillOpacity="0.85" />
        <path d="M124 18 Q138 6 148 18 Q136 26 124 18 Z" fill="#34D399" fillOpacity="0.85" />
        <ellipse cx="42" cy="28" rx="5" ry="7.5" transform="rotate(18 42 28)" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1" />
        <ellipse cx="86" cy="48" rx="5.5" ry="8" transform="rotate(-16 86 48)" fill="#E2E8F0" stroke="#CBD5E1" strokeWidth="1" />
        <ellipse cx="164" cy="18" rx="5" ry="7.5" transform="rotate(16 164 18)" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
        <ellipse cx="218" cy="24" rx="4.5" ry="7" transform="rotate(28 218 24)" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1" />
        <g transform="translate(116, 60)">
          <circle cx="0" cy="-8" r="5" fill="#FEF08A" />
          <circle cx="8" cy="-2" r="5" fill="#FDE047" />
          <circle cx="4" cy="7" r="5" fill="#FEF08A" />
          <circle cx="-4" cy="7" r="5" fill="#FDE047" />
          <circle cx="-8" cy="-2" r="5" fill="#FEF08A" />
          <circle cx="0" cy="0" r="4.8" fill="#F97316" />
        </g>
      </svg>
    </div>
  );
}

/**
 * Subtle grassy meadow border along the bottom of the screen with painted Easter eggs,
 * daisies, and a peeking pixel Easter chick on the bottom-right.
 */
export function EasterMeadowStrip() {
  return (
    <div
      aria-hidden="true"
      className="fixed bottom-0 left-0 right-0 h-14 pointer-events-none z-[4] overflow-hidden select-none opacity-65"
    >
      {/* Subtle meadow gradient mist */}
      <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-emerald-950/70 via-emerald-900/20 to-transparent" />

      {/* Scattered hidden painted eggs & daisies peeking out along bottom edge */}
      <svg viewBox="0 0 1200 56" preserveAspectRatio="none" className="w-full h-full">
        {/* Soft grass silhouette blades */}
        <path
          d="M0 56 L0 42 Q25 28 45 46 Q68 24 92 48 Q120 30 146 46 Q180 26 210 48 Q250 32 280 48 Q330 22 360 48 Q405 30 435 46 Q480 28 512 48 Q560 26 595 48 Q640 32 678 46 Q725 24 762 48 Q810 30 850 48 Q900 24 938 46 Q990 32 1030 48 Q1075 26 1112 46 Q1155 30 1200 44 L1200 56 Z"
          fill="#065F46"
          fillOpacity="0.6"
        />
        {/* Hidden Painted Egg 1 (Rose/Gold) */}
        <g transform="translate(260, 26)">
          <ellipse cx="10" cy="14" rx="9" ry="12" fill="#F472B6" stroke="#9D174D" strokeWidth="1.2" />
          <path d="M2 14 H18" stroke="#FDE047" strokeWidth="2.2" />
          <circle cx="7" cy="9" r="1.5" fill="#FBCFE8" />
          <circle cx="13" cy="19" r="1.5" fill="#FBCFE8" />
        </g>
        {/* Daisy 1 */}
        <g transform="translate(450, 34)">
          <circle cx="0" cy="-5" r="3" fill="#FFFFFF" />
          <circle cx="5" cy="0" r="3" fill="#FFFFFF" />
          <circle cx="0" cy="5" r="3" fill="#FFFFFF" />
          <circle cx="-5" cy="0" r="3" fill="#FFFFFF" />
          <circle cx="0" cy="0" r="2.2" fill="#FACC15" />
        </g>
        {/* Hidden Painted Egg 2 (Violet/Mint) */}
        <g transform="translate(740, 28)">
          <ellipse cx="10" cy="14" rx="9" ry="12" fill="#A78BFA" stroke="#5B21B6" strokeWidth="1.2" />
          <path d="M2 13 L7 16 L13 12 L18 15" stroke="#6EE7B7" strokeWidth="2" fill="none" />
        </g>
        {/* Hidden Painted Egg 3 (Golden) */}
        <g transform="translate(965, 25)">
          <ellipse cx="10" cy="14" rx="9" ry="12" fill="#FACC15" stroke="#B45309" strokeWidth="1.2" />
          <path d="M2 15 H18" stroke="#EC4899" strokeWidth="2" />
          <circle cx="10" cy="9" r="1.8" fill="#FEF9C3" />
        </g>
        {/* Daisy 2 */}
        <g transform="translate(1085, 34)">
          <circle cx="0" cy="-5" r="3" fill="#FEF08A" />
          <circle cx="5" cy="0" r="3" fill="#FEF08A" />
          <circle cx="0" cy="5" r="3" fill="#FEF08A" />
          <circle cx="-5" cy="0" r="3" fill="#FEF08A" />
          <circle cx="0" cy="0" r="2.2" fill="#EA580C" />
        </g>
      </svg>

      {/* Cute Pixel Easter Chick peeking out of cracked eggshell on bottom-right */}
      <div className="hidden xl:flex items-end absolute bottom-1 right-4">
        <svg viewBox="0 0 24 24" shapeRendering="crispEdges" className="w-12 h-12 drop-shadow-[0_0_10px_rgba(253,224,71,0.5)]">
          {/* Yellow chick head & crest */}
          <rect x="10" y="3" width="4" height="2" fill="#FACC15" />
          <rect x="8" y="5" width="8" height="2" fill="#FDE047" />
          <rect x="7" y="7" width="10" height="6" fill="#FDE047" />
          {/* Eyes & orange beak */}
          <rect x="9" y="8" width="1.5" height="1.5" fill="#090D16" />
          <rect x="14" y="8" width="1.5" height="1.5" fill="#090D16" />
          <rect x="11" y="10" width="2" height="1.5" fill="#F97316" />
          {/* Cracked white eggshell bottom */}
          <rect x="6" y="13" width="2" height="2" fill="#F8FAFC" />
          <rect x="10" y="13" width="4" height="2" fill="#F8FAFC" />
          <rect x="16" y="13" width="2" height="2" fill="#F8FAFC" />
          <rect x="6" y="15" width="12" height="5" fill="#F8FAFC" />
          <rect x="7" y="20" width="10" height="2" fill="#E2E8F0" />
        </svg>
      </div>
    </div>
  );
}

/**
 * Crisp Golden Painted Easter Egg icon for seasonal rankings, lobby badges, and dev controls.
 */
export function EasterEggBadge({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M16 3C10.5 3 6 12.2 6 19.5C6 25.3 10.4 29 16 29C21.6 29 26 25.3 26 19.5C26 12.2 21.5 3 16 3Z"
        fill="#FACC15"
        stroke="#B45309"
        strokeWidth="1.6"
      />
      <path
        d="M7.6 15.5L11.5 13L16 16L20.5 13L24.4 15.5"
        stroke="#059669"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7 20.5H25"
        stroke="#EC4899"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="16" cy="9.5" r="1.6" fill="#FEF08A" />
      <circle cx="11.5" cy="24" r="1.3" fill="#A7F3D0" />
      <circle cx="20.5" cy="24" r="1.3" fill="#DDD6FE" />
    </svg>
  );
}

const BUNNY_HOP_PALETTE: Record<string, string> = {
  K: '#090D16',
  W: '#F8FAFC',
  w: '#CBD5E1',
  P: '#F9A8D4',
  p: '#EC4899',
  G: '#34D399',
  g: '#059669',
  Y: '#FACC15',
  y: '#CA8A04',
  B: '#78350F',
  b: '#B45309'
};

const BUNNY_HOP_GRID: string[] = [
  '.....KK....KK...',
  '....KWWK..KWWK..',
  '....KWPK..KWPK..',
  '....KWWK..KWWK..',
  '....KWWKKKKWWK..',
  '...KWWWWWWWWWWK.',
  '...KWWKWWWWKWWK.',
  '...KWWWWPPWWWWK.',
  '....KWWwwwwWWK..',
  '..KK.KGGGGGGK...',
  '.KWWKGGGGGGGGK..',
  '..KKKGGYYYYGGK..',
  '....KGGGGGGGGK..',
  '....KWWWWWWWWK..',
  '...KWWWK..KWWWK.',
  '...KKKK....KKKK.'
];

export function PixelEasterBunny({ className = 'w-14 h-14' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
      {BUNNY_HOP_GRID.map((row, y) =>
        Array.from(row).map((ch, x) => {
          const fill = BUNNY_HOP_PALETTE[ch];
          if (!fill) return null;
          return <rect key={`${y}-${x}`} x={x} y={y} width={1} height={1} fill={fill} />;
        })
      )}
    </svg>
  );
}

/**
 * Animated Easter Bunny hopping across the screen on 100% board completion (or Dev preview).
 */
export function EasterBunnyHop({ show }: { show: boolean }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ x: '-38vw', y: 10, opacity: 0 }}
          animate={{
            x: '112vw',
            y: [10, -24, 8, -22, 8, -18, 6, -20, 4],
            opacity: [0, 1, 1, 1, 1, 0]
          }}
          exit={{ opacity: 0 }}
          transition={{
            x: { duration: 6.2, ease: 'linear' },
            y: { duration: 6.2, ease: 'easeInOut' },
            opacity: { duration: 6.2, times: [0, 0.08, 0.45, 0.85, 0.94, 1] }
          }}
          aria-hidden="true"
          className="fixed top-20 left-0 z-[65] pointer-events-none flex items-center gap-3 select-none"
        >
          {/* Floating Egg Trail Banner */}
          <div className="px-4 py-1.5 rounded-full bg-gradient-to-r from-violet-700/95 via-fuchsia-600/95 to-amber-500/95 border border-amber-200/80 shadow-[0_0_24px_rgba(250,204,21,0.55)] flex items-center gap-2 backdrop-blur-md">
            <span className="text-xs font-black tracking-widest text-amber-100 uppercase whitespace-nowrap drop-shadow">
              🐣 WESOŁYCH ŚWIĄT! 100% PLANSZY! 🥚
            </span>
          </div>

          {/* Trailing Painted Eggs */}
          <div className="flex items-center gap-1.5">
            <EasterEggBadge className="w-6 h-6 drop-shadow-[0_0_8px_rgba(250,204,21,0.75)]" />
            <div className="w-5 h-0.5 bg-gradient-to-r from-amber-300 to-pink-300" />
          </div>

          {/* Hopping Pixel Bunny */}
          <div className="relative drop-shadow-[0_0_18px_rgba(249,168,212,0.75)]">
            <PixelEasterBunny className="w-16 h-16 -scale-x-100" />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Progressive Easter Basket ("Święconka", stages 0..10):
 * includes painted eggs, pussy-willow twigs ("bazie"), Easter Babka cake,
 * Easter Lamb with red banner ("Baranek"), peeking yellow Chick, and Pixel Bunny!
 */
export function EasterGrowingBasket({
  stage,
  maxStage = 10,
  variant = 'background'
}: {
  stage: number;
  maxStage?: number;
  variant?: 'lobby' | 'background';
}) {
  const clamped = Math.max(0, Math.min(maxStage, stage));
  const isBg = variant === 'background';

  return (
    <div
      className={
        isBg
          ? 'fixed bottom-4 left-3 z-[4] pointer-events-none select-none opacity-75 hidden xl:flex flex-col items-center'
          : 'relative flex flex-col items-center select-none'
      }
      aria-hidden={isBg ? 'true' : undefined}
    >
      <div className="flex items-end justify-center gap-1">
        <svg
          viewBox="0 0 220 195"
          className={isBg ? 'w-44 h-40 drop-shadow-[0_0_24px_rgba(250,204,21,0.28)] shrink-0' : 'w-32 h-28 drop-shadow-[0_0_18px_rgba(250,204,21,0.3)]'}
          fill="none"
        >
          {/* Meadow grass mound */}
          <ellipse cx="110" cy="174" rx="82" ry="12" fill="#065F46" fillOpacity="0.7" />
          <path d="M40 172 L45 156 L50 172 M64 174 L68 158 L72 174 M146 174 L150 158 L154 174 M168 172 L173 156 L178 172" stroke="#4ADE80" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />

          {/* Stage 5+: Pussy-willow twigs ("bazie") rising behind basket */}
          {clamped >= 5 && (
            <g>
              <path d="M58 124 Q42 74 36 38" stroke="#92400E" strokeWidth="2.5" strokeLinecap="round" />
              <ellipse cx="46" cy="92" rx="4.2" ry="6.2" transform="rotate(-20 46 92)" fill="#E2E8F0" />
              <ellipse cx="40" cy="68" rx="4.2" ry="6.2" transform="rotate(-15 40 68)" fill="#F8FAFC" />
              <ellipse cx="37" cy="46" rx="3.8" ry="5.5" transform="rotate(-10 37 46)" fill="#E2E8F0" />
            </g>
          )}
          {clamped >= 6 && (
            <g>
              <path d="M156 124 Q172 76 178 42" stroke="#92400E" strokeWidth="2.5" strokeLinecap="round" />
              <ellipse cx="166" cy="92" rx="4.2" ry="6.2" transform="rotate(20 166 92)" fill="#E2E8F0" />
              <ellipse cx="172" cy="68" rx="4.2" ry="6.2" transform="rotate(15 172 68)" fill="#F8FAFC" />
              {/* Spring tulips */}
              <path d="M26 172 V148" stroke="#22C55E" strokeWidth="2.2" />
              <path d="M19 148 Q26 134 33 148 Q26 153 19 148 Z" fill="#FACC15" />
              <path d="M192 172 V150" stroke="#22C55E" strokeWidth="2.2" />
              <path d="M185 150 Q192 136 199 150 Q192 155 185 150 Z" fill="#F472B6" />
            </g>
          )}

          {/* Basket Back Handle */}
          <path
            d="M58 118 C58 54 162 54 162 118"
            stroke="#92400E"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <path
            d="M58 118 C58 54 162 54 162 118"
            stroke="#F59E0B"
            strokeWidth="3.5"
            strokeDasharray="6 6"
            strokeLinecap="round"
          />

          {/* Stage 9: Pink Bow on Handle */}
          {clamped >= 9 && (
            <g>
              <path d="M110 69 L95 60 L97 74 Z" fill="#F472B6" stroke="#BE185D" strokeWidth="1" />
              <path d="M110 69 L125 60 L123 74 Z" fill="#F472B6" stroke="#BE185D" strokeWidth="1" />
              <circle cx="110" cy="69" r="4.2" fill="#FACC15" stroke="#B45309" strokeWidth="1" />
            </g>
          )}

          {/* Progressive Painted Eggs inside basket */}
          {clamped >= 1 && (
            <g>
              <ellipse cx="78" cy="114" rx="13" ry="18" transform="rotate(-12 78 114)" fill="#34D399" stroke="#047857" strokeWidth="1.4" />
              <path d="M68 114 H88" stroke="#A7F3D0" strokeWidth="2.2" />
            </g>
          )}
          {clamped >= 2 && (
            <g>
              <ellipse cx="140" cy="114" rx="13" ry="18" transform="rotate(14 140 114)" fill="#F472B6" stroke="#BE185D" strokeWidth="1.4" />
              <circle cx="137" cy="107" r="2.2" fill="#FBCFE8" />
              <circle cx="144" cy="116" r="2.2" fill="#FBCFE8" />
            </g>
          )}
          {clamped >= 3 && (
            <g>
              {/* Frosted Easter Babka cake inside basket */}
              <path d="M84 120 L90 92 Q100 84 110 92 L116 120 Z" fill="#D97706" stroke="#92400E" strokeWidth="1.4" />
              <path d="M89 96 Q95 102 100 96 Q105 102 111 96 Q105 86 95 86 Z" fill="#FFFFFF" />
            </g>
          )}
          {clamped >= 4 && (
            <g>
              <ellipse cx="122" cy="108" rx="12" ry="17" transform="rotate(6 122 108)" fill="#A78BFA" stroke="#6D28D9" strokeWidth="1.4" />
              <path d="M112 106 L122 110 L132 106" stroke="#DDD6FE" strokeWidth="2" fill="none" />
            </g>
          )}
          {clamped >= 7 && (
            <g>
              {/* Radiant Golden Egg */}
              <ellipse cx="108" cy="99" rx="14" ry="20" fill="#FACC15" stroke="#B45309" strokeWidth="1.6" />
              <path d="M97 97 L103 101 L108 96 L113 101 L119 97" stroke="#FEF08A" strokeWidth="2.2" fill="none" />
              <circle cx="108" cy="88" r="2" fill="#FFFFFF" />
            </g>
          )}
          {clamped >= 8 && (
            <g>
              {/* Cute peeking yellow Chick */}
              <circle cx="144" cy="96" r="10" fill="#FDE047" stroke="#CA8A04" strokeWidth="1.4" />
              <circle cx="141" cy="94" r="1.4" fill="#090D16" />
              <circle cx="147" cy="94" r="1.4" fill="#090D16" />
              <path d="M142 97 L146 97 L144 100 Z" fill="#F97316" />
            </g>
          )}

          {/* White lace napkin trim ("serwetka") draping over rim */}
          <path
            d="M52 118 Q68 128 84 118 Q100 128 110 118 Q122 128 136 118 Q152 128 168 118 L164 114 H56 Z"
            fill="#F8FAFC"
            fillOpacity="0.92"
          />

          {/* Woven Wicker Basket Front */}
          <path
            d="M50 118 H170 L154 168 C152 173 146 175 140 175 H80 C74 175 68 173 66 168 Z"
            fill="#B45309"
            stroke="#78350F"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="46" y="114" width="128" height="10" rx="5" fill="#D97706" stroke="#78350F" strokeWidth="2" />
          <path d="M56 136 H164 M60 150 H160 M64 163 H156" stroke="#92400E" strokeWidth="2.2" />
          <path d="M78 124 L82 174 M100 124 L101 174 M120 124 L119 174 M142 124 L138 174" stroke="#92400E" strokeWidth="2" />

          {/* Stage 8+: Little Easter Sugar Lamb ("Baranek") with red cross flag beside basket */}
          {clamped >= 8 && (
            <g transform="translate(18, 134)">
              <circle cx="16" cy="22" r="8" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
              <circle cx="10" cy="20" r="6" fill="#FFFFFF" />
              <circle cx="22" cy="20" r="6" fill="#FFFFFF" />
              <circle cx="25" cy="14" r="5" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
              <circle cx="26.5" cy="13.5" r="1" fill="#090D16" />
              {/* Little red Easter flag */}
              <line x1="16" y1="6" x2="16" y2="24" stroke="#FDE047" strokeWidth="1.5" />
              <rect x="16" y="6" width="10" height="6" fill="#EF4444" />
              <path d="M21 7 V11 M19 9 H23" stroke="#FFFFFF" strokeWidth="1.2" />
            </g>
          )}

          {/* Stage 10: Proud Pixel Bunny next to brimming basket + sparkles */}
          {clamped >= 10 && (
            <g>
              <g transform="translate(156, 120) scale(3.2)">
                {BUNNY_HOP_GRID.map((row, y) =>
                  Array.from(row).map((ch, x) => {
                    const fill = BUNNY_HOP_PALETTE[ch];
                    if (!fill) return null;
                    return <rect key={`b-${y}-${x}`} x={x} y={y} width={1} height={1} fill={fill} />;
                  })
                )}
              </g>
              <circle cx="110" cy="48" r="3" fill="#FDE047" className="holiday-bulb" />
              <circle cx="54" cy="80" r="2.5" fill="#F9A8D4" className="holiday-bulb" />
              <circle cx="168" cy="82" r="2.5" fill="#6EE7B7" className="holiday-bulb" />
            </g>
          )}
        </svg>
      </div>

      {isBg && (
        <div className="mt-0.5 px-2.5 py-0.5 rounded-full bg-black/60 border border-amber-300/40 text-[9px] font-black text-amber-200 tracking-wider uppercase">
          🧺 ŚWIĘCONKA {clamped}/{maxStage}
        </div>
      )}
    </div>
  );
}

/**
 * Animated hopping & progressively rotting/cracking Easter Egg Bomb widget for the Arena HUD.
 * Escalates hop speed, wobble, shell cracks, rotten lime tint, stink fumes, and orbiting flies as timer drops.
 */
export function EasterBombEgg({
  secondsLeft,
  maxSeconds = 45,
  holderName,
  className = ''
}: {
  secondsLeft: number;
  maxSeconds?: number;
  holderName: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(maxSeconds, secondsLeft));
  const isPanic = clamped < 10;
  const isWarning = clamped >= 10 && clamped <= 22;

  const hopDuration = isPanic ? 0.34 : isWarning ? 0.55 : 0.9;
  const hopHeight = isPanic ? -10 : isWarning ? -6 : -3;

  return (
    <div className={`flex items-center gap-3 select-none ${className}`}>
      {/* Hopping / Shaking Bomb Egg SVG */}
      <div className="relative w-12 h-14 flex items-center justify-center shrink-0">
        {/* Toxic green stink glow behind egg */}
        <motion.div
          animate={{
            scale: isPanic ? [1, 1.32, 1] : isWarning ? [1, 1.15, 1] : [0.95, 1.04, 0.95],
            opacity: isPanic ? [0.55, 0.9, 0.55] : isWarning ? [0.3, 0.55, 0.3] : [0.15, 0.25, 0.15]
          }}
          transition={{ duration: hopDuration * 1.4, repeat: Infinity, ease: 'easeInOut' }}
          className={`absolute inset-1 rounded-full blur-md pointer-events-none ${
            isPanic ? 'bg-lime-400/60' : isWarning ? 'bg-amber-400/45' : 'bg-violet-400/35'
          }`}
        />

        {/* Animated Stink Fume Waves rising from top */}
        {(isWarning || isPanic) && (
          <div className="absolute -top-3 inset-x-0 flex justify-center gap-1.5 pointer-events-none">
            {[0, 1, 2].map((idx) => (
              <motion.svg
                key={`fume-${idx}`}
                viewBox="0 0 12 20"
                className="w-2.5 h-4 overflow-visible"
                animate={{
                  y: [3, -6, -12],
                  opacity: [0, isPanic ? 0.95 : 0.65, 0],
                  x: [0, idx % 2 === 0 ? -2 : 2, 0]
                }}
                transition={{
                  duration: isPanic ? 0.9 : 1.4,
                  repeat: Infinity,
                  delay: idx * 0.25,
                  ease: 'easeOut'
                }}
              >
                <path
                  d="M6 18 Q2 13 6 9 Q10 5 6 1"
                  stroke={isPanic ? '#A3E635' : '#84CC16'}
                  strokeWidth="2"
                  strokeLinecap="round"
                  fill="none"
                />
              </motion.svg>
            ))}
          </div>
        )}

        {/* Orbiting Stink Flies when rotting */}
        {(isWarning || isPanic) && (
          <>
            <motion.div
              animate={{
                x: [-14, 15, 10, -14],
                y: [-8, -14, 4, -8]
              }}
              transition={{ duration: isPanic ? 1.1 : 1.9, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute w-1.5 h-1.5 rounded-full bg-neutral-950 border border-lime-300/80 shadow-[0_0_4px_#a3e635] pointer-events-none z-20"
            />
            {isPanic && (
              <motion.div
                animate={{
                  x: [14, -12, -16, 14],
                  y: [4, -12, 8, 4]
                }}
                transition={{ duration: 0.95, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
                className="absolute w-1.5 h-1.5 rounded-full bg-neutral-950 border border-lime-300/80 shadow-[0_0_4px_#a3e635] pointer-events-none z-20"
              />
            )}
          </>
        )}

        {/* Jumping Egg Body */}
        <motion.div
          animate={{
            y: [0, hopHeight, 0],
            rotate: isPanic ? [-9, 9, -7, 7, 0] : isWarning ? [-5, 5, 0] : [-2, 2, 0],
            scaleY: [1, 1.07, 0.94, 1],
            scaleX: [1, 0.95, 1.06, 1]
          }}
          transition={{ duration: hopDuration, repeat: Infinity, ease: 'easeInOut' }}
          className="relative z-10"
        >
          <svg viewBox="0 0 40 48" className="w-10 h-12 drop-shadow-[0_4px_10px_rgba(0,0,0,0.75)]" fill="none">
            <defs>
              <linearGradient id="easterBombShell" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={isPanic ? '#BEF264' : isWarning ? '#FDE047' : '#FEF08A'} />
                <stop offset="55%" stopColor={isPanic ? '#65A30D' : isWarning ? '#84CC16' : '#F59E0B'} />
                <stop offset="100%" stopColor={isPanic ? '#3F6212' : isWarning ? '#4D7C0F' : '#B45309'} />
              </linearGradient>
            </defs>

            {/* Spark / Fuse sticking out of top crack */}
            <path d="M20 7 Q23 2 28 3" stroke="#78350F" strokeWidth="2.2" strokeLinecap="round" />
            <motion.circle
              cx="29"
              cy="3"
              r="2.6"
              fill={isPanic ? '#EF4444' : '#FACC15'}
              animate={{ scale: [0.8, 1.45, 0.8], opacity: [0.7, 1, 0.7] }}
              transition={{ duration: isPanic ? 0.25 : 0.5, repeat: Infinity }}
            />

            {/* Egg silhouette */}
            <path
              d="M20 6C12.5 6 7 18.5 7 29C7 37.8 12.6 43 20 43C27.4 43 33 37.8 33 29C33 18.5 27.5 6 20 6Z"
              fill="url(#easterBombShell)"
              stroke={isPanic ? '#ECFCCB' : '#451A03'}
              strokeWidth="1.8"
            />

            {/* Painted Easter zigzag band (turns rotten/sludge as timer gets low) */}
            <path
              d="M8.5 25L14 21L20 26L26 21L31.5 25"
              stroke={isPanic ? '#4C1D95' : isWarning ? '#9333EA' : '#DB2777'}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Rotten spots */}
            {(isWarning || isPanic) && (
              <>
                <circle cx="14" cy="33" r="2.6" fill="#365314" fillOpacity="0.6" />
                <circle cx="26" cy="17" r="2" fill="#4D7C0F" fillOpacity="0.65" />
              </>
            )}

            {/* Progressive Cracks glowing toxic green inside */}
            <path
              d="M20 7L17.5 14L22 18.5L18.5 25"
              stroke={isPanic ? '#D9F99D' : '#1E293B'}
              strokeWidth={isPanic ? '2.2' : '1.6'}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {(isWarning || isPanic) && (
              <path
                d="M11 30L16 28.5L18.5 34L24 32L28 36"
                stroke={isPanic ? '#BEF264' : '#365314'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </motion.div>
      </div>

      {/* Timer & Holder Readout */}
      <div className="flex flex-col text-left min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`text-2xl md:text-3xl font-black font-mono tabular-nums leading-none ${
              isPanic
                ? 'text-lime-300 drop-shadow-[0_0_12px_rgba(163,230,53,0.85)]'
                : isWarning
                  ? 'text-amber-300 drop-shadow-[0_0_10px_rgba(251,191,36,0.5)]'
                  : 'text-white'
            }`}
          >
            {clamped}s
          </span>
          <span
            className={`text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded border ${
              isPanic
                ? 'bg-lime-500/25 text-lime-200 border-lime-400/60'
                : isWarning
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                  : 'bg-violet-500/25 text-violet-200 border-violet-400/40'
            }`}
          >
            {isPanic ? 'ZARAZ WYBUCHNIE!' : isWarning ? 'ŚMIERDZI...' : 'BOMBA TYKA'}
          </span>
        </div>
        <span className="text-xs font-black text-white truncate max-w-[190px] mt-0.5">
          TRZYMA: <span className={isPanic ? 'text-lime-300' : 'text-amber-300'}>{holderName}</span>
        </span>
      </div>
    </div>
  );
}

/**
 * Full-screen comedic toxic-egg explosion animation:
 * egg leaps upward, swells, splatters green rotten stink clouds, broken shells, and buzzing flies.
 */
export function EasterStinkExplosion({
  show,
  victimName
}: {
  show: boolean;
  victimName: string;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          aria-live="assertive"
          className="fixed inset-0 z-[75] pointer-events-none flex items-center justify-center overflow-hidden select-none p-4"
        >
          {/* Instant Blast Impact Flash */}
          <motion.div
            initial={{ opacity: 0.75 }}
            animate={{ opacity: [0.75, 0.15, 0] }}
            transition={{ duration: 0.42, ease: 'easeOut' }}
            className="absolute inset-0 bg-lime-300/40"
          />

          {/* Toxic green vignette flash */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.72, 0.48, 0] }}
            transition={{ duration: 2.7, times: [0, 0.18, 0.7, 1] }}
            className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(132,204,22,0.52)_0%,rgba(77,124,15,0.45)_45%,rgba(9,13,22,0.75)_100%)]"
          />

          {/* Full-Viewport Traveling Shockwave Rings */}
          {[
            { delay: 0, dur: 0.85, maxScale: 16, border: 'border-[6px] border-lime-300/85 shadow-[0_0_40px_rgba(190,242,100,0.9)]' },
            { delay: 0.1, dur: 1.0, maxScale: 18, border: 'border-4 border-amber-300/75 shadow-[0_0_32px_rgba(250,204,21,0.75)]' },
            { delay: 0.2, dur: 1.15, maxScale: 20, border: 'border-[3px] border-lime-400/60' }
          ].map((wave, wIdx) => (
            <motion.div
              key={`blast-wave-${wIdx}`}
              initial={{ scale: 0.15, opacity: 0.95 }}
              animate={{ scale: [0.2, wave.maxScale], opacity: [0.95, 0.5, 0] }}
              transition={{ duration: wave.dur, delay: wave.delay, ease: [0.16, 1, 0.3, 1] }}
              className={`absolute w-32 h-32 rounded-full pointer-events-none ${wave.border}`}
            />
          ))}

          {/* Central Explosion Burst */}
          <div className="relative flex flex-col items-center justify-center">
            {/* Expanding Stink Cloud Rings */}
            {[0, 1, 2].map((ring) => (
              <motion.div
                key={`stink-ring-${ring}`}
                initial={{ scale: 0.2, opacity: 0.9 }}
                animate={{ scale: [0.25, 2.2 + ring * 0.75], opacity: [0.85, 0] }}
                transition={{ duration: 1.5 + ring * 0.35, delay: 0.15 + ring * 0.12, ease: 'easeOut' }}
                className="absolute w-48 h-48 rounded-full border-4 border-lime-400/70 bg-lime-500/20 blur-sm"
              />
            ))}

            {/* Flying Broken Eggshell Shards & Goo Droplets */}
            {[
              { x: -170, y: -120, r: -45, color: '#FEF08A', kind: 'shell' },
              { x: 165, y: -110, r: 52, color: '#BEF264', kind: 'shell' },
              { x: -190, y: 45, r: -70, color: '#A3E635', kind: 'goo' },
              { x: 185, y: 55, r: 65, color: '#84CC16', kind: 'goo' },
              { x: -95, y: -165, r: -25, color: '#D9F99D', kind: 'goo' },
              { x: 105, y: -155, r: 32, color: '#FDE047', kind: 'shell' },
              { x: -120, y: 120, r: 40, color: '#65A30D', kind: 'goo' },
              { x: 125, y: 115, r: -38, color: '#A3E635', kind: 'goo' }
            ].map((shard, idx) => (
              <motion.div
                key={`shard-${idx}`}
                initial={{ x: 0, y: 20, scale: 0.4, opacity: 0, rotate: 0 }}
                animate={{
                  x: shard.x,
                  y: shard.y,
                  scale: [0.5, 1.3, 0.9],
                  opacity: [0, 1, 1, 0],
                  rotate: shard.r * 2
                }}
                transition={{ duration: 1.6, delay: 0.12, ease: 'easeOut' }}
                className="absolute"
              >
                {shard.kind === 'shell' ? (
                  <svg viewBox="0 0 24 24" className="w-7 h-7 drop-shadow-lg">
                    <path d="M2 18 L9 4 L16 11 L22 6 L19 20 Z" fill={shard.color} stroke="#365314" strokeWidth="1.5" />
                  </svg>
                ) : (
                  <div
                    className="w-5 h-5 rounded-full blur-[0.5px] shadow-[0_0_12px_#a3e635]"
                    style={{ backgroundColor: shard.color }}
                  />
                )}
              </motion.div>
            ))}

            {/* Leaping Egg -> Rotten Explosion Icon */}
            <motion.div
              initial={{ y: 80, scale: 0.6, rotate: -10 }}
              animate={{
                y: [80, -34, 0, -6, 0],
                scale: [0.7, 1.35, 1.05, 1.12, 1],
                rotate: [-12, 12, -8, 6, 0]
              }}
              transition={{ duration: 0.7, ease: 'easeOut' }}
              className="relative z-10 mb-4"
            >
              <div className="w-28 h-28 rounded-full bg-gradient-to-br from-lime-400 via-lime-600 to-emerald-900 border-4 border-lime-200 shadow-[0_0_55px_rgba(163,230,53,0.9)] flex items-center justify-center text-6xl">
                🥚💥
              </div>
              {/* Buzzing Flies */}
              {[0, 1, 2].map((fly) => (
                <motion.div
                  key={`exp-fly-${fly}`}
                  animate={{
                    x: [Math.cos(fly * 2.1) * 52, Math.cos(fly * 2.1 + 3.1) * 60, Math.cos(fly * 2.1) * 52],
                    y: [Math.sin(fly * 2.1) * 32, Math.sin(fly * 2.1 + 2.2) * 38, Math.sin(fly * 2.1) * 32]
                  }}
                  transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
                  className="absolute top-1/2 left-1/2 w-2.5 h-2.5 rounded-full bg-black border border-lime-300 shadow-[0_0_8px_#bef264]"
                />
              ))}
            </motion.div>

            {/* Stink Explosion Announcement Card */}
            <motion.div
              initial={{ scale: 0.75, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ delay: 0.18, type: 'spring', stiffness: 280, damping: 20 }}
              className="relative z-20 px-8 py-5 rounded-3xl bg-[#111B09]/95 border-2 border-lime-400 shadow-[0_0_50px_rgba(132,204,22,0.7)] text-center max-w-lg backdrop-blur-xl"
            >
              <div className="text-xs font-black tracking-[0.28em] text-lime-300 uppercase mb-1">
                ☠️ ŚMIERDZĄCA BOMBA JAJECZNA ☠️
              </div>
              <h3 className="text-2xl md:text-4xl font-black italic tracking-tight text-white uppercase drop-shadow-[0_2px_10px_rgba(163,230,53,0.55)]">
                BUUUM! JAJKO ZGNIŁO!
              </h3>
              <p className="mt-2 text-sm md:text-base font-black text-lime-300 uppercase tracking-wider">
                🤢 {victimName} ZAKISZONY I ODPADA Z GRY!
              </p>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Full-screen Easter Egg Pass announcement:
 * mirrors the visual impact of EasterStinkExplosion when a bomb holder solves a word and passes the egg.
 */
export function EasterEggPassOverlay({
  show,
  fromPlayer,
  toPlayer,
  word,
  bonusSeconds = 10,
  newSecondsLeft
}: {
  show: boolean;
  fromPlayer: string;
  toPlayer: string;
  word: string;
  bonusSeconds?: number;
  newSecondsLeft: number;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key={`${fromPlayer}-${toPlayer}-${word}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          aria-live="assertive"
          className="fixed inset-0 z-[76] pointer-events-none flex items-center justify-center overflow-hidden select-none p-4"
        >
          {/* Energetic golden-violet vignette flash */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.72, 0.48, 0] }}
            transition={{ duration: 2.0, times: [0, 0.16, 0.72, 1] }}
            className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(250,204,21,0.42)_0%,rgba(16,185,129,0.28)_42%,rgba(17,12,34,0.82)_100%)]"
          />

          {/* Central Pass Burst */}
          <div className="relative flex flex-col items-center justify-center">
            {/* Expanding Pass Shockwave Rings */}
            {[0, 1, 2].map((ring) => (
              <motion.div
                key={`pass-ring-${ring}`}
                initial={{ scale: 0.25, opacity: 0.9 }}
                animate={{ scale: [0.3, 2.3 + ring * 0.7], opacity: [0.85, 0] }}
                transition={{ duration: 1.3 + ring * 0.3, delay: 0.08 + ring * 0.1, ease: 'easeOut' }}
                className="absolute w-48 h-48 rounded-full border-4 border-amber-300/75 bg-emerald-400/15 blur-sm"
              />
            ))}

            {/* Flying Festive Sparkles */}
            {[
              { x: -185, y: -115, r: -40, color: '#FACC15' },
              { x: 185, y: -110, r: 45, color: '#34D399' },
              { x: -200, y: 40, r: -65, color: '#F472B6' },
              { x: 195, y: 45, r: 60, color: '#A78BFA' },
              { x: -105, y: -165, r: -25, color: '#FDE047' },
              { x: 110, y: -160, r: 28, color: '#6EE7B7' },
              { x: -130, y: 120, r: 35, color: '#FBBF24' },
              { x: 135, y: 115, r: -35, color: '#34D399' }
            ].map((spark, idx) => (
              <motion.div
                key={`pass-spark-${idx}`}
                initial={{ x: 0, y: 16, scale: 0.4, opacity: 0, rotate: 0 }}
                animate={{
                  x: spark.x,
                  y: spark.y,
                  scale: [0.6, 1.35, 0.9],
                  opacity: [0, 1, 1, 0],
                  rotate: spark.r * 2
                }}
                transition={{ duration: 1.35, delay: 0.08, ease: 'easeOut' }}
                className="absolute"
              >
                <div
                  className="w-4 h-4 rotate-45 rounded-sm shadow-[0_0_12px_rgba(250,204,21,0.85)]"
                  style={{ backgroundColor: spark.color }}
                />
              </motion.div>
            ))}

            {/* Leaping Egg Pass Emblem */}
            <motion.div
              initial={{ y: 65, scale: 0.65, rotate: -10 }}
              animate={{
                y: [65, -28, 0, -5, 0],
                scale: [0.7, 1.28, 1.04, 1.08, 1],
                rotate: [-10, 10, -6, 4, 0]
              }}
              transition={{ duration: 0.55, ease: 'easeOut' }}
              className="relative z-10 mb-4"
            >
              <div className="w-24 h-24 md:w-28 md:h-28 rounded-full bg-gradient-to-br from-amber-300 via-emerald-400 to-violet-700 border-4 border-amber-100 shadow-[0_0_55px_rgba(250,204,21,0.85)] flex items-center justify-center text-5xl md:text-6xl">
                🥚💨
              </div>
            </motion.div>

            {/* Full-Screen Egg Pass Announcement Card */}
            <motion.div
              initial={{ scale: 0.78, y: 18, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ delay: 0.12, type: 'spring', stiffness: 300, damping: 21 }}
              className="relative z-20 px-8 py-6 rounded-3xl bg-[#160F24]/95 border-2 border-amber-300 shadow-[0_0_55px_rgba(250,204,21,0.75)] text-center max-w-xl backdrop-blur-xl"
            >
              <div className="text-xs font-black tracking-[0.26em] text-emerald-300 uppercase mb-1.5 tabular-nums">
                🥚💨 PODANO JAJKO! (+{bonusSeconds}s NA LICZNIK)
              </div>
              <h3 className="text-xl md:text-3xl font-black italic tracking-tight text-white uppercase drop-shadow-[0_2px_10px_rgba(250,204,21,0.45)]">
                {fromPlayer} ODGADŁ <span className="text-emerald-300">&ldquo;{word}&rdquo;</span>!
              </h3>

              <div className="mt-4 px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-500/20 via-pink-500/20 to-violet-500/20 border border-amber-300/60">
                <div className="text-[10px] font-black tracking-[0.22em] text-amber-200/85 uppercase">
                  💣 TERAZ ZGADUJE I MA JAJKO
                </div>
                <div className="mt-0.5 text-2xl md:text-4xl font-black uppercase tracking-tight text-amber-300 drop-shadow-[0_0_16px_rgba(250,204,21,0.65)]">
                  {toPlayer}
                </div>
              </div>

              <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-black/50 border border-white/15 text-xs font-black font-mono text-white tabular-nums uppercase tracking-wider">
                ⏳ POZOSTAŁO: <span className={newSecondsLeft < 10 ? 'text-lime-300' : 'text-amber-300'}>{newSecondsLeft}s</span>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Pre-countdown full-screen warning overlay shown immediately after !cel <num> or host selection,
 * alerting the chosen player that they start Round 2 holding the ticking egg bomb.
 */
export function EasterTargetIntroOverlay({
  show,
  targetName,
  targetNumber,
  pickedBy,
  bombSeconds = 45
}: {
  show: boolean;
  targetName: string;
  targetNumber: number;
  pickedBy: string;
  bombSeconds?: number;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key={`target-${targetNumber}-${targetName}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          aria-live="assertive"
          className="fixed inset-0 z-[77] pointer-events-none flex items-center justify-center overflow-hidden select-none p-4"
        >
          {/* Dramatic amber-violet-lime warning vignette */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.85, 0.72, 0.85] }}
            transition={{ duration: 2.5, times: [0, 0.15, 0.65, 1] }}
            className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(245,158,11,0.42)_0%,rgba(139,92,246,0.34)_44%,rgba(12,8,24,0.88)_100%)]"
          />

          <div className="relative flex flex-col items-center justify-center">
            {/* Expanding Alert Shockwaves */}
            {[0, 1, 2].map((ring) => (
              <motion.div
                key={`target-ring-${ring}`}
                initial={{ scale: 0.25, opacity: 0.9 }}
                animate={{ scale: [0.3, 2.4 + ring * 0.7], opacity: [0.85, 0] }}
                transition={{ duration: 1.4 + ring * 0.3, delay: 0.08 + ring * 0.12, ease: 'easeOut' }}
                className="absolute w-48 h-48 rounded-full border-4 border-amber-400/75 bg-rose-500/15 blur-sm"
              />
            ))}

            {/* Pulsing Egg Bomb Badge */}
            <motion.div
              initial={{ y: 60, scale: 0.65, rotate: -10 }}
              animate={{
                y: [60, -24, 0, -6, 0],
                scale: [0.7, 1.3, 1.05, 1.12, 1],
                rotate: [-10, 10, -8, 6, 0]
              }}
              transition={{ duration: 0.65, ease: 'easeOut' }}
              className="relative z-10 mb-4"
            >
              <div className="w-24 h-24 md:w-28 md:h-28 rounded-full bg-gradient-to-br from-amber-300 via-orange-500 to-rose-700 border-4 border-amber-100 shadow-[0_0_60px_rgba(245,158,11,0.9)] flex items-center justify-center text-5xl md:text-6xl">
                🥚💣
              </div>
            </motion.div>

            {/* Full-Screen Target Warning Card */}
            <motion.div
              initial={{ scale: 0.78, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ delay: 0.12, type: 'spring', stiffness: 290, damping: 20 }}
              className="relative z-20 px-8 py-6 rounded-3xl bg-[#160F24]/95 border-2 border-amber-300 shadow-[0_0_60px_rgba(245,158,11,0.8)] text-center max-w-xl backdrop-blur-xl"
            >
              <div className="text-xs font-black tracking-[0.25em] text-amber-300 uppercase mb-2 tabular-nums">
                🎯 CEL #{targetNumber} WYBRANY • WSKAZAŁ: {pickedBy}
              </div>

              <div className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-rose-600/25 via-amber-500/25 to-violet-600/25 border border-amber-300/70">
                <div className="text-[11px] font-black tracking-[0.24em] text-amber-200 uppercase">
                  💣 JAJKO MA TERAZ
                </div>
                <div className="mt-0.5 text-3xl md:text-5xl font-black uppercase tracking-tight text-amber-300 drop-shadow-[0_0_20px_rgba(250,204,21,0.75)]">
                  {targetName}
                </div>
              </div>

              <h3 className="mt-4 text-lg md:text-2xl font-black italic tracking-tight text-lime-300 uppercase drop-shadow-[0_2px_10px_rgba(163,230,53,0.5)]">
                ⚠️ PRZYGOTUJ SIĘ, BO ZARAZ WYBUCHNIESZ!
              </h3>

              <div className="mt-3 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-black/55 border border-white/15 text-[11px] font-black font-mono text-white/90 tabular-nums uppercase tracking-wider">
                ⏳ BOMBA STARTUJE Z <span className="text-amber-300">{bombSeconds}s</span> • ZARAZ ODLICZANIE...
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}



