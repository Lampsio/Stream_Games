import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
export type HolidayPixelAvatar = {
  kind: 'pixel';
  variant: 'child' | 'grinch';
  label: string;
};

export interface HolidayCompanionReaction {
  id: number;
  side: 'children' | 'grinch';
  type: 'present' | 'coal';
  byUser?: string;
}

export const HOLIDAY_CHILDREN_AVATARS: HolidayPixelAvatar[] = [
  { kind: 'pixel', variant: 'child', label: 'Świąteczny Gracz (Dzieci)' }
];

export const HOLIDAY_GRINCH_AVATARS: HolidayPixelAvatar[] = [
  { kind: 'pixel', variant: 'grinch', label: 'Świąteczny Grinch' }
];

const PIXEL_PALETTE: Record<string, string> = {
  K: '#090D16', // Crisp 1px pixel outline & deep dark accent
  W: '#F8FAFC', // Bright white fur / collar
  w: '#CBD5E1', // Shaded white fur
  R: '#EF4444', // Holiday red
  r: '#B91C1C', // Shaded red
  G: '#22C55E', // Holiday pine green / Grinch midtone
  g: '#15803D', // Deep green shadow
  L: '#4ADE80', // Grinch bright lime highlight
  Y: '#FACC15', // Gold ribbon / buckle / Grinch eyes
  y: '#CA8A04', // Shaded gold
  S: '#FED7AA', // Kid warm skin
  s: '#FDBA74', // Kid skin shadow
  P: '#FB7185', // Kid rosy cheeks
  H: '#78350F', // Hair / burlap shadow
  h: '#92400E', // Burlap midtone
  b: '#B45309', // Burlap highlight
  B: '#1E3A8A', // Kid winter pants
  n: '#172554', // Pants shadow
  D: '#334155', // Boots
  C: '#1E293B'  // Belt / dark coal
};

const CHILD_PIXEL_GRID: string[] = [
  '........................',
  '.........KKKKKK.........',
  '........KRRRRRRK........',
  '....KKK.KRRRRrrK........',
  '...KWWWKRRRRrrrK........',
  '...KWwWKKRRRRRRK........',
  '....KKKWWWWWWWWK........',
  '......KWWWWWWWWWWK......',
  '......KwwWWWWWWwwK......',
  '......KHHHHHHHHHHK......',
  '......KHHSSSSSSHHK......',
  '......KHSSSSSSSSHK......',
  '......KHSSKSSSKSSK......',
  '......KHSSKSSSKSSK......',
  '......KSSPPssPPSSK......',
  '.......KSSsKKsSSK.......',
  '.......KGGGGGGGGK.......',
  '......KGRRRRRRRRGK......',
  '......KGGGGGGGGGGKKYK...',
  '.....KRRRRRRRRRRKKKKKKK.',
  '....KrrKRRRRRRRRKGGYGGK.',
  '....KSSKRRRRRRRRSYYYYYK.',
  '.....KKKCCCCYCCCKGGYGGK.',
  '......KrrrrrrrrrKKKKKKK.',
  '......KWWWWWWWWWK.......',
  '.......KBBBBKBBBBK......',
  '.......KBBBBKBBBBK......',
  '.......KnnnnKnnnnK......',
  '......KDDDDK.KDDDDK.....',
  '......KKKKKK.KKKKKK.....',
  '........................',
  '........................'
];

const GRINCH_PIXEL_GRID: string[] = [
  '........................',
  '.........KKKKKK.........',
  '........KRRRRRRK........',
  '........KrrRRRRK.KKK....',
  '........KrrrRRRRKWWWK...',
  '........KRRRRRRKKWwWK...',
  '.......KWWWWWWWW.KKK....',
  '......KWWWWWWWWWWK......',
  '......KwwWWWWWWwwK......',
  '......KLLLLLLLLLLK......',
  '......KLLKGGGGKLLK......',
  '......KLgYYggYYgLK......',
  '......KLKKYLLKYKLK......',
  '......KLLGGGGGGLLK......',
  '......KLgKKKKKKgLK......',
  '.......KLgKKKKgLK.......',
  '.......KWWWWWWWWK.......',
  '......KWWWWWWWWWWK......',
  '..KKK..KRRRRRRRRRRK.....',
  '.KbbbK.KRRRRRRRRRRK.....',
  'KbhbhbKKRRRRRRRRKrrK....',
  'KhbbbhLLKRRRRRRRKLLK....',
  'KhhbhbhKCCCCYCCCKKK.....',
  'KHHHHHHKrrrrrrrrrK......',
  '.KKKKKKKWWWWWWWWWK......',
  '.......KLLLLKLLLLK......',
  '.......KGGGGKGGGGK......',
  '.......KggggKggggK......',
  '......KDDDDK.KDDDDK.....',
  '......KKKKKK.KKKKKK.....',
  '........................',
  '........................'
];

/**
 * Shared 24x32 retro pixel-art SVG sprite renderer so Kid & Grinch share identical pixel scale,
 * outlines, proportions, transparent background, idle blink, and expressive event reactions.
 */
function PixelHolidayCharacter({
  variant,
  reaction = null
}: {
  variant: 'child' | 'grinch';
  reaction?: 'present' | 'coal' | null;
}) {
  const grid = variant === 'child' ? CHILD_PIXEL_GRID : GRINCH_PIXEL_GRID;
  const glow =
    reaction === 'present'
      ? variant === 'child'
        ? 'drop-shadow-[0_0_18px_rgba(250,204,21,0.85)]'
        : 'drop-shadow-[0_0_18px_rgba(74,222,128,0.9)]'
      : reaction === 'coal'
        ? 'drop-shadow-[0_0_14px_rgba(148,163,184,0.65)]'
        : variant === 'child'
          ? 'drop-shadow-[0_0_12px_rgba(248,113,113,0.4)]'
          : 'drop-shadow-[0_0_12px_rgba(74,222,128,0.4)]';

  return (
    <svg
      viewBox="0 0 24 32"
      shapeRendering="crispEdges"
      className={`w-24 h-32 transition-[filter] duration-200 ${glow}`}
      aria-hidden="true"
    >
      {grid.map((row, y) =>
        Array.from(row).map((ch, x) => {
          const fill = PIXEL_PALETTE[ch];
          if (!fill) return null;
          return <rect key={`${y}-${x}`} x={x} y={y} width={1} height={1} fill={fill} />;
        })
      )}

      {/* Subtle periodic pixel eye-blink when idle */}
      {!reaction && (
        <motion.g
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0, 1, 0, 0] }}
          transition={{
            duration: variant === 'child' ? 3.4 : 3.9,
            repeat: Infinity,
            ease: 'linear',
            times: [0, 0.88, 0.91, 0.96, 1]
          }}
        >
          {variant === 'child' ? (
            <>
              <rect x={10} y={12} width={1} height={2} fill="#FED7AA" />
              <rect x={14} y={12} width={1} height={2} fill="#FED7AA" />
              <rect x={10} y={13} width={1} height={1} fill="#090D16" />
              <rect x={14} y={13} width={1} height={1} fill="#090D16" />
            </>
          ) : (
            <>
              <rect x={9} y={11} width={2} height={2} fill="#4ADE80" />
              <rect x={13} y={11} width={2} height={2} fill="#4ADE80" />
              <rect x={9} y={12} width={2} height={1} fill="#15803D" />
              <rect x={13} y={12} width={2} height={1} fill="#15803D" />
            </>
          )}
        </motion.g>
      )}

      {/* Happy celebration pixel face + twinkling stars */}
      {reaction === 'present' && (
        <g>
          {variant === 'child' ? (
            <>
              {/* Happy ^^ squinting eyes + big cheer smile */}
              <rect x={9} y={12} width={3} height={2} fill="#FED7AA" />
              <rect x={13} y={12} width={3} height={2} fill="#FED7AA" />
              <rect x={10} y={12} width={1} height={1} fill="#090D16" />
              <rect x={9} y={13} width={1} height={1} fill="#090D16" />
              <rect x={11} y={13} width={1} height={1} fill="#090D16" />
              <rect x={14} y={12} width={1} height={1} fill="#090D16" />
              <rect x={13} y={13} width={1} height={1} fill="#090D16" />
              <rect x={15} y={13} width={1} height={1} fill="#090D16" />
              <rect x={11} y={15} width={2} height={1} fill="#FB7185" />
            </>
          ) : (
            <>
              {/* Gleeful Grinch eyes & extra wide grin */}
              <rect x={9} y={11} width={2} height={2} fill="#4ADE80" />
              <rect x={13} y={11} width={2} height={2} fill="#4ADE80" />
              <rect x={9} y={11} width={2} height={1} fill="#FACC15" />
              <rect x={13} y={11} width={2} height={1} fill="#FACC15" />
              <rect x={9} y={12} width={1} height={1} fill="#090D16" />
              <rect x={14} y={12} width={1} height={1} fill="#090D16" />
              <rect x={8} y={14} width={8} height={1} fill="#090D16" />
              <rect x={10} y={15} width={4} height={1} fill="#F8FAFC" />
            </>
          )}
          {/* Twinkling pixel celebration stars around sprite */}
          <motion.g
            animate={{ opacity: [0.3, 1, 0.3, 1], y: [0, -1, 0, -1] }}
            transition={{ duration: 0.7, repeat: Infinity, ease: 'linear' }}
          >
            <rect x={2} y={4} width={1} height={1} fill="#FACC15" />
            <rect x={1} y={5} width={3} height={1} fill="#FEF08A" />
            <rect x={2} y={6} width={1} height={1} fill="#FACC15" />
            <rect x={20} y={6} width={1} height={1} fill="#FACC15" />
            <rect x={19} y={7} width={3} height={1} fill="#FEF08A" />
            <rect x={20} y={8} width={1} height={1} fill="#FACC15" />
            <rect x={4} y={14} width={1} height={1} fill={variant === 'child' ? '#F87171' : '#4ADE80'} />
            <rect x={21} y={15} width={1} height={1} fill="#38BDF8" />
          </motion.g>
        </g>
      )}

      {/* Startled Coal hit expression */}
      {reaction === 'coal' && (
        <g>
          {variant === 'child' ? (
            <>
              <rect x={9} y={12} width={2} height={2} fill="#F8FAFC" />
              <rect x={14} y={12} width={2} height={2} fill="#F8FAFC" />
              <rect x={10} y={12} width={1} height={1} fill="#090D16" />
              <rect x={14} y={12} width={1} height={1} fill="#090D16" />
              <rect x={11} y={15} width={2} height={1} fill="#090D16" />
            </>
          ) : (
            <>
              <rect x={9} y={11} width={2} height={2} fill="#F8FAFC" />
              <rect x={13} y={11} width={2} height={2} fill="#F8FAFC" />
              <rect x={10} y={12} width={1} height={1} fill="#090D16" />
              <rect x={14} y={12} width={1} height={1} fill="#090D16" />
              <rect x={10} y={14} width={4} height={1} fill="#15803D" />
              <rect x={11} y={15} width={2} height={1} fill="#090D16" />
            </>
          )}
        </g>
      )}
    </svg>
  );
}


/**
 * Checks if a given date falls within the Christmas holiday window:
 * December 6 (Mikołajki) through January 6 (Trzech Króli), inclusive.
 */
export function isWithinHolidayPeriod(date: Date = new Date()): boolean {
  const month = date.getMonth(); // 0 = Jan, 11 = Dec
  const day = date.getDate();
  return (month === 11 && day >= 6) || (month === 0 && day <= 6);
}

/**
 * Returns a consistent seasonal identifier for a Dec 6 – Jan 6 holiday edition
 * (e.g. Dec 2026 and Jan 2027 both map to "2026").
 */
export function getHolidaySeasonId(date: Date = new Date()): string {
  const month = date.getMonth();
  const year = date.getFullYear();
  return String(month === 0 ? year - 1 : year);
}

interface SnowflakeParticle {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  opacity: number;
  swayPhase: number;
  swaySpeed: number;
  isGoldSparkle: boolean;
}

/**
 * Lightweight 60fps canvas snowfall overlay with optional gentle "Zamieć" (Blizzard) wind mode.
 * Positioned at z-[5] with pointer-events-none so it drifts visibly in background margins
 * and NEVER covers letter tiles (z-30), word cards (z-10/z-20), or chat UI.
 */
export function HolidaySnowfall({
  blizzardMode = false,
  gustActive = false
}: {
  blizzardMode?: boolean;
  gustActive?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const blizzardRef = useRef(blizzardMode);
  const gustRef = useRef(gustActive);

  useEffect(() => {
    blizzardRef.current = blizzardMode;
  }, [blizzardMode]);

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

    const maxCount = Math.min(135, Math.max(70, Math.floor((width * height) / 14000)));
    const baseCount = Math.min(85, Math.max(45, Math.floor((width * height) / 22000)));

    const particles: SnowflakeParticle[] = Array.from({ length: maxCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: 1.1 + Math.random() * 2.5,
      speedY: 0.45 + Math.random() * 0.95,
      speedX: (Math.random() - 0.5) * 0.3,
      opacity: 0.22 + Math.random() * 0.42,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 0.008 + Math.random() * 0.015,
      isGoldSparkle: Math.random() < 0.14
    }));

    let windBlend = 0;
    let windWave = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      const targetWind = gustRef.current ? 1.35 : blizzardRef.current ? 1.0 : 0;
      windBlend += (targetWind - windBlend) * 0.04;
      windWave += 0.018;

      const activeParticles =
        windBlend > 0.2 ? particles.length : baseCount;

      const horizontalWind = windBlend * (1.85 + Math.sin(windWave) * 0.65);
      const verticalBoost = 1 + windBlend * 0.45;

      for (let i = 0; i < activeParticles; i++) {
        const p = particles[i];
        p.swayPhase += p.swaySpeed * (1 + windBlend * 0.8);
        p.y += p.speedY * verticalBoost;
        p.x += p.speedX + horizontalWind + Math.sin(p.swayPhase) * (0.35 + windBlend * 0.55);

        if (p.y > height + 10) {
          p.y = -10;
          p.x = Math.random() * width;
        }
        if (p.x > width + 10) {
          p.x = -10;
        } else if (p.x < -10) {
          p.x = width + 10;
        }

        // Subtle wind trail wisp during Blizzard mode (still very delicate behind UI)
        if (windBlend > 0.35 && i % 3 === 0) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - horizontalWind * 4.5, p.y - p.speedY * 2.5);
          ctx.strokeStyle = `rgba(224, 242, 254, ${p.opacity * 0.22 * Math.min(1, windBlend)})`;
          ctx.lineWidth = Math.max(0.8, p.radius * 0.65);
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        if (p.isGoldSparkle) {
          ctx.fillStyle = `rgba(250, 204, 21, ${p.opacity * 0.85})`;
        } else {
          ctx.fillStyle = `rgba(255, 255, 255, ${p.opacity * (1 + windBlend * 0.12)})`;
        }
        ctx.fill();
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

const GARLAND_COLORS = [
  { bg: 'bg-red-500', shadow: 'shadow-[0_0_10px_#ef4444]' },
  { bg: 'bg-emerald-400', shadow: 'shadow-[0_0_10px_#34d399]' },
  { bg: 'bg-yellow-300', shadow: 'shadow-[0_0_10px_#fde047]' },
  { bg: 'bg-white', shadow: 'shadow-[0_0_10px_#ffffff]' }
];

/**
 * Subtle decorative Christmas string lights along the top viewport edge.
 * Uses red, pine green, gold, and white bulbs. Non-interactive (pointer-events-none).
 */
export function HolidayGarland() {
  const bulbs = Array.from({ length: 28 }, (_, idx) => ({
    id: idx,
    style: GARLAND_COLORS[idx % GARLAND_COLORS.length],
    delayMs: (idx % 4) * 450
  }));

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 h-3 pointer-events-none z-[45] overflow-hidden flex items-start justify-between px-3 border-t border-emerald-700/60"
    >
      {bulbs.map((bulb) => (
        <div
          key={bulb.id}
          className="flex flex-col items-center"
        >
          <span className="w-1 h-1 bg-emerald-900/90 block" />
          <span
            className={`w-2 h-2 rounded-full ${bulb.style.bg} ${bulb.style.shadow} holiday-bulb`}
            style={{ animationDelay: `${bulb.delayMs}ms` }}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Crisp vector Santa Hat badge awarded exclusively to the #1 Seasonal Holiday Ranking leader.
 */
export function SantaHatBadge({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Red cap */}
      <path
        d="M6 21C7.5 11 14 5.5 22 6.5C25.5 7 27.5 10.5 26 14C24.5 14 23 13 22 12.2C20 15 21.5 18 22.5 21H6Z"
        fill="#DC2626"
        stroke="#991B1B"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Gold trim accent */}
      <path
        d="M9 19.5C12.5 18.8 17.5 18.8 21 19.5"
        stroke="#FACC15"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {/* White fluffy cuff */}
      <rect
        x="4.5"
        y="20.5"
        width="19.5"
        height="5.2"
        rx="2.6"
        fill="#FFFFFF"
        stroke="#E2E8F0"
        strokeWidth="1"
      />
      {/* White pom-pom */}
      <circle
        cx="26"
        cy="13.5"
        r="3.2"
        fill="#FFFFFF"
        stroke="#E2E8F0"
        strokeWidth="1"
      />
    </svg>
  );
}

/**
 * Animated Santa & Reindeer Sleigh flyover shown on 100% board completion during Holiday mode/theme.
 */
export function HolidaySantaSleigh({ show }: { show: boolean }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ x: '-42vw', y: 12, opacity: 0 }}
          animate={{
            x: '112vw',
            y: [12, -14, 8, -10, 4, -8, 0],
            opacity: [0, 1, 1, 1, 1, 0]
          }}
          exit={{ opacity: 0 }}
          transition={{
            x: { duration: 6.8, ease: 'linear' },
            y: { duration: 6.8, ease: 'easeInOut' },
            opacity: { duration: 6.8, times: [0, 0.08, 0.45, 0.85, 0.94, 1] }
          }}
          aria-hidden="true"
          className="fixed top-20 left-0 z-[65] pointer-events-none flex items-center gap-3 select-none"
        >
          {/* Golden Sparkle Banner Trail */}
          <div className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-red-700/90 via-red-600/90 to-yellow-500/90 border border-yellow-300/80 shadow-[0_0_25px_rgba(250,204,21,0.6)] flex items-center gap-2 backdrop-blur-md">
            <span className="text-xs font-black tracking-widest text-yellow-100 uppercase whitespace-nowrap drop-shadow">
              ✨ HO HO HO! 100% PLANSZY! ✨
            </span>
          </div>

          {/* Sleigh & Santa SVG + Reindeer */}
          <div className="flex items-center gap-1 drop-shadow-[0_0_20px_rgba(250,204,21,0.55)]">
            {/* Sleigh */}
            <div className="relative flex items-center bg-gradient-to-br from-red-600 to-red-800 border-2 border-yellow-400 rounded-2xl px-3 py-1.5 shadow-xl">
              <span className="text-2xl leading-none">🎅</span>
              <span className="text-lg leading-none -ml-1">🎁</span>
              <div className="absolute -bottom-1.5 left-1 right-1 h-1 bg-yellow-400 rounded-full" />
            </div>
            {/* Reins */}
            <div className="w-8 h-0.5 bg-gradient-to-r from-yellow-400 to-amber-300" />
            {/* Reindeer Duo */}
            <div className="flex items-center -space-x-1">
              <span className="text-2xl leading-none inline-block -scale-x-100">🦌</span>
              <div className="relative">
                <span className="text-2xl leading-none inline-block -scale-x-100">🦌</span>
                <span className="absolute top-1.5 -right-0.5 w-2 h-2 rounded-full bg-red-500 shadow-[0_0_10px_#ef4444] animate-ping" />
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Progressive Growing Christmas Tree (stages 0..10).
 * Used cleanly in Lobby (showcase card) and in gameplay background (low opacity behind cards).
 */
export function HolidayGrowingTree({
  stage,
  maxStage = 10,
  variant = 'lobby',
  childAvatarIdx = 0,
  grinchAvatarIdx = 0,
  leftPlayerNick = null,
  rightPlayerNick = null,
  showCompanions = true,
  reaction = null
}: {
  stage: number;
  maxStage?: number;
  variant?: 'lobby' | 'background';
  childAvatarIdx?: number;
  grinchAvatarIdx?: number;
  leftPlayerNick?: string | null;
  rightPlayerNick?: string | null;
  showCompanions?: boolean;
  reaction?: HolidayCompanionReaction | null;
}) {
  const clamped = Math.max(0, Math.min(maxStage, stage));
  const isBg = variant === 'background';
  const childAvatar = HOLIDAY_CHILDREN_AVATARS[((childAvatarIdx % HOLIDAY_CHILDREN_AVATARS.length) + HOLIDAY_CHILDREN_AVATARS.length) % HOLIDAY_CHILDREN_AVATARS.length];
  const grinchAvatar = HOLIDAY_GRINCH_AVATARS[((grinchAvatarIdx % HOLIDAY_GRINCH_AVATARS.length) + HOLIDAY_GRINCH_AVATARS.length) % HOLIDAY_GRINCH_AVATARS.length];
  const leftReaction = reaction?.side === 'children' ? reaction.type : null;
  const rightReaction = reaction?.side === 'grinch' ? reaction.type : null;

  return (
    <div
      className={
        isBg
          ? 'fixed bottom-3 left-3 z-[4] pointer-events-none select-none opacity-55 hidden xl:flex flex-col items-center'
          : 'relative flex flex-col items-center select-none'
      }
      aria-hidden={isBg ? 'true' : undefined}
    >
      <div className="flex items-end justify-center">
        {isBg && showCompanions && (
          <div className="relative flex flex-col items-center -mr-3 mb-1 shrink-0">
            <AnimatePresence>
              {leftReaction && reaction && (
                <motion.div
                  key={`left-react-${reaction.id}`}
                  initial={{ opacity: 0, y: 8, scale: 0.75 }}
                  animate={{ opacity: [0, 1, 1, 0], y: [-2, -14, -18, -24], scale: [0.85, 1.05, 1, 0.95] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: leftReaction === 'present' ? 2.5 : 1.7, ease: 'easeOut' }}
                  className={`absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded font-mono font-black text-[9px] tracking-wider whitespace-nowrap shadow-lg border ${
                    leftReaction === 'present'
                      ? 'bg-red-700/95 border-yellow-300 text-yellow-200 shadow-[0_0_12px_rgba(250,204,21,0.55)]'
                      : 'bg-slate-900/95 border-slate-400 text-slate-200'
                  }`}
                >
                  {leftReaction === 'present' ? '🎁 +1 PREZENT!' : '🪨 AUĆ! WĘGIEL'}
                </motion.div>
              )}
            </AnimatePresence>
            {leftPlayerNick && (
              <motion.div
                key={`left-nick-${leftPlayerNick}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-1 px-2 py-0.5 rounded bg-black/80 border border-red-400/50 text-[9px] font-mono font-black text-yellow-200 tracking-wide truncate max-w-[105px] shadow-[0_0_8px_rgba(239,68,68,0.3)]"
              >
                {leftPlayerNick}
              </motion.div>
            )}
            <motion.div
              key={`child-${childAvatar.label}-${leftReaction === 'present' ? reaction?.id : leftReaction === 'coal' ? reaction?.id : 'idle'}`}
              initial={{ opacity: 0, x: -8 }}
              animate={
                leftReaction === 'present'
                  ? {
                      opacity: 1,
                      x: 0,
                      y: [0, -14, 0, -12, 0, -9, 0],
                      rotate: [0, -6, 6, -5, 5, -2, 0],
                      scaleY: [1, 1.08, 0.92, 1.06, 0.94, 1.04, 1]
                    }
                  : leftReaction === 'coal'
                    ? {
                        opacity: 1,
                        x: [0, -4, 4, -3, 3, -1, 0],
                        y: [0, 2, 0],
                        rotate: [0, -4, 4, -3, 3, 0]
                      }
                    : {
                        opacity: 1,
                        x: 0,
                        y: [0, 0, -2.5, -2.5, 0],
                        scaleY: [1, 0.97, 1.02, 1.02, 1]
                      }
              }
              transition={
                leftReaction === 'present'
                  ? { duration: 1.9, ease: 'easeInOut' }
                  : leftReaction === 'coal'
                    ? { duration: 0.9, ease: 'easeInOut' }
                    : {
                        opacity: { duration: 0.35 },
                        x: { duration: 0.35 },
                        y: { duration: 1.4, repeat: Infinity, ease: 'linear', times: [0, 0.45, 0.5, 0.95, 1] },
                        scaleY: { duration: 1.4, repeat: Infinity, ease: 'linear', times: [0, 0.45, 0.5, 0.95, 1] }
                      }
              }
              style={{ transformOrigin: 'bottom center' }}
              className="relative flex flex-col items-center"
            >
              <PixelHolidayCharacter variant={childAvatar.variant} reaction={leftReaction} />
              <motion.div
                animate={
                  leftReaction === 'present'
                    ? { scaleX: [1, 0.6, 1.05, 0.65, 1.05, 0.72, 1], opacity: [0.35, 0.15, 0.4, 0.18, 0.4, 0.22, 0.35] }
                    : { scaleX: [1, 1.08, 0.94, 0.94, 1], opacity: [0.35, 0.45, 0.25, 0.25, 0.35] }
                }
                transition={
                  leftReaction === 'present'
                    ? { duration: 1.9, ease: 'easeInOut' }
                    : { duration: 1.4, repeat: Infinity, ease: 'linear', times: [0, 0.45, 0.5, 0.95, 1] }
                }
                className="w-12 h-1.5 -mt-1.5 rounded-full bg-black/70 blur-[1px]"
              />
            </motion.div>
          </div>
        )}

        <svg
          viewBox="0 0 180 220"
          className={isBg ? 'w-36 h-44 drop-shadow-[0_0_24px_rgba(16,185,129,0.25)] shrink-0' : 'w-28 h-32 md:w-32 md:h-36 drop-shadow-[0_0_18px_rgba(250,204,21,0.2)]'}
          fill="none"
        >
        {/* Subtle snow ground */}
        <ellipse cx="90" cy="204" rx="56" ry="8" fill="#E2E8F0" fillOpacity="0.22" />

        {/* Wooden Trunk */}
        <rect x="78" y="176" width="24" height="24" rx="3" fill="#78350F" stroke="#451A03" strokeWidth="1.5" />

        {/* Bottom pine tier */}
        <path
          d="M90 96 L26 178 H154 Z"
          fill="#065F46"
          stroke="#10B981"
          strokeOpacity="0.45"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Middle pine tier */}
        <path
          d="M90 60 L38 134 H142 Z"
          fill="#047857"
          stroke="#34D399"
          strokeOpacity="0.45"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Top pine tier */}
        <path
          d="M90 28 L54 92 H126 Z"
          fill="#059669"
          stroke="#6EE7B7"
          strokeOpacity="0.55"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />

        {/* Stage 4-6: Golden Garland Ribbons */}
        {clamped >= 4 && (
          <path
            d="M62 78 Q90 90 118 78"
            stroke="#FACC15"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="4 3"
          />
        )}
        {clamped >= 5 && (
          <path
            d="M48 118 Q90 135 132 118"
            stroke="#FACC15"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="4 3"
          />
        )}
        {clamped >= 6 && (
          <path
            d="M36 160 Q90 179 144 160"
            stroke="#FACC15"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray="4 3"
          />
        )}

        {/* Stage 1-3: Colorful Baubles */}
        {clamped >= 1 && (
          <>
            <circle cx="72" cy="158" r="5.5" fill="#EF4444" stroke="#FECACA" strokeWidth="1" />
            <circle cx="114" cy="162" r="5.5" fill="#FACC15" stroke="#FEF08A" strokeWidth="1" />
          </>
        )}
        {clamped >= 2 && (
          <>
            <circle cx="62" cy="118" r="5" fill="#38BDF8" stroke="#BAE6FD" strokeWidth="1" />
            <circle cx="116" cy="116" r="5" fill="#EF4444" stroke="#FECACA" strokeWidth="1" />
          </>
        )}
        {clamped >= 3 && (
          <>
            <circle cx="92" cy="140" r="5.5" fill="#FACC15" stroke="#FEF08A" strokeWidth="1" />
            <circle cx="80" cy="76" r="4.5" fill="#EF4444" stroke="#FECACA" strokeWidth="1" />
            <circle cx="104" cy="78" r="4.5" fill="#38BDF8" stroke="#BAE6FD" strokeWidth="1" />
          </>
        )}

        {/* Stage 7-8: Twinkling Lights */}
        {clamped >= 7 && (
          <>
            <circle cx="56" cy="144" r="2.6" fill="#FDE047" className="holiday-bulb" />
            <circle cx="126" cy="146" r="2.6" fill="#F87171" className="holiday-bulb" />
            <circle cx="90" cy="108" r="2.6" fill="#FFFFFF" className="holiday-bulb" />
          </>
        )}
        {clamped >= 8 && (
          <>
            <circle cx="72" cy="96" r="2.6" fill="#34D399" className="holiday-bulb" />
            <circle cx="108" cy="96" r="2.6" fill="#FDE047" className="holiday-bulb" />
            <circle cx="90" cy="58" r="2.8" fill="#F87171" className="holiday-bulb" />
            <circle cx="48" cy="168" r="2.6" fill="#FFFFFF" className="holiday-bulb" />
            <circle cx="132" cy="168" r="2.6" fill="#34D399" className="holiday-bulb" />
          </>
        )}

        {/* Stage 9: Wrapped Gifts Under the Tree */}
        {clamped >= 9 && (
          <>
            <rect x="44" y="183" width="22" height="17" rx="2" fill="#DC2626" stroke="#FACC15" strokeWidth="1.2" />
            <line x1="55" y1="183" x2="55" y2="200" stroke="#FACC15" strokeWidth="2" />
            <rect x="114" y="185" width="20" height="15" rx="2" fill="#16A34A" stroke="#FDE047" strokeWidth="1.2" />
            <line x1="124" y1="185" x2="124" y2="200" stroke="#FDE047" strokeWidth="2" />
          </>
        )}

        {/* Stage 10: Radiant Golden Treetop Star */}
        {clamped >= 10 ? (
          <g className="holiday-bulb" style={{ transformOrigin: '90px 22px' }}>
            <circle cx="90" cy="22" r="14" fill="#FACC15" fillOpacity="0.24" />
            <path
              d="M90 8 L93.8 16.5 L103 17.5 L96 23.8 L98 33 L90 28.2 L82 33 L84 23.8 L77 17.5 L86.2 16.5 Z"
              fill="#FACC15"
              stroke="#FEF08A"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </g>
        ) : (
          <circle cx="90" cy="26" r="3" fill="#FFFFFF" fillOpacity="0.25" />
        )}
        </svg>

        {isBg && showCompanions && (
          <div className="relative flex flex-col items-center -ml-3 mb-1 shrink-0">
            <AnimatePresence>
              {rightReaction && reaction && (
                <motion.div
                  key={`right-react-${reaction.id}`}
                  initial={{ opacity: 0, y: 8, scale: 0.75 }}
                  animate={{ opacity: [0, 1, 1, 0], y: [-2, -14, -18, -24], scale: [0.85, 1.05, 1, 0.95] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: rightReaction === 'present' ? 2.5 : 1.7, ease: 'easeOut' }}
                  className={`absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded font-mono font-black text-[9px] tracking-wider whitespace-nowrap shadow-lg border ${
                    rightReaction === 'present'
                      ? 'bg-emerald-800/95 border-lime-300 text-lime-200 shadow-[0_0_12px_rgba(74,222,128,0.55)]'
                      : 'bg-slate-900/95 border-slate-400 text-slate-200'
                  }`}
                >
                  {rightReaction === 'present' ? '😈 +1 PREZENT!' : '🪨 GRRR! WĘGIEL'}
                </motion.div>
              )}
            </AnimatePresence>
            {rightPlayerNick && (
              <motion.div
                key={`right-nick-${rightPlayerNick}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-1 px-2 py-0.5 rounded bg-black/80 border border-lime-400/50 text-[9px] font-mono font-black text-lime-200 tracking-wide truncate max-w-[105px] shadow-[0_0_8px_rgba(74,222,128,0.3)]"
              >
                {rightPlayerNick}
              </motion.div>
            )}
            <motion.div
              key={`grinch-${grinchAvatar.label}-${rightReaction === 'present' ? reaction?.id : rightReaction === 'coal' ? reaction?.id : 'idle'}`}
              initial={{ opacity: 0, x: 8 }}
              animate={
                rightReaction === 'present'
                  ? {
                      opacity: 1,
                      x: 0,
                      y: [0, -14, 0, -12, 0, -9, 0],
                      rotate: [0, 6, -6, 5, -5, 2, 0],
                      scaleY: [1, 1.08, 0.92, 1.06, 0.94, 1.04, 1]
                    }
                  : rightReaction === 'coal'
                    ? {
                        opacity: 1,
                        x: [0, 4, -4, 3, -3, 1, 0],
                        y: [0, 2, 0],
                        rotate: [0, 4, -4, 3, -3, 0]
                      }
                    : {
                        opacity: 1,
                        x: 0,
                        y: [0, 0, -2.5, -2.5, 0],
                        scaleY: [1, 0.97, 1.02, 1.02, 1]
                      }
              }
              transition={
                rightReaction === 'present'
                  ? { duration: 1.9, ease: 'easeInOut' }
                  : rightReaction === 'coal'
                    ? { duration: 0.9, ease: 'easeInOut' }
                    : {
                        opacity: { duration: 0.35 },
                        x: { duration: 0.35 },
                        y: { duration: 1.5, repeat: Infinity, ease: 'linear', times: [0, 0.45, 0.5, 0.95, 1], delay: 0.35 },
                        scaleY: { duration: 1.5, repeat: Infinity, ease: 'linear', times: [0, 0.45, 0.5, 0.95, 1], delay: 0.35 }
                      }
              }
              style={{ transformOrigin: 'bottom center' }}
              className="relative flex flex-col items-center"
            >
              <PixelHolidayCharacter variant={grinchAvatar.variant} reaction={rightReaction} />
              <motion.div
                animate={
                  rightReaction === 'present'
                    ? { scaleX: [1, 0.6, 1.05, 0.65, 1.05, 0.72, 1], opacity: [0.35, 0.15, 0.4, 0.18, 0.4, 0.22, 0.35] }
                    : { scaleX: [1, 1.08, 0.94, 0.94, 1], opacity: [0.35, 0.45, 0.25, 0.25, 0.35] }
                }
                transition={
                  rightReaction === 'present'
                    ? { duration: 1.9, ease: 'easeInOut' }
                    : { duration: 1.5, repeat: Infinity, ease: 'linear', times: [0, 0.45, 0.5, 0.95, 1], delay: 0.35 }
                }
                className="w-12 h-1.5 -mt-1.5 rounded-full bg-black/70 blur-[1px]"
              />
            </motion.div>
          </div>
        )}
      </div>

      {isBg && (
        <div className="mt-0.5 px-2.5 py-0.5 rounded-full bg-black/50 border border-yellow-400/30 text-[9px] font-black text-yellow-200 tracking-wider uppercase">
          🎄 CHOINKA {clamped}/{maxStage}
        </div>
      )}
    </div>
  );
}
