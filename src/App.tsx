import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, RotateCcw, CheckCircle2, AlertCircle, Timer, Trophy, ShieldCheck, Sparkles, Lightbulb, Trash2, Flame, Crown, Info, X, Clock, Eye, Wind, Ghost, Skull, HelpCircle, Globe, Settings, Volume2, VolumeX, Music, UserMinus, Maximize, Download, RefreshCw, AlertTriangle, FastForward, Snowflake, Bug, Users, Swords, ArrowRight, ArrowLeft, Shuffle, UserPlus, Check, MoreVertical, Zap, Sliders, Gift, Lock, Unlock } from 'lucide-react';
import tmi from 'tmi.js';
import confetti from 'canvas-confetti';
import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getVersion } from '@tauri-apps/api/app';

import logoImg from './assets/logo-ap.png';

import LEVELS_DATA from './levels.json';
import CHANGELOG_DATA from './changelog.json';
import { loadStats, saveStats, clearStats } from './lib/persistence';
import { AUDIO_PATHS } from './constants';
import { FaTwitch } from "react-icons/fa";
import "./App.css";
import { HolidaySnowfall, HolidayGarland, HolidaySantaSleigh, HolidayGrowingTree, SantaHatBadge, isWithinHolidayPeriod, getHolidaySeasonId, HOLIDAY_CHILDREN_AVATARS, HOLIDAY_GRINCH_AVATARS, type HolidayCompanionReaction } from './components/HolidayEffects';

export type GameMode = 'solo' | 'teams' | 'holiday';

export interface ActiveHolidayPresent {
  word: string;
  ownerTeam: 'children' | 'grinch';
  spawnedAt: number;
  exclusiveUntil: number;
  unlockedAnnounced?: boolean;
}

export interface ActiveHolidaySnowflake {
  word: string;
  spawnedAt: number;
  expiresAt: number;
}

const SANTA_TRACK_THRESHOLD = 15; // Points on each team's independent rope from center Santa (0) to trigger a present drop
const SANTA_TRACK_MULTIPLIER = 0.5; // Multiplier on word length so the present bar doesn't fill too quickly
const HOLIDAY_PRESENT_TARGET = 10; // First team to collect 10 presents wins
const HOLIDAY_EXCLUSIVE_MS = 10000; // 10 seconds exclusivity window
const SNOWFLAKES_PER_SNOWBALL = 4; // 4 collected snowflakes craft 1 snowball for MVP !snow

export interface TeamMemberStat {
  username: string;
  team: 'blue' | 'red';
  points: number;
  wordsFound: number;
}

interface Level {
  masterWord: string;
  answers: string[];
}

const LEVELS = LEVELS_DATA as Level[];

const INITIAL_TIME = 120; // 2 minutes in seconds

interface Letter {
  id: number;
  char: string;
  isDecoy?: boolean;
  isHidden?: boolean;
}

type SpecialWordType = 'FREEZE' | 'GOLD' | 'TIME' | 'SCANNER' | 'STORM' | 'DARKNESS' | 'TRAP' | 'MYSTERY' | 'LEADER_BLOCK' | 'SHIELD' | 'SELF_STUN' | 'FROST_BITE' | 'PARASITE' | null;

interface FoundWord {
  word: string;
  user: string;
  points: number;
  team?: 'blue' | 'red';
  isCoal?: boolean;
}

interface ChatLog {
  id: string;
  username: string;
  message: string;
  color: string;
  isCorrect?: boolean;
  team?: 'blue' | 'red' | 'children' | 'grinch' | 'spectator';
}

interface UserStats {
  displayName: string; // Store original casing for display
  points: number;
  wins: number;
  roundWins: number;
  gameWins: number;
  masterWordWins: number;
  currentStreak: number;
  maxStreak: number;
  maxLevelReached: number;
  totalShields: number;
  teamMvp?: number;
  blueTeamMvp?: number;
  redTeamMvp?: number;
  holidayPoints?: number;
  holidaySeasonKey?: string;
}

interface DebugLog {
  id: string;
  time: string;
  event: string;
  data: any;
}

export default function App() {
  const [gameState, setGameState] = useState<'lobby' | 'countdown' | 'playing' | 'roundSummary' | 'stats' | 'ended'>('lobby');
  const [debugLogs, setDebugLogs] = useState<DebugLog[]>([]);
  const [showDebug] = useState(false);
  const tmiClientRef = useRef<tmi.Client | null>(null);
  const [countdownValue, setCountdownValue] = useState(5);
  const [levelIndex, setLevelIndex] = useState(0);
  const [levelSequence, setLevelSequence] = useState<number[]>([]);
  const [foundWords, setFoundWords] = useState<FoundWord[]>([]);
  const [sessionScores, setSessionScores] = useState<Record<string, number>>({});
  const [sessionShields, setSessionShields] = useState<Record<string, number>>({});
  const [globalStats, setGlobalStats] = useState<Record<string, UserStats>>({});
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showGameMenu, setShowGameMenu] = useState(false);
  const [helpTab, setHelpTab] = useState<'solo' | 'teams' | 'holiday'>('solo');
  const [showChangelog, setShowChangelog] = useState(false);
  const [shuffledLetters, setShuffledLetters] = useState<Letter[]>([]);
  const lettersPoolRef = useRef<Letter[]>([]);
  const [feedback, setFeedback] = useState<{ message: string; type: 'success' | 'error' | 'freeze' | 'hazard' | null }>({ message: "", type: null });
  const [specialWords, setSpecialWords] = useState<Record<string, SpecialWordType>>({});
  const specialWordsRef = useRef<Record<string, SpecialWordType>>({});
  const [isTimeFrozen, setIsTimeFrozen] = useState(false);
  const [isDarknessActive, setIsDarknessActive] = useState(false);
  const [showRoundWords, setShowRoundWords] = useState(false);
  const [playedMasterWords, setPlayedMasterWords] = useState<string[]>(() => {
    const saved = localStorage.getItem('playedMasterWords');
    return saved ? JSON.parse(saved) : [];
  });
  const [statsTab, setStatsTab] = useState<'world' | 'points' | 'rounds' | 'games' | 'masters' | 'streaks' | 'shields' | 'teamMvp' | 'holiday'>('world');
  const [blockedPlayer, setBlockedPlayer] = useState<{ username: string; expiresAt: number } | null>(null);
  const blockedPlayerRef = useRef<{ username: string; expiresAt: number } | null>(null);
  const [frozenWords, setFrozenWords] = useState<Record<string, number>>({});
  const [activeParasites, setActiveParasites] = useState<Record<string, { victim: string; expiresAt: number }>>({});
  const frozenWordsRef = useRef<Record<string, number>>({});
  const activeParasitesRef = useRef<Record<string, { victim: string; expiresAt: number }>>({});

  // Team Mode States (Drużynówka / Przeciąganie Liny & Holiday Dzieci vs Grinch)
  const [gameMode, setGameMode] = useState<GameMode>(() => {
    const saved = localStorage.getItem('gameMode');
    if (saved === 'teams') return 'teams';
    if (saved === 'holiday') {
      const holidayOk = isWithinHolidayPeriod() || localStorage.getItem('devForceHolidayTheme') === 'true';
      return holidayOk ? 'holiday' : 'solo';
    }
    return 'solo';
  });
  const [teamLobbyPlayers, setTeamLobbyPlayers] = useState<string[]>([]);
  const [blueTeam, setBlueTeam] = useState<string[]>([]);
  const [redTeam, setRedTeam] = useState<string[]>([]);
  const [lobbyContextMenu, setLobbyContextMenu] = useState<{
    x: number;
    y: number;
    player: string;
    source: 'unassigned' | 'blue' | 'red';
  } | null>(null);

  const unassignedPlayers = useMemo(() => {
    const blueSet = new Set(blueTeam.map(p => p.toLowerCase()));
    const redSet = new Set(redTeam.map(p => p.toLowerCase()));
    return teamLobbyPlayers.filter(p => !blueSet.has(p.toLowerCase()) && !redSet.has(p.toLowerCase()));
  }, [teamLobbyPlayers, blueTeam, redTeam]);

  useEffect(() => {
    if (!lobbyContextMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLobbyContextMenu(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lobbyContextMenu]);

  const [ropePosition, setRopePosition] = useState<number>(50); // 50% = Środek, 0% = K.O. Niebiescy, 100% = K.O. Czerwoni
  const [activeAdrenaline, setActiveAdrenaline] = useState<{ word: string; team: 'blue' | 'red'; bonusPull: number } | null>(null);
  const activeAdrenalineRef = useRef<{ word: string; team: 'blue' | 'red'; bonusPull: number } | null>(null);
  useEffect(() => {
    activeAdrenalineRef.current = activeAdrenaline;
  }, [activeAdrenaline]);

  // Host toggle for Adrenaline rescue mechanic in team mode
  const [enableAdrenalineBonus, setEnableAdrenalineBonus] = useState<boolean>(() => {
    const saved = localStorage.getItem('enableAdrenalineBonus');
    return saved !== null ? saved === 'true' : true;
  });
  useEffect(() => {
    localStorage.setItem('enableAdrenalineBonus', String(enableAdrenalineBonus));
  }, [enableAdrenalineBonus]);

  const enableAdrenalineBonusRef = useRef(enableAdrenalineBonus);
  useEffect(() => {
    enableAdrenalineBonusRef.current = enableAdrenalineBonus;
    if (!enableAdrenalineBonus && activeAdrenalineRef.current) {
      setActiveAdrenaline(null);
    }
  }, [enableAdrenalineBonus]);

  // Host configuration for Adrenaline usage limit per team per match: '1' (default), '2', or 'unlimited' (zawsze)
  const [adrenalineLimit, setAdrenalineLimit] = useState<'1' | '2' | 'unlimited'>(() => {
    const saved = localStorage.getItem('adrenalineLimit');
    if (saved === '1' || saved === '2' || saved === 'unlimited') return saved;
    return '1';
  });
  useEffect(() => {
    localStorage.setItem('adrenalineLimit', adrenalineLimit);
  }, [adrenalineLimit]);
  const adrenalineLimitRef = useRef(adrenalineLimit);
  useEffect(() => {
    adrenalineLimitRef.current = adrenalineLimit;
  }, [adrenalineLimit]);

  // Tracks successful adrenaline rescue hits used by each team in the current match
  const [adrenalineUsedCount, setAdrenalineUsedCount] = useState<{ blue: number; red: number }>({ blue: 0, red: 0 });
  const adrenalineUsedCountRef = useRef<{ blue: number; red: number }>({ blue: 0, red: 0 });
  useEffect(() => {
    adrenalineUsedCountRef.current = adrenalineUsedCount;
  }, [adrenalineUsedCount]);

  const [teamScores, setTeamScores] = useState<{ blue: number; red: number }>({ blue: 0, red: 0 });
  const [teamPlayerStats, setTeamPlayerStats] = useState<Record<string, TeamMemberStat>>({});
  const [currentTeamStreak, setCurrentTeamStreak] = useState<{ team: 'blue' | 'red' | null; count: number }>({ team: null, count: 0 });
  const maxTeamStreakRef = useRef<{ blue: number; red: number }>({ blue: 0, red: 0 });
  const [teamMatchWinner, setTeamMatchWinner] = useState<'blue' | 'red' | 'draw' | null>(null);
  const [teamWinReason, setTeamWinReason] = useState<'ko' | 'timeout' | 'clear' | null>(null);
  const [teamRound, setTeamRound] = useState<number>(1);
  const [lastPullDelta, setLastPullDelta] = useState<{ team: 'blue' | 'red'; amount: number; word: string; user: string } | null>(null);

  // Holiday Mode States (Dzieci vs Grinch - dwie niezależne liny od Mikołaja po środku)
  const [holidayTracks, setHolidayTracks] = useState<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const holidayTracksRef = useRef<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const [holidayPresents, setHolidayPresents] = useState<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const holidayPresentsRef = useRef<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const [activeHolidayPresents, setActiveHolidayPresents] = useState<ActiveHolidayPresent[]>([]);
  const activeHolidayPresentsRef = useRef<ActiveHolidayPresent[]>([]);
  const [pendingHolidayPresents, setPendingHolidayPresents] = useState<Array<'children' | 'grinch'>>([]);
  const pendingHolidayPresentsRef = useRef<Array<'children' | 'grinch'>>([]);
  const [holidayCoalWord, setHolidayCoalWord] = useState<string | null>(null);
  const holidayCoalWordRef = useRef<string | null>(null);
  const holidayCoalRoundRef = useRef<number>(-1);
  const [holidayWinner, setHolidayWinner] = useState<'children' | 'grinch' | null>(null);
  const holidayWinnerRef = useRef<'children' | 'grinch' | null>(null);
  const [holidayLastEvent, setHolidayLastEvent] = useState<{ team: 'children' | 'grinch'; amount: number; word: string; user: string; wasPresent?: boolean; queuedPresent?: boolean; isCoal?: boolean } | null>(null);
  const [holidayNow, setHolidayNow] = useState<number>(() => Date.now());
  const [holidaySnowflakes, setHolidaySnowflakes] = useState<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const holidaySnowflakesRef = useRef<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const [holidaySnowballs, setHolidaySnowballs] = useState<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const holidaySnowballsRef = useRef<{ children: number; grinch: number }>({ children: 0, grinch: 0 });
  const [activeSnowflakes, setActiveSnowflakes] = useState<ActiveHolidaySnowflake[]>([]);
  const activeSnowflakesRef = useRef<ActiveHolidaySnowflake[]>([]);
  const nextSnowflakeSpawnAtRef = useRef<number>(0);
  const [holidaySnowFrozenWords, setHolidaySnowFrozenWords] = useState<string[]>([]);
  const holidaySnowFrozenWordsRef = useRef<string[]>([]);
  const [holidayRoundMvps, setHolidayRoundMvps] = useState<{ children: string | null; grinch: string | null }>({ children: null, grinch: null });
  const holidayRoundMvpsRef = useRef<{ children: string | null; grinch: string | null }>({ children: null, grinch: null });
  const [holidaySnowNotice, setHolidaySnowNotice] = useState<{ message: string; tone: 'warning' | 'freeze' | 'info'; expiresAt: number } | null>(null);
  const holidaySnowNoticeRef = useRef<{ message: string; tone: 'warning' | 'freeze' | 'info'; expiresAt: number } | null>(null);

  const showHolidaySnowNotice = useCallback((message: string, tone: 'warning' | 'freeze' | 'info' = 'info', durationMs: number = 5500) => {
    const payload = { message, tone, expiresAt: Date.now() + durationMs };
    holidaySnowNoticeRef.current = payload;
    setHolidaySnowNotice(payload);
  }, []);

  // Host toggle and mode for Team Combo Streak (default: FALSE / wyłączone)
  const [enableTeamStreak, setEnableTeamStreak] = useState<boolean>(() => {
    const saved = localStorage.getItem('enableTeamStreak');
    return saved !== null ? saved === 'true' : false;
  });
  useEffect(() => {
    localStorage.setItem('enableTeamStreak', String(enableTeamStreak));
  }, [enableTeamStreak]);
  const enableTeamStreakRef = useRef(enableTeamStreak);
  useEffect(() => {
    enableTeamStreakRef.current = enableTeamStreak;
  }, [enableTeamStreak]);

  const [teamStreakMode, setTeamStreakMode] = useState<'balanced' | 'dynamic' | 'aggressive'>(() => {
    const saved = localStorage.getItem('teamStreakMode');
    if (saved === 'balanced' || saved === 'dynamic' || saved === 'aggressive') return saved;
    return 'balanced'; // Default: balanced (max +35%)
  });
  useEffect(() => {
    localStorage.setItem('teamStreakMode', teamStreakMode);
  }, [teamStreakMode]);
  const teamStreakModeRef = useRef(teamStreakMode);
  useEffect(() => {
    teamStreakModeRef.current = teamStreakMode;
  }, [teamStreakMode]);

  const getStreakBonusPercent = useCallback((count: number, mode: 'balanced' | 'dynamic' | 'aggressive') => {
    if (count < 2) return 0;
    if (mode === 'balanced') {
      return count === 2 ? 15 : count === 3 ? 25 : 35;
    } else if (mode === 'dynamic') {
      return count === 2 ? 20 : count === 3 ? 35 : 50;
    } else {
      return count === 2 ? 25 : count === 3 ? 45 : 65;
    }
  }, []);

  useEffect(() => {
    blockedPlayerRef.current = blockedPlayer;
  }, [blockedPlayer]);

  useEffect(() => {
    frozenWordsRef.current = frozenWords;
  }, [frozenWords]);

  useEffect(() => {
    activeParasitesRef.current = activeParasites;
  }, [activeParasites]);
  
  // Layout Scaling Settings
  const [wordScale, setWordScale] = useState(() => {
    const saved = localStorage.getItem('wordScale');
    return saved ? parseFloat(saved) : 1;
  });
  const [diceScale, setDiceScale] = useState(() => {
    const saved = localStorage.getItem('diceScale');
    return saved ? parseFloat(saved) : 1;
  });
  const [diceSpacing, setDiceSpacing] = useState(() => {
    const saved = localStorage.getItem('diceSpacing');
    return saved ? parseInt(saved) : 24; // Default md:gap-6 is 24px
  });
  const [wordCols, setWordCols] = useState(() => {
    const saved = localStorage.getItem('wordCols');
    return saved ? parseInt(saved) : 3;
  });
  const [wordHeight, setWordHeight] = useState(() => {
    const saved = localStorage.getItem('wordHeight');
    return saved ? parseInt(saved) : 96; // Default 24rem (96px)
  });
  const [isCompactLayout, setIsCompactLayout] = useState(() => {
    const saved = localStorage.getItem('isCompactLayout');
    return saved === 'true';
  });

  const [showDevPanel, setShowDevPanel] = useState(false);
  const [isDevAuthorized, setIsDevAuthorized] = useState(false);
  const [devPasswordInput, setDevPasswordInput] = useState("");
  const [devCustomGuessWord, setDevCustomGuessWord] = useState("");
  const [isHolidayDate, setIsHolidayDate] = useState<boolean>(() => isWithinHolidayPeriod());
  const [devForceHolidayTheme, setDevForceHolidayTheme] = useState<boolean>(() => {
    return localStorage.getItem('devForceHolidayTheme') === 'true';
  });
  useEffect(() => {
    localStorage.setItem('devForceHolidayTheme', String(devForceHolidayTheme));
  }, [devForceHolidayTheme]);
  useEffect(() => {
    const checkDate = () => setIsHolidayDate(isWithinHolidayPeriod());
    checkDate();
    const timer = setInterval(checkDate, 60000);
    return () => clearInterval(timer);
  }, []);
  const isHolidayActive = isHolidayDate || devForceHolidayTheme;
  const isHolidayActiveRef = useRef(isHolidayActive);
  useEffect(() => {
    isHolidayActiveRef.current = isHolidayActive;
    if (isHolidayActive) {
      document.documentElement.classList.add('theme-christmas');
    } else {
      document.documentElement.classList.remove('theme-christmas');
      if (gameModeRef.current === 'holiday' && gameStateRef.current === 'lobby') {
        setGameMode('solo');
        localStorage.setItem('gameMode', 'solo');
      }
    }
    return () => {
      document.documentElement.classList.remove('theme-christmas');
    };
  }, [isHolidayActive]);

  const currentHolidaySeasonId = getHolidaySeasonId();
  const [blizzardMode, setBlizzardMode] = useState<boolean>(false);

  // Automatic random gentle blizzard ("Zamieć") bursts during holiday edition
  useEffect(() => {
    if (!isHolidayActive) {
      setBlizzardMode(false);
      return;
    }

    let timerId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const scheduleNext = (currentlyOn: boolean) => {
      if (cancelled) return;
      const delayMs = currentlyOn
        ? 10000 + Math.random() * 6000   // Active breeze lasts 10s – 16s
        : 22000 + Math.random() * 26000; // Calm interval lasts 22s – 48s
      timerId = setTimeout(() => {
        if (cancelled) return;
        const nextState = !currentlyOn;
        setBlizzardMode(nextState);
        scheduleNext(nextState);
      }, delayMs);
    };

    scheduleNext(false);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [isHolidayActive]);

  const [gustActive, setGustActive] = useState<boolean>(false);
  const gustTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerSnowGust = useCallback((ms: number = 3200) => {
    if (!isHolidayActiveRef.current) return;
    if (gustTimeoutRef.current) clearTimeout(gustTimeoutRef.current);
    setGustActive(true);
    gustTimeoutRef.current = setTimeout(() => {
      setGustActive(false);
    }, ms);
  }, []);

  const [showSantaSleigh, setShowSantaSleigh] = useState<boolean>(false);
  const santaSleighTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerSantaSleigh = useCallback((ms: number = 7000) => {
    if (!isHolidayActiveRef.current) return;
    if (santaSleighTimeoutRef.current) clearTimeout(santaSleighTimeoutRef.current);
    setShowSantaSleigh(true);
    santaSleighTimeoutRef.current = setTimeout(() => {
      setShowSantaSleigh(false);
    }, ms);
  }, []);

  const [holidayCompanionReaction, setHolidayCompanionReaction] = useState<HolidayCompanionReaction | null>(null);
  const companionReactionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerCompanionReaction = useCallback((side: 'children' | 'grinch', type: 'present' | 'coal', byUser?: string) => {
    if (!isHolidayActiveRef.current) return;
    if (companionReactionTimeoutRef.current) clearTimeout(companionReactionTimeoutRef.current);
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setHolidayCompanionReaction({ id, side, type, byUser });
    companionReactionTimeoutRef.current = setTimeout(() => {
      setHolidayCompanionReaction(null);
    }, type === 'present' ? 2700 : 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (gustTimeoutRef.current) clearTimeout(gustTimeoutRef.current);
      if (santaSleighTimeoutRef.current) clearTimeout(santaSleighTimeoutRef.current);
      if (companionReactionTimeoutRef.current) clearTimeout(companionReactionTimeoutRef.current);
    };
  }, []);

  const [holidayTreeStage, setHolidayTreeStage] = useState<number>(0);
  const effectiveTreeStage = gameMode === 'holiday'
    ? Math.min(10, holidayTreeStage + holidayPresents.children + holidayPresents.grinch)
    : Math.min(10, holidayTreeStage);

  const [holidayAvatarPair, setHolidayAvatarPair] = useState<{ childIdx: number; grinchIdx: number }>(() => ({
    childIdx: Math.floor(Math.random() * HOLIDAY_CHILDREN_AVATARS.length),
    grinchIdx: Math.floor(Math.random() * HOLIDAY_GRINCH_AVATARS.length)
  }));

  const [holidayDisplayNicks, setHolidayDisplayNicks] = useState<{ left: string | null; right: string | null }>({
    left: null,
    right: null
  });

  const randomizeHolidayAvatars = useCallback((modeOverride?: 'solo' | 'teams' | 'holiday', freshSession = false) => {
    setHolidayAvatarPair(prev => {
      const pickNext = (prevIdx: number, len: number) => {
        if (len <= 1) return 0;
        const candidates = Array.from({ length: len }, (_, i) => i).filter(i => i !== prevIdx);
        return candidates[Math.floor(Math.random() * candidates.length)];
      };
      return {
        childIdx: pickNext(prev.childIdx, HOLIDAY_CHILDREN_AVATARS.length),
        grinchIdx: pickNext(prev.grinchIdx, HOLIDAY_GRINCH_AVATARS.length)
      };
    });

    const mode = modeOverride ?? gameModeRef.current;
    const pickNick = (pool: string[], prevNick: string | null, exclude?: string | null): string | null => {
      const unique = Array.from(new Set(pool.map(p => p.trim()).filter(Boolean)));
      const available = exclude ? unique.filter(p => p.toLowerCase() !== exclude.toLowerCase()) : unique;
      if (available.length === 0) return null;
      const withoutPrev = available.length > 1 && prevNick
        ? available.filter(p => p.toLowerCase() !== prevNick.toLowerCase())
        : available;
      const candidates = withoutPrev.length > 0 ? withoutPrev : available;
      return candidates[Math.floor(Math.random() * candidates.length)];
    };

    setHolidayDisplayNicks(prev => {
      if (mode === 'teams' || mode === 'holiday') {
        return {
          left: pickNick(blueTeamRef.current, prev.left),
          right: pickNick(redTeamRef.current, prev.right)
        };
      }
      if (freshSession) {
        return { left: null, right: null };
      }
      const soloPool = [
        ...Object.keys(sessionScoresRef.current || {}),
        ...foundWordsRef.current.map(fw => fw.user).filter(Boolean)
      ];
      const nextLeft = pickNick(soloPool, prev.left);
      const nextRight = pickNick(soloPool, prev.right, nextLeft);
      return { left: nextLeft, right: nextRight };
    });
  }, []);

  useEffect(() => {
    if (gameState !== 'playing' || gameMode !== 'solo') return;
    const activePool = Array.from(new Set([
      ...Object.keys(sessionScores || {}),
      ...foundWords.map(fw => fw.user).filter(Boolean)
    ]));
    if (activePool.length === 0) return;

    setHolidayDisplayNicks(prev => {
      if (prev.left && prev.right) return prev;
      let nextLeft = prev.left;
      let nextRight = prev.right;
      if (!nextLeft) {
        const candidates = activePool.filter(n => !nextRight || n.toLowerCase() !== nextRight.toLowerCase());
        const pool = candidates.length > 0 ? candidates : activePool;
        nextLeft = pool[Math.floor(Math.random() * pool.length)];
      }
      if (!nextRight) {
        const candidates = activePool.filter(n => !nextLeft || n.toLowerCase() !== nextLeft.toLowerCase());
        if (candidates.length > 0) {
          nextRight = candidates[Math.floor(Math.random() * candidates.length)];
        }
      }
      if (nextLeft === prev.left && nextRight === prev.right) return prev;
      return { left: nextLeft, right: nextRight };
    });
  }, [gameState, gameMode, sessionScores, foundWords]);

  const [appVersion, setAppVersion] = useState(CHANGELOG_DATA[0]?.version || '0.2.4');
  const [timeLeft, setTimeLeft] = useState(INITIAL_TIME);
  const [hints, setHints] = useState<Record<string, number[]>>({}); // word: revealedIndices[]
  const [lastActionTime, setLastActionTime] = useState(Date.now());

  // Audio Settings
  const [soundVolume, setSoundVolume] = useState(0.5);
  const [musicVolume, setMusicVolume] = useState(0.1);
  const [settingsTab, setSettingsTab] = useState<'audio' | 'layout' | 'twitch' | 'admin' | 'developer'>('audio');
  const [showSettings, setShowSettings] = useState(false);
  
  // Tauri Updater States
  const [updateStatus, setUpdateStatus] = useState<{
    version: string;
    body?: string;
    date?: string;
  } | null>(null);
  const updateObjectRef = useRef<any>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const musicRef = useRef<HTMLAudioElement | null>(null);
  const warningRef = useRef<HTMLAudioElement | null>(null);

  const playSound = useCallback((path: string, volumeScale: number = 1) => {
    const audio = new Audio(path);
    audio.volume = soundVolume * volumeScale;
    audio.play().catch(e => console.log("Sound blocked:", e));
  }, [soundVolume]);

  const showFeedback = useCallback((message: string, type: 'success' | 'error' | 'freeze' | 'hazard', soundKey?: keyof typeof AUDIO_PATHS) => {
    setFeedback({ message, type });
    
    let soundUrl: string = "";
    
    if (soundKey && AUDIO_PATHS[soundKey]) {
      soundUrl = AUDIO_PATHS[soundKey];
    } else {
      // Fallbacks if no specific soundKey provided
      soundUrl = type === 'success' 
        ? AUDIO_PATHS.WORD_CORRECT
        : type === 'freeze'
          ? AUDIO_PATHS.BONUS_FREEZE
          : type === 'hazard'
            ? AUDIO_PATHS.HAZARD_TRAP
            : AUDIO_PATHS.WORD_CORRECT;
    }
    
    if (soundUrl) {
      playSound(soundUrl, 1);
    }

    setTimeout(() => setFeedback({ message: "", type: null }), 2000);
  }, [playSound]);

  const currentMusicPathRef = useRef<string>('');
  const holidayMusicMissingRef = useRef<boolean>(false);

  // Manage background music (automatically plays Christmas music during holiday period when available)
  useEffect(() => {
    const desiredPath =
      isHolidayActive && !holidayMusicMissingRef.current
        ? AUDIO_PATHS.HOLIDAY_BACKGROUND_MUSIC
        : AUDIO_PATHS.BACKGROUND_MUSIC;

    if (!musicRef.current || currentMusicPathRef.current !== desiredPath) {
      if (musicRef.current) {
        musicRef.current.pause();
        musicRef.current.onerror = null;
      }
      const audio = new Audio(desiredPath);
      audio.loop = true;
      audio.onerror = () => {
        if (desiredPath === AUDIO_PATHS.HOLIDAY_BACKGROUND_MUSIC && !holidayMusicMissingRef.current) {
          holidayMusicMissingRef.current = true;
          const fallback = new Audio(AUDIO_PATHS.BACKGROUND_MUSIC);
          fallback.loop = true;
          fallback.volume = musicVolume;
          currentMusicPathRef.current = AUDIO_PATHS.BACKGROUND_MUSIC;
          musicRef.current = fallback;
          fallback.play().catch(e => console.log("Music blocked until interaction:", e));
        }
      };
      currentMusicPathRef.current = desiredPath;
      musicRef.current = audio;
    }

    musicRef.current.volume = musicVolume;
    musicRef.current.play().catch(e => console.log("Music blocked until interaction:", e));
  }, [musicVolume, gameState, isHolidayActive]);

  useEffect(() => {
    return () => {
      if (musicRef.current) {
        musicRef.current.pause();
      }
    };
  }, []);
  
  // Time warning sound (looping from 20s)
  useEffect(() => {
    if (gameState === 'playing' && timeLeft <= 20 && timeLeft > 0 && !isTimeFrozen) {
      if (!warningRef.current) {
        warningRef.current = new Audio(AUDIO_PATHS.TIME_WARNING);
        warningRef.current.loop = true;
      }
      warningRef.current.volume = soundVolume;
      warningRef.current.play().catch(e => console.log("Warning sound blocked:", e));
    } else {
      if (warningRef.current) {
        warningRef.current.pause();
        warningRef.current.currentTime = 0;
      }
    }

    return () => {
      if (warningRef.current) {
        warningRef.current.pause();
      }
    };
  }, [timeLeft, gameState, isTimeFrozen, soundVolume]);

  const addDebugLog = useCallback((event: string, data: any) => {
    const log: DebugLog = {
      id: Math.random().toString(),
      time: new Date().toLocaleTimeString(),
      event,
      data
    };
    setDebugLogs(prev => [log, ...prev].slice(0, 50));
    console.log(`[DEBUG] ${event}`, data);
  }, []);

  // Twitch states from user snippet
  const [inputValue, setInputValue] = useState("");
  const [activeChannel, setActiveChannel] = useState("");
  const [messages, setMessages] = useState<ChatLog[]>([]);
  const [status, setStatus] = useState("Wpisz kanał, aby zacząć");
  const [isConnected, setIsConnected] = useState(false);

  const generateLevelSequence = useCallback(() => {
    // History Management: We want to exclude words seen in previous games
    // Filter out already played words from the total pool
    let availableIndices = LEVELS.map((_, i) => i).filter(i => !playedMasterWords.includes(LEVELS[i].masterWord));
    
    // If we've played a significant portion (e.g., > 90% of pool or less than 5 words left),
    // we clear the history to allow words back in, but we always try to avoid the absolute last few.
    if (availableIndices.length < 5) {
      // Keep only the last 10 words in history to avoid immediate repetition even after reset
      const recentHistory = playedMasterWords.slice(-10);
      setPlayedMasterWords(recentHistory);
      availableIndices = LEVELS.map((_, i) => i).filter(i => !recentHistory.includes(LEVELS[i].masterWord));
      
      addDebugLog("Word rotation reset", { remainingWords: availableIndices.length });
    }

    const sevenLetterIndices = availableIndices.filter(i => LEVELS[i].masterWord.length === 7);
    const otherIndices = availableIndices.filter(i => LEVELS[i].masterWord.length !== 7);
    
    const shuffledSeven = [...sevenLetterIndices].sort(() => Math.random() - 0.5);
    const shuffledOthers = [...otherIndices].sort(() => Math.random() - 0.5);
    
    // Mix and match to create a progression (easier 7-letter words first)
    const firstCount = Math.min(shuffledSeven.length, 5);
    const firstPart = shuffledSeven.slice(0, firstCount);
    const remainingSeven = shuffledSeven.slice(firstCount);
    const secondPart = [...shuffledOthers, ...remainingSeven].sort(() => Math.random() - 0.5);
    
    const finalSequence = [...firstPart, ...secondPart];
    addDebugLog("Generated new level sequence", { length: finalSequence.length });
    return finalSequence;
  }, [playedMasterWords, addDebugLog]);

  // Initialize random level sequence and load stats
  useEffect(() => {
    setLevelSequence(generateLevelSequence());

    // Fetch version from Tauri if available
    const fetchVersion = async () => {
      try {
        if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
          const version = await getVersion();
          setAppVersion(version);
        }
      } catch (err) {
        console.error("Failed to get version:", err);
      }
    };
    fetchVersion();

    // Load stats from Persistence Service (Tauri Store or localStorage)
    loadStats().then(saved => {
      if (saved) {
        setGlobalStats(saved);
      }
    });

    // Check for updates if running in Tauri
    const checkForUpdates = async () => {
      try {
        if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
          const update = await check();
          if (update) {
            updateObjectRef.current = update;
            setUpdateStatus({
              version: update.version,
              body: update.body,
              date: update.date
            });
            setShowUpdateModal(true);
            addDebugLog("Update Found", { version: update.version });
          }
        }
      } catch (err) {
        console.error("Update check failed:", err);
        addDebugLog("Update Check Error", err);
      }
    };

    checkForUpdates();
  }, []);

  const handleUpdate = async () => {
    if (!updateObjectRef.current) return;
    
    try {
      setIsDownloading(true);
      setUpdateError(null);
      setDownloadProgress(0);
      
      let downloaded = 0;
      let contentLength = 0;
      
      addDebugLog("Starting update download", { version: updateObjectRef.current.version });
      
      // We'll use download() then install() for more control
      await updateObjectRef.current.download((event: any) => {
        switch (event.event) {
          case 'Started':
            contentLength = event.data.contentLength || 0;
            addDebugLog("Update Download Started", { contentLength });
            break;
          case 'Progress':
            downloaded += event.data.chunkLength;
            if (contentLength > 0) {
              const progress = Math.round((downloaded / contentLength) * 100);
              setDownloadProgress(progress);
              // Avoid spamming logs too much, but log significant progress
              if (progress % 25 === 0) {
                addDebugLog("Download Progress", { progress, downloaded, total: contentLength });
              }
            }
            break;
          case 'Finished':
            addDebugLog("Update Download Finished", {});
            break;
        }
      });
      
      addDebugLog("Installation starting...", {});
      // install() will return after the installation procedure is started
      await updateObjectRef.current.install();
      
      addDebugLog("Installation command sent, relaunching in 1s...", {});
      
      // On Windows, the installer might take over, but we signal relaunch just in case
      setTimeout(async () => {
        try {
          await relaunch();
        } catch (e) {
          addDebugLog("Relaunch skipped - likely installer is running", e);
        }
      }, 1500);

    } catch (err) {
      console.error("Update failed:", err);
      setUpdateError("Błąd podczas aktualizacji: " + (err instanceof Error ? err.message : String(err)));
      setIsDownloading(false);
      addDebugLog("Update Error Detail", err);
    }
  };

  // Save layout and word history settings to localStorage
  useEffect(() => {
    localStorage.setItem('wordScale', wordScale.toString());
    localStorage.setItem('diceScale', diceScale.toString());
    localStorage.setItem('diceSpacing', diceSpacing.toString());
    localStorage.setItem('wordCols', wordCols.toString());
    localStorage.setItem('wordHeight', wordHeight.toString());
    localStorage.setItem('isCompactLayout', isCompactLayout.toString());
    localStorage.setItem('playedMasterWords', JSON.stringify(playedMasterWords));
  }, [wordScale, diceScale, diceSpacing, wordCols, wordHeight, isCompactLayout, playedMasterWords]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (messages.length > 0) {
      const bottom = document.getElementById('chat-bottom');
      bottom?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const currentLevel = useMemo(() => {
    const idx = levelSequence[levelIndex] ?? 0;
    return LEVELS[idx];
  }, [levelIndex, levelSequence]);
  
  const possibleAnswers = useMemo(() => 
    (Array.from(new Set(currentLevel.answers.map(a => a.toUpperCase()))) as string[])
      .sort((a, b) => b.length - a.length || a.localeCompare(b))
  , [currentLevel]);

  const totalLettersInLevel = useMemo(() => {
    return possibleAnswers.reduce((acc, word) => acc + word.length, 0);
  }, [possibleAnswers]);

  const foundLettersInLevel = useMemo(() => {
    return foundWords.reduce((acc, fw) => acc + fw.word.length, 0);
  }, [foundWords]);

  const completionRate = useMemo(() => {
    if (totalLettersInLevel === 0) return 0;
    return (foundLettersInLevel / totalLettersInLevel) * 100;
  }, [foundLettersInLevel, totalLettersInLevel]);

  const targetLetters = useMemo(() => {
    return Math.ceil(totalLettersInLevel * 0.7);
  }, [totalLettersInLevel]);

  const currentLeader = useMemo(() => {
    const players = Object.entries(sessionScores) as [string, number][];
    if (players.length === 0) return null;
    return players.sort((a, b) => b[1] - a[1])[0][0];
  }, [sessionScores]);

  const exitToLobby = useCallback(() => {
    setGameState('lobby');
    setFoundWords([]);
    setSessionScores({});
    setLevelIndex(0);
    setShowRoundWords(false);
    setLevelSequence(generateLevelSequence());
    setTimeLeft(INITIAL_TIME);
    setHints({});
    setIsTimeFrozen(false);
    setBlockedPlayer(null);
    setSessionShields({});
    setTeamRound(1);
    setRopePosition(50);
    setTeamScores({ blue: 0, red: 0 });
    setTeamPlayerStats({});
    setCurrentTeamStreak({ team: null, count: 0 });
    setTeamMatchWinner(null);
    setTeamWinReason(null);
    setLastPullDelta(null);
    teamMvpAwardedRef.current = false;
    setActiveAdrenaline(null);
    setAdrenalineUsedCount({ blue: 0, red: 0 });
    adrenalineUsedCountRef.current = { blue: 0, red: 0 };
    setHolidayTracks({ children: 0, grinch: 0 });
    holidayTracksRef.current = { children: 0, grinch: 0 };
    setHolidayPresents({ children: 0, grinch: 0 });
    holidayPresentsRef.current = { children: 0, grinch: 0 };
    setActiveHolidayPresents([]);
    activeHolidayPresentsRef.current = [];
    setPendingHolidayPresents([]);
    pendingHolidayPresentsRef.current = [];
    setHolidayCoalWord(null);
    holidayCoalWordRef.current = null;
    holidayCoalRoundRef.current = -1;
    setHolidayWinner(null);
    holidayWinnerRef.current = null;
    setHolidayLastEvent(null);
    setHolidaySnowflakes({ children: 0, grinch: 0 });
    holidaySnowflakesRef.current = { children: 0, grinch: 0 };
    setHolidaySnowballs({ children: 0, grinch: 0 });
    holidaySnowballsRef.current = { children: 0, grinch: 0 };
    setActiveSnowflakes([]);
    activeSnowflakesRef.current = [];
    nextSnowflakeSpawnAtRef.current = 0;
    setHolidaySnowFrozenWords([]);
    holidaySnowFrozenWordsRef.current = [];
    setHolidayRoundMvps({ children: null, grinch: null });
    holidayRoundMvpsRef.current = { children: null, grinch: null };
    setHolidaySnowNotice(null);
    holidaySnowNoticeRef.current = null;
    matchEndingRef.current = false;
    teamMatchWinnerRef.current = null;
    teamWinReasonRef.current = null;
  }, [generateLevelSequence]);

  // Use Refs for logic that needs stable values without re-triggering effects
  const gameStateRef = useRef(gameState);
  const possibleAnswersRef = useRef(possibleAnswers);
  const currentLevelRef = useRef(currentLevel);
  const foundWordsRef = useRef(foundWords);
  const sessionScoresRef = useRef(sessionScores);
  const sessionShieldsRef = useRef(sessionShields);
  const awardProcessedRef = useRef(false);
  const sessionAwardedRef = useRef(false);
  const levelIndexRef = useRef(levelIndex);
  const currentSessionIdRef = useRef<string | null>(null);
  const lastProcessedLevelRef = useRef(-1);
  const processedWordsInRoundRef = useRef<Set<string>>(new Set());

  // Team Mode Refs
  const gameModeRef = useRef(gameMode);
  const teamLobbyPlayersRef = useRef(teamLobbyPlayers);
  const blueTeamRef = useRef(blueTeam);
  const redTeamRef = useRef(redTeam);
  const ropePositionRef = useRef(ropePosition);
  const currentTeamStreakRef = useRef(currentTeamStreak);
  const teamMatchWinnerRef = useRef(teamMatchWinner);
  const teamWinReasonRef = useRef(teamWinReason);
  const teamRoundRef = useRef(teamRound);
  const teamPlayerStatsRef = useRef(teamPlayerStats);
  const teamMvpAwardedRef = useRef(false);
  const matchEndingRef = useRef(false);

  // Sync refs immediately in render
  gameStateRef.current = gameState;
  possibleAnswersRef.current = possibleAnswers;
  currentLevelRef.current = currentLevel;
  foundWordsRef.current = foundWords;
  sessionScoresRef.current = sessionScores;
  sessionShieldsRef.current = sessionShields;
  levelIndexRef.current = levelIndex;
  gameModeRef.current = gameMode;
  teamLobbyPlayersRef.current = teamLobbyPlayers;
  blueTeamRef.current = blueTeam;
  redTeamRef.current = redTeam;
  ropePositionRef.current = ropePosition;
  currentTeamStreakRef.current = currentTeamStreak;
  teamMatchWinnerRef.current = teamMatchWinner;
  teamWinReasonRef.current = teamWinReason;
  teamRoundRef.current = teamRound;
  teamPlayerStatsRef.current = teamPlayerStats;

  const totalLettersRef = useRef(0);
  totalLettersRef.current = totalLettersInLevel;
  const foundLettersRef = useRef(0);
  foundLettersRef.current = foundLettersInLevel;

  // Adrenaline Rescue Mechanic (Bonus Ostatniej Szansy dla zagrożonej drużyny)
  // Aktywny TYLKO gdy drużyna ma ściśle mniej niż 15% siły liny (<15 PKT) i włączony przez hosta.
  // Jeśli drużyna odbije i ma >= 15%, bonus natychmiast znika.
  // Jeśli drużyna mająca <15% trafi inne hasło, bonus przepada na czas trwania tego zagrożenia.
  useEffect(() => {
    if (gameState !== 'playing' || gameMode !== 'teams' || !enableAdrenalineBonus) {
      if (activeAdrenalineRef.current) setActiveAdrenaline(null);
      return;
    }

    // Determine if a team has strictly less than 15% rope strength
    // Blue points = ropePosition (0 to 100). If ropePosition < 15, Blue is endangered (<15%)
    // Red points = 100 - ropePosition (0 to 100). If ropePosition > 85, Red is endangered (<15%)
    let endangeredTeam: 'blue' | 'red' | null = null;
    if (ropePosition < 15) {
      endangeredTeam = 'blue';
    } else if (ropePosition > 85) {
      endangeredTeam = 'red';
    }

    // If neither team is strictly < 15%, clear any active adrenaline immediately!
    if (!endangeredTeam) {
      if (activeAdrenalineRef.current) setActiveAdrenaline(null);
      return;
    }

    // Check if team has already reached their Adrenaline limit for this match
    const maxAllowed = adrenalineLimitRef.current === 'unlimited' ? Infinity : parseInt(adrenalineLimitRef.current, 10);
    if (adrenalineUsedCountRef.current[endangeredTeam] >= maxAllowed) {
      if (activeAdrenalineRef.current) setActiveAdrenaline(null);
      return;
    }

    // If an adrenaline word is already active for this team and still unsolved, keep it
    if (activeAdrenalineRef.current && activeAdrenalineRef.current.team === endangeredTeam) {
      const isStillUnsolved = possibleAnswers.includes(activeAdrenalineRef.current.word) &&
        !foundWords.some(fw => fw.word === activeAdrenalineRef.current?.word);
      if (isStillUnsolved) return;
    }

    // Find unrevealed / unsolved words
    const solvedSet = new Set(foundWords.map(fw => fw.word));
    const unsolvedWords = possibleAnswers.filter(w => !solvedSet.has(w));
    if (unsolvedWords.length === 0) return;

    // Pick a candidate word (prefer non-masterWord if possible)
    const candidateWords = unsolvedWords.filter(w => w !== currentLevel?.masterWord);
    const targetWord = candidateWords.length > 0 
      ? candidateWords[Math.floor(Math.random() * candidateWords.length)] 
      : unsolvedWords[Math.floor(Math.random() * unsolvedWords.length)];

    if (targetWord) {
      const bonus = 10;
      setActiveAdrenaline({
        word: targetWord,
        team: endangeredTeam,
        bonusPull: bonus
      });
      const teamLabel = endangeredTeam === 'blue' ? 'NIEBIESKICH' : 'CZERWONYCH';
      const maxUses = adrenalineLimitRef.current === 'unlimited' ? '∞' : adrenalineLimitRef.current;
      const currentUse = adrenalineUsedCountRef.current[endangeredTeam] + 1;
      const useLabel = adrenalineLimitRef.current === 'unlimited' ? '' : ` (Użycie ${currentUse}/${maxUses})`;
      showFeedback(`⚡ ALARM! POLE ADRENALINY DLA ${teamLabel} (<15%)${useLabel}! ZGADNIJ, ABY ODBIĆ LINĘ! ⚡`, endangeredTeam === 'blue' ? 'freeze' : 'hazard');
    }
  }, [ropePosition, gameState, gameMode, enableAdrenalineBonus, adrenalineLimit, adrenalineUsedCount, possibleAnswers, foundWords, currentLevel, showFeedback]);

  // Logic for awarding round and session wins
  const processRoundResults = useCallback((isSuccess: boolean) => {
    // ATOMIC GUARDS
    // 1. Prevent overlapping calls in the same round transition
    if (awardProcessedRef.current) return;
    // 2. Only process if we are actually playing
    if (gameStateRef.current !== 'playing') return;
    
    awardProcessedRef.current = true;
    
    addDebugLog("Processing Results", { isSuccess, level: levelIndex, sessionId: currentSessionIdRef.current });

    if (gameModeRef.current === 'holiday') {
      setActiveAdrenaline(null);
      let winner = holidayWinnerRef.current;
      if (!winner) {
        if (holidayPresentsRef.current.children >= HOLIDAY_PRESENT_TARGET) {
          winner = 'children';
          holidayWinnerRef.current = 'children';
          setHolidayWinner('children');
        } else if (holidayPresentsRef.current.grinch >= HOLIDAY_PRESENT_TARGET) {
          winner = 'grinch';
          holidayWinnerRef.current = 'grinch';
          setHolidayWinner('grinch');
        } else {
          winner = null;
          holidayWinnerRef.current = null;
          setHolidayWinner(null);
          matchEndingRef.current = false;
        }
      }
      if (winner !== null) {
        pendingHolidayPresentsRef.current = [];
        setPendingHolidayPresents([]);
      }
      addDebugLog("Holiday Round Finished", {
        winner,
        presents: holidayPresentsRef.current,
        holidayTracks: holidayTracksRef.current,
        pendingPresents: pendingHolidayPresentsRef.current
      });
    }

    let roundTeamWinner: 'blue' | 'red' | 'draw' | null = null;
    if (gameModeRef.current === 'teams') {
      setActiveAdrenaline(null);
      let winner = teamMatchWinnerRef.current;
      let reason = teamWinReasonRef.current;
      if (!winner) {
        if (ropePositionRef.current >= 100) {
          winner = 'blue';
          reason = 'ko';
          teamMatchWinnerRef.current = 'blue';
          teamWinReasonRef.current = 'ko';
          setTeamMatchWinner('blue');
          setTeamWinReason('ko');
        } else if (ropePositionRef.current <= 0) {
          winner = 'red';
          reason = 'ko';
          teamMatchWinnerRef.current = 'red';
          teamWinReasonRef.current = 'ko';
          setTeamMatchWinner('red');
          setTeamWinReason('ko');
        } else {
          // NO K.O.! The match continues into the next round!
          winner = null;
          reason = null;
          teamMatchWinnerRef.current = null;
          teamWinReasonRef.current = null;
          setTeamMatchWinner(null);
          setTeamWinReason(null);
          matchEndingRef.current = false;
        }
      }
      roundTeamWinner = winner;
      addDebugLog("Team Match Round Finished", { winner, reason, preservedRope: ropePositionRef.current, isKO: !!winner });
    }

    const contributors = foundWordsRef.current.reduce((acc, fw) => {
      const key = fw.user.toLowerCase();
      acc[key] = (acc[key] || 0) + (fw.isCoal ? 0 : fw.word.length);
      return acc;
    }, {} as Record<string, number>);
    const sortedRound = (Object.entries(contributors) as [string, number][]).sort((a, b) => b[1] - a[1]);

    // Prepare team MVP awards BEFORE the React state updater.
    // State updater callbacks must stay pure: React StrictMode may invoke them twice.
    const teamWinner = roundTeamWinner || teamMatchWinnerRef.current;
    const isTeamWin = gameModeRef.current === 'teams' && (teamWinner === 'blue' || teamWinner === 'red');
    let blueMvpUser: string | undefined;
    let redMvpUser: string | undefined;
    if (isTeamWin && !teamMvpAwardedRef.current) {
      teamMvpAwardedRef.current = true;
      const allMemberStats = Object.values(teamPlayerStatsRef.current || {}) as TeamMemberStat[];
      const blueStats = allMemberStats.filter(p => p.team === 'blue' && p.points > 0);
      const redStats = allMemberStats.filter(p => p.team === 'red' && p.points > 0);
      blueMvpUser = [...blueStats].sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound)[0]?.username;
      redMvpUser = [...redStats].sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound)[0]?.username;
      addDebugLog('Team MVP candidates prepared', {
        winner: teamWinner,
        blueMvpUser: blueMvpUser || null,
        redMvpUser: redMvpUser || null,
        bluePlayersWithPoints: blueStats.length,
        redPlayersWithPoints: redStats.length
      });
    }

    setGlobalStats(prev => {
      const next = { ...prev };
      const roundPlayerSet = new Set(Object.keys(contributors));

      // Update maxLevelReached for all contributors in this round (ONLY in classic mode)
      if (gameModeRef.current === 'solo') {
        roundPlayerSet.forEach(userKey => {
          if (next[userKey]) {
            next[userKey] = {
              ...next[userKey],
              maxLevelReached: Math.max(next[userKey].maxLevelReached || 0, levelIndex + 1)
            };
          }
        });
      }

      // 1. Award Round Win to #1 (Leader) ALWAYS, regardless of isSuccess
      // This ensures the leader of the round is recognized even on failure
      if (sortedRound.length > 0) {
        const roundWinnerKey = sortedRound[0][0];
        if (next[roundWinnerKey]) {
          next[roundWinnerKey] = {
            ...next[roundWinnerKey],
            roundWins: (next[roundWinnerKey].roundWins || 0) + 1
          };
          addDebugLog("Awarded ROUND Win", { user: roundWinnerKey });
        }
      }

      // 2. Award Participation and Streaks ONLY on Success (or on Team/Holiday match)
      const isOngoingTeamMatch = (gameModeRef.current === 'teams' && !teamWinner) || gameModeRef.current === 'holiday';

      // Award +1 Team MVP to the highest-scoring player on each team.
      // Only players with >0 points qualify; empty teams receive no MVP.
      if (isTeamWin) {
        if (blueMvpUser) {
          const k = blueMvpUser.toLowerCase();
          const cur = next[k] || {
            displayName: blueMvpUser,
            points: 0,
            wins: 0,
            roundWins: 0,
            gameWins: 0,
            masterWordWins: 0,
            currentStreak: 0,
            maxStreak: 0,
            maxLevelReached: 0,
            totalShields: 0,
            teamMvp: 0,
            blueTeamMvp: 0,
            redTeamMvp: 0,
          };
          next[k] = {
            ...cur,
            displayName: cur.displayName || blueMvpUser,
            teamMvp: (cur.teamMvp || 0) + 1,
            blueTeamMvp: (cur.blueTeamMvp || 0) + 1,
          };
          addDebugLog("Awarded BLUE TEAM MVP (+1)", { user: blueMvpUser, totalMvp: next[k].teamMvp, blueMvp: next[k].blueTeamMvp });
        }

        if (redMvpUser) {
          const k = redMvpUser.toLowerCase();
          const cur = next[k] || {
            displayName: redMvpUser,
            points: 0,
            wins: 0,
            roundWins: 0,
            gameWins: 0,
            masterWordWins: 0,
            currentStreak: 0,
            maxStreak: 0,
            maxLevelReached: 0,
            totalShields: 0,
            teamMvp: 0,
            blueTeamMvp: 0,
            redTeamMvp: 0,
          };
          next[k] = {
            ...cur,
            displayName: cur.displayName || redMvpUser,
            teamMvp: (cur.teamMvp || 0) + 1,
            redTeamMvp: (cur.redTeamMvp || 0) + 1,
          };
          addDebugLog("Awarded RED TEAM MVP (+1)", { user: redMvpUser, totalMvp: next[k].teamMvp, redMvp: next[k].redTeamMvp });
        }
        
      }

      if (isSuccess || isTeamWin || isOngoingTeamMatch) {
        roundPlayerSet.forEach(userKey => {
          if (next[userKey]) {
            next[userKey] = {
              ...next[userKey],
              wins: (next[userKey].wins || 0) + 1,
              currentStreak: (next[userKey].currentStreak || 0) + 1,
              maxStreak: Math.max(next[userKey].maxStreak || 0, (next[userKey].currentStreak || 0) + 1)
            };
          }
        });

        // Reset streak for non-contributors
        Object.keys(next).forEach(userKey => {
          if (!roundPlayerSet.has(userKey)) {
            next[userKey] = { ...next[userKey], currentStreak: 0 };
          }
        });
      } else {
        // 3. SESSION FAILURE (Game Over)
        // Award Game Win (Session Leader) once per physical session
        if (!sessionAwardedRef.current) {
          sessionAwardedRef.current = true;
          const sortedSession = (Object.entries(sessionScoresRef.current) as [string, number][]).sort((a, b) => b[1] - a[1]);
          if (sortedSession.length > 0) {
            const gameWinnerKey = sortedSession[0][0].toLowerCase();
            if (next[gameWinnerKey]) {
              next[gameWinnerKey] = {
                ...next[gameWinnerKey],
                gameWins: (next[gameWinnerKey].gameWins || 0) + 1
              };
              addDebugLog("Awarded SESSION Win", { user: gameWinnerKey });
            }
          }
        }

        // Reset streaks for everyone on failure
        Object.keys(next).forEach(u => {
          next[u] = { ...next[u], currentStreak: 0 };
        });
      }
      saveStats(next);
      return next;
    });

    setGameState('roundSummary');

    const isFull100Clear = possibleAnswersRef.current.length > 0 && foundWordsRef.current.length >= possibleAnswersRef.current.length;
    if (isHolidayActiveRef.current && isFull100Clear) {
      triggerSantaSleigh(7000);
    }

    if (isHolidayActiveRef.current && (isSuccess || gameModeRef.current === 'teams' || gameModeRef.current === 'holiday')) {
      setHolidayTreeStage(prev => Math.min(10, prev + 1));
    }
    
    // Play round end sound
    if (gameModeRef.current === 'teams') {
      const winner = teamMatchWinnerRef.current;
      if (winner === 'blue' || winner === 'red') {
        playSound(AUDIO_PATHS.ROUND_SUCCESS, 1);
      } else {
        playSound(AUDIO_PATHS.ROUND_SUCCESS, 0.7);
      }
    } else if (gameModeRef.current === 'holiday') {
      playSound(AUDIO_PATHS.ROUND_SUCCESS, holidayWinnerRef.current ? 1 : 0.7);
    } else {
      playSound(isSuccess ? AUDIO_PATHS.ROUND_SUCCESS : AUDIO_PATHS.ROUND_FAILURE, 1);
    }
  }, [levelIndex, addDebugLog, playSound, triggerSantaSleigh]);

  // Holiday Mode 10s Exclusivity Ticker & Unlock Announcement
  useEffect(() => {
    if (gameState !== 'playing' || gameMode !== 'holiday') return;

    const tick = setInterval(() => {
      const now = Date.now();
      setHolidayNow(now);

      const current = activeHolidayPresentsRef.current;
      let changed = false;
      const unlockedWords: string[] = [];

      const updated = current.map(p => {
        if (!p.unlockedAnnounced && now >= p.exclusiveUntil) {
          changed = true;
          unlockedWords.push(p.word);
          return { ...p, unlockedAnnounced: true };
        }
        return p;
      });

      if (changed) {
        activeHolidayPresentsRef.current = updated;
        setActiveHolidayPresents(updated);
        if (unlockedWords.length > 0) {
          showFeedback(`⏰ CZAS MINĄŁ! PREZENT "${unlockedWords[0]}" JEST OTWARTY DLA OBU DRUŻYN! 🎁`, "freeze");
        }
      }
    }, 500);

    return () => clearInterval(tick);
  }, [gameState, gameMode, showFeedback]);

  // Spawn any queued Holiday Presents from the previous round AND 1 Coal (Węgiel) word per round
  useEffect(() => {
    if (gameState !== 'playing' || gameMode !== 'holiday') return;

    if (holidayWinnerRef.current !== null || matchEndingRef.current) {
      pendingHolidayPresentsRef.current = [];
      setPendingHolidayPresents([]);
      return;
    }

    if (pendingHolidayPresentsRef.current.length > 0) {
      const queue = [...pendingHolidayPresentsRef.current];
      const existingPresentWords = new Set(activeHolidayPresentsRef.current.map(p => p.word));
      const freePool = possibleAnswersRef.current
        .filter(
          w =>
            !processedWordsInRoundRef.current.has(w) &&
            !existingPresentWords.has(w) &&
            w !== holidayCoalWordRef.current &&
            !holidaySnowFrozenWordsRef.current.includes(w)
        )
        .sort(() => Math.random() - 0.5);

      const now = Date.now();
      const newlySpawned: ActiveHolidayPresent[] = [];
      const remainingQueue: Array<'children' | 'grinch'> = [];

      for (const teamOwner of queue) {
        const targetWord = freePool.pop();
        if (targetWord) {
          newlySpawned.push({
            word: targetWord,
            ownerTeam: teamOwner,
            spawnedAt: now,
            exclusiveUntil: now + HOLIDAY_EXCLUSIVE_MS,
            unlockedAnnounced: false
          });
        } else {
          remainingQueue.push(teamOwner);
        }
      }

      if (newlySpawned.length > 0) {
        const updatedPresents = [...activeHolidayPresentsRef.current, ...newlySpawned];
        activeHolidayPresentsRef.current = updatedPresents;
        setActiveHolidayPresents(updatedPresents);
        setHolidayNow(now);

        setHints(prev => {
          const next = { ...prev };
          for (const spawned of newlySpawned) {
            const targetWord = spawned.word;
            const existing = next[targetWord] || [];
            const desiredCount = Math.min(targetWord.length - 1, Math.ceil(targetWord.length * 0.5));
            const nextRevealed = [...existing];
            const remainingIndices = Array.from({ length: targetWord.length }, (_, i) => i)
              .filter(i => !nextRevealed.includes(i))
              .sort(() => Math.random() - 0.5);
            while (nextRevealed.length < desiredCount && remainingIndices.length > 0) {
              const idxToReveal = remainingIndices.pop();
              if (idxToReveal !== undefined) nextRevealed.push(idxToReveal);
            }
            next[targetWord] = nextRevealed.sort((a, b) => a - b);
          }
          return next;
        });

        const summaryLabels = newlySpawned
          .map(p => `${p.ownerTeam === 'children' ? 'DZIECI' : 'GRINCH'} ("${p.word}")`)
          .join(' • ');
        showFeedback(`🎁 ZALEGŁY PREZENT Z POPRZEDNIEJ RUNDY! ${summaryLabels} (50% LITER, 10s)!`, "success");
      }

      pendingHolidayPresentsRef.current = remainingQueue;
      setPendingHolidayPresents(remainingQueue);
    }

    // Spawn 1 Coal (Węgiel) word per round on an unguessed non-present word
    if (holidayCoalRoundRef.current !== teamRound) {
      holidayCoalRoundRef.current = teamRound;
      const presentWords = new Set(activeHolidayPresentsRef.current.map(p => p.word));
      const coalPool = possibleAnswersRef.current.filter(
        w => !processedWordsInRoundRef.current.has(w) && !presentWords.has(w) && !holidaySnowFrozenWordsRef.current.includes(w)
      );
      const nonMasterCoalPool = coalPool.filter(w => w !== currentLevelRef.current.masterWord);
      const finalCoalPool = nonMasterCoalPool.length > 0 ? nonMasterCoalPool : coalPool;
      if (finalCoalPool.length > 0) {
        const pickedCoal = finalCoalPool[Math.floor(Math.random() * finalCoalPool.length)];
        holidayCoalWordRef.current = pickedCoal;
        setHolidayCoalWord(pickedCoal);
      } else {
        holidayCoalWordRef.current = null;
        setHolidayCoalWord(null);
      }
    }
  }, [gameState, gameMode, possibleAnswers, teamRound, showFeedback]);

  // Snowflake Falling & Melting Simulation in Holiday Mode (1 normally, occasionally 2, random spawn & melt time)
  useEffect(() => {
    if (gameState !== 'playing' || gameMode !== 'holiday') return;

    if (activeSnowflakesRef.current.length === 0 && nextSnowflakeSpawnAtRef.current === 0) {
      nextSnowflakeSpawnAtRef.current = Date.now() + 2000 + Math.random() * 5000;
    }

    const simInterval = setInterval(() => {
      if (holidayWinnerRef.current !== null || matchEndingRef.current) return;
      const now = Date.now();

      // Clear expired special notice above chat
      if (holidaySnowNoticeRef.current && now >= holidaySnowNoticeRef.current.expiresAt) {
        holidaySnowNoticeRef.current = null;
        setHolidaySnowNotice(null);
      }

      const current = activeSnowflakesRef.current;
      const filtered = current.filter(
        sf =>
          now < sf.expiresAt &&
          !processedWordsInRoundRef.current.has(sf.word) &&
          !holidaySnowFrozenWordsRef.current.includes(sf.word)
      );

      if (filtered.length !== current.length) {
        activeSnowflakesRef.current = filtered;
        setActiveSnowflakes(filtered);
        if (filtered.length === 0) {
          nextSnowflakeSpawnAtRef.current = now + 2200 + Math.random() * 5800;
        }
      }

      if (filtered.length === 0) {
        if (nextSnowflakeSpawnAtRef.current === 0) {
          nextSnowflakeSpawnAtRef.current = now + 2200 + Math.random() * 5800;
        } else if (now >= nextSnowflakeSpawnAtRef.current) {
          const eligiblePool = possibleAnswersRef.current.filter(
            w =>
              !processedWordsInRoundRef.current.has(w) &&
              !holidaySnowFrozenWordsRef.current.includes(w)
          );
          if (eligiblePool.length > 0) {
            const shuffled = [...eligiblePool].sort(() => Math.random() - 0.5);
            const firstWord = shuffled[0];
            const makeLifetime = () =>
              Math.random() < 0.5
                ? 6000 + Math.random() * 6500 // shorter duration (6s - 12.5s)
                : 12500 + Math.random() * 11500; // longer duration (12.5s - 24s)

            const spawned: ActiveHolidaySnowflake[] = [
              { word: firstWord, spawnedAt: now, expiresAt: now + makeLifetime() }
            ];

            // Occasionally 2 snowflakes appear simultaneously on distinct unguessed tiles
            if (shuffled.length > 1 && Math.random() < 0.28) {
              spawned.push({
                word: shuffled[1],
                spawnedAt: now,
                expiresAt: now + makeLifetime()
              });
            }

            activeSnowflakesRef.current = spawned;
            setActiveSnowflakes(spawned);
            nextSnowflakeSpawnAtRef.current = 0;
          } else {
            nextSnowflakeSpawnAtRef.current = now + 3000;
          }
        }
      }
    }, 400);

    return () => clearInterval(simInterval);
  }, [gameState, gameMode, possibleAnswers]);

  // Timer logic
  useEffect(() => {
    if (gameState !== 'playing' || isTimeFrozen) return;
    
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          // If time is up, evaluate if the group reached the 70% letter threshold
          const rate = totalLettersRef.current === 0 ? 0 : (foundLettersRef.current / totalLettersRef.current) * 100;
          const isRoundSuccess = rate >= 70;
          processRoundResults(isRoundSuccess);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    
    return () => clearInterval(timer);
  }, [gameState, isTimeFrozen, processRoundResults]);

  // Countdown logic
  useEffect(() => {
    if (gameState !== 'countdown') return;
    
    // Play sound for countdown ticks (5, 4, 3, 2, 1)
    if (countdownValue > 0) {
      playSound(AUDIO_PATHS.COUNTDOWN_TICK, 1);
    } else {
      // Start game sound
      playSound(AUDIO_PATHS.GAME_START, 0.8);
    }

    const timer = setTimeout(() => {
      if (countdownValue <= 0) {
        setGameState('playing');
        setLastActionTime(Date.now());
        triggerSnowGust(3200);
      } else {
        setCountdownValue(prev => prev - 1);
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [gameState, countdownValue, triggerSnowGust]);

  const shuffleLetters = useCallback((forceRerollSpecial: boolean = false) => {
    // If pool is empty or level changed or forced, initialize it
    // Check if we need to regenerate the pool
    const currentPool = lettersPoolRef.current;
    const isNewLevel = currentPool.length === 0 || 
                       currentPool.filter(l => !l.isDecoy).map(l => l.char).join('') !== currentLevel.masterWord;

    if (isNewLevel || forceRerollSpecial) {
      const letters: Letter[] = currentLevel.masterWord.split('').map((char) => ({ 
        id: Math.random(), 
        char, 
        isDecoy: false,
        isHidden: false
      }));
      
      // Add hidden letter logic (disabled in Holiday mode)
      if (gameModeRef.current !== 'holiday' && levelIndex + 1 >= 16) {
        const hiddenCount = levelIndex + 1 >= 30 ? 2 : 1;
        const availableIndices = Array.from({ length: letters.length }, (_, i) => i);
        
        for (let i = 0; i < hiddenCount; i++) {
          if (availableIndices.length === 0) break;
          const randomIndexIdx = Math.floor(Math.random() * availableIndices.length);
          const lettersIdx = availableIndices.splice(randomIndexIdx, 1)[0];
          letters[lettersIdx].isHidden = true;
        }
      }
      
      // Add decoy letter from level 10 onwards (disabled in Holiday mode)
      if (gameModeRef.current !== 'holiday' && levelIndex + 1 >= 10) {
        const decoyCount = levelIndex + 1 >= 45 ? 2 : 1;
        const alphabet = "AĄBCĆDEĘFGHIJKLŁMNŃOÓPRSŚTUWYZŹŻ";
        for (let i = 0; i < decoyCount; i++) {
          const randomChar = alphabet[Math.floor(Math.random() * alphabet.length)];
          const decoy: Letter = { id: Math.random(), char: randomChar, isDecoy: true, isHidden: false };
          letters.push(decoy);
        }
      }
      lettersPoolRef.current = letters;

      // Assign Special Words (NO classic/team bonuses or penalties in Holiday mode)
      const newSpecialWords: Record<string, SpecialWordType> = {};
      if (gameModeRef.current === 'holiday') {
        setSpecialWords({});
        specialWordsRef.current = {};
        setIsTimeFrozen(false);
        setIsDarknessActive(false);
        setShuffledLetters([...lettersPoolRef.current].sort(() => Math.random() - 0.5));
        return;
      }
      
      // Level 1-3: 2 positive special words
      // Level 4-14: 2 positive
      // Level 15+: 2 positive, 1 hazard, 1 mystery
      const positiveTypes: SpecialWordType[] = ['FREEZE', 'TIME', 'SCANNER', 'GOLD', 'FREEZE', 'TIME', 'SCANNER', 'GOLD', 'FREEZE', 'TIME', 'SCANNER', 'GOLD'];
      if (levelIndex + 1 >= 1) positiveTypes.push('SHIELD');
      
      const hazardTypes: SpecialWordType[] = ['DARKNESS', 'TRAP', 'DARKNESS', 'TRAP'];
      if (levelIndex + 1 >= 25) {
        hazardTypes.push('SELF_STUN');
        hazardTypes.push('SELF_STUN');
        hazardTypes.push('LEADER_BLOCK');
      }
      if (levelIndex + 1 >= 30) {
        hazardTypes.push('STORM');
        hazardTypes.push('STORM');
      }
      if (levelIndex + 1 >= 35) {
        hazardTypes.push('FROST_BITE');
      }
      if (levelIndex + 1 >= 30) {
        positiveTypes.push('PARASITE');
      }
      
      const posCount = levelIndex + 1 >= 11 ? 3 : 2;
      const hazCount = levelIndex + 1 >= 15 ? 1 : 0;
      const mysteryCount = levelIndex + 1 >= 15 ? 1 : 0;
      const leaderBlockCount = 0;
      const shieldCount = 0;
      
      // Shuffle all but master word
      const shuffledAnswers = currentLevel.answers
        .filter(w => w.toUpperCase() !== currentLevel.masterWord.toUpperCase())
        .sort(() => Math.random() - 0.5);

      shuffledAnswers.slice(0, posCount).forEach((word) => {
        newSpecialWords[word.toUpperCase()] = positiveTypes[Math.floor(Math.random() * positiveTypes.length)];
      });
      
      shuffledAnswers.slice(posCount, posCount + hazCount).forEach((word) => {
        newSpecialWords[word.toUpperCase()] = hazardTypes[Math.floor(Math.random() * hazardTypes.length)];
      });

      shuffledAnswers.slice(posCount + hazCount, posCount + hazCount + mysteryCount).forEach((word) => {
        newSpecialWords[word.toUpperCase()] = 'MYSTERY';
      });

      shuffledAnswers.slice(posCount + hazCount + mysteryCount, posCount + hazCount + mysteryCount + leaderBlockCount).forEach((word) => {
        newSpecialWords[word.toUpperCase()] = 'LEADER_BLOCK';
      });

      shuffledAnswers.slice(posCount + hazCount + mysteryCount + leaderBlockCount, posCount + hazCount + mysteryCount + leaderBlockCount + shieldCount).forEach((word) => {
        newSpecialWords[word.toUpperCase()] = 'SHIELD';
      });

      setSpecialWords(newSpecialWords);
      specialWordsRef.current = newSpecialWords;
      setIsTimeFrozen(false);
      setIsDarknessActive(false);
    }

    setShuffledLetters([...lettersPoolRef.current].sort(() => Math.random() - 0.5));
  }, [currentLevel, levelIndex]);

  useEffect(() => {
    shuffleLetters();
    const interval = setInterval(shuffleLetters, 5000);
    return () => clearInterval(interval);
  }, [shuffleLetters]);

  // Round transition logic (100% completion — ignoring words frozen for the whole round in Holiday mode)
  useEffect(() => {
    const solvableTotal = gameMode === 'holiday'
      ? possibleAnswers.filter(w => !holidaySnowFrozenWords.includes(w) || foundWords.some(fw => fw.word === w)).length
      : possibleAnswers.length;
    if (foundWords.length >= solvableTotal && possibleAnswers.length > 0 && gameState === 'playing') {
      // Immediate guard check to prevent multiple timeouts being scheduled
      if (awardProcessedRef.current || matchEndingRef.current) return;
      
      triggerConfetti(true);
      showFeedback("POZIOM WYCZYSZCZONY!", "success");
      
      const timer = setTimeout(() => {
        processRoundResults(true);
      }, 2000);
      
      return () => clearTimeout(timer);
    }
  }, [foundWords, possibleAnswers, gameState, gameMode, holidaySnowFrozenWords, processRoundResults]);

  // Hint Logic: Reveal a letter if no correct guess for 30 seconds
  useEffect(() => {
    if (gameState !== 'playing') return;
    
    const hintInterval = setInterval(() => {
      const timeSinceLastAction = (Date.now() - lastActionTime) / 1000;
      if (timeSinceLastAction >= 30) {
        revealRandomHint();
        setLastActionTime(Date.now());
      }
    }, 5000);
    return () => clearInterval(hintInterval);
  }, [lastActionTime, foundWords, hints, gameState]);

  const revealRandomHint = () => {
    const hiddenWords = possibleAnswers.filter(
      word => !foundWords.find(fw => fw.word === word) && !(gameMode === 'holiday' && holidaySnowFrozenWords.includes(word))
    );
    if (hiddenWords.length === 0) return;
    
    const randomWord = hiddenWords[Math.floor(Math.random() * hiddenWords.length)];
    const revealedIndices = hints[randomWord] || [];
    
    if (revealedIndices.length >= randomWord.length - 1) return;

    const availableIndices = Array.from({ length: randomWord.length }, (_, i) => i)
      .filter(i => !revealedIndices.includes(i));
    
    if (availableIndices.length === 0) return;
    
    const nextIndex = availableIndices[Math.floor(Math.random() * availableIndices.length)];
    
    setHints(prev => ({
      ...prev,
      [randomWord]: [...(prev[randomWord] || []), nextIndex]
    }));
    showFeedback("PODPOWIEDŹ!", "success", 'HINT_REVEALED');
  };

  const nextLevel = () => {
    // Track played master word
    const lastWord = currentLevel.masterWord;
    setPlayedMasterWords(prev => [...prev, lastWord]);

    // Determine the jump based on completion rate of the level we just finished
    const roundTotalLetters = possibleAnswers.reduce((acc, word) => acc + word.length, 0);
    const roundFoundLetters = foundWords.reduce((acc, fw) => acc + fw.word.length, 0);
    const rate = roundTotalLetters === 0 ? 0 : (roundFoundLetters / roundTotalLetters) * 100;
    
    let jump = 1;
    if (rate >= 100) jump = 3;
    else if (rate >= 85) jump = 2;

    addDebugLog("Transitioning to Next Level", { index: levelIndex, jump, rate });
    const nextIdx = levelIndex + jump;
    
    // RESET ATOMIC GUARDS
    processedWordsInRoundRef.current.clear();
    awardProcessedRef.current = false; // RELEASE LOCK
    setShowRoundWords(false);
    
    if (nextIdx >= levelSequence.length) {
      setLevelSequence(generateLevelSequence());
      setLevelIndex(0);
    } else {
      setLevelIndex(nextIdx);
    }
    setFoundWords([]);
    lettersPoolRef.current = [];
    setHints({});
    setFrozenWords({});
    setActiveParasites({});
    setBlockedPlayer(null);
    setLastActionTime(Date.now());
    setTimeLeft(INITIAL_TIME);
    randomizeHolidayAvatars();
    setCountdownValue(5);
    setGameState('countdown');
  };

  const nextTeamRound = useCallback(() => {
    // Track played master word
    const lastWord = currentLevel.masterWord;
    setPlayedMasterWords(prev => [...prev, lastWord]);

    // Team mode always advances exactly one word/round. The completion-rate
    // level-jump bonus is reserved for classic mode only.
    const nextIdx = levelIndex + 1 >= levelSequence.length ? 0 : levelIndex + 1;

    addDebugLog("Transitioning to Next Team Round", {
      currentRound: teamRoundRef.current,
      nextRound: teamRoundRef.current + 1,
      currentLevelIndex: levelIndex,
      nextLevelIndex: nextIdx,
      preservedRope: ropePositionRef.current
    });

    if (nextIdx === 0) {
      setLevelSequence(generateLevelSequence());
    }
    setLevelIndex(nextIdx);
    setTeamRound(prev => prev + 1);

    // RESET ATOMIC GUARDS & ROUND-SPECIFIC STATE
    processedWordsInRoundRef.current.clear();
    awardProcessedRef.current = false; // RELEASE LOCK
    setShowRoundWords(false);
    setFoundWords([]);
    lettersPoolRef.current = [];
    setHints({});
    setFrozenWords({});
    setActiveParasites({});
    setActiveAdrenaline(null);
    matchEndingRef.current = false;
    teamMatchWinnerRef.current = null;
    teamWinReasonRef.current = null;
    setBlockedPlayer(null);
    setLastActionTime(Date.now());
    setTimeLeft(INITIAL_TIME);

    // Reset current round streak combo, but keep maxTeamStreak and scores intact
    setCurrentTeamStreak({ team: null, count: 0 });
    setLastPullDelta(null);

    // CRITICAL: ropePosition remains untouched! The rope gauge stays exactly where it was!
    randomizeHolidayAvatars();
    setCountdownValue(5);
    setGameState('countdown');
  }, [currentLevel.masterWord, levelIndex, levelSequence.length, generateLevelSequence, addDebugLog, randomizeHolidayAvatars]);

  const nextHolidayRound = useCallback(() => {
    const lastWord = currentLevel.masterWord;
    setPlayedMasterWords(prev => [...prev, lastWord]);

    // Capture each team's MVP from the finished round so they become active (and can use !snow) from round 2+
    const allMemberStats = Object.values(teamPlayerStatsRef.current || {}) as TeamMemberStat[];
    const sortedCh = allMemberStats
      .filter(p => p.team === 'blue' && p.points > 0)
      .sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);
    const sortedGr = allMemberStats
      .filter(p => p.team === 'red' && p.points > 0)
      .sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);
    const nextMvps = {
      children: sortedCh[0]?.username || null,
      grinch: sortedGr[0]?.username || null
    };
    holidayRoundMvpsRef.current = nextMvps;
    setHolidayRoundMvps(nextMvps);

    const nextIdx = levelIndex + 1 >= levelSequence.length ? 0 : levelIndex + 1;
    if (nextIdx === 0) {
      setLevelSequence(generateLevelSequence());
    }
    setLevelIndex(nextIdx);
    setTeamRound(prev => prev + 1);

    processedWordsInRoundRef.current.clear();
    awardProcessedRef.current = false;
    setShowRoundWords(false);
    setFoundWords([]);
    lettersPoolRef.current = [];
    setHints({});
    setFrozenWords({});
    setActiveParasites({});
    setActiveAdrenaline(null);
    setActiveHolidayPresents([]);
    activeHolidayPresentsRef.current = [];
    setHolidayCoalWord(null);
    holidayCoalWordRef.current = null;
    holidayCoalRoundRef.current = -1;
    setActiveSnowflakes([]);
    activeSnowflakesRef.current = [];
    nextSnowflakeSpawnAtRef.current = 0;
    setHolidaySnowFrozenWords([]);
    holidaySnowFrozenWordsRef.current = [];
    setHolidaySnowNotice(null);
    holidaySnowNoticeRef.current = null;
    matchEndingRef.current = false;
    holidayWinnerRef.current = null;
    setHolidayWinner(null);
    setHolidayLastEvent(null);
    setBlockedPlayer(null);
    setLastActionTime(Date.now());
    setTimeLeft(INITIAL_TIME);

    // Keep holidayPresents, holidayTracks, pendingHolidayPresents, holidaySnowflakes, and holidaySnowballs intact across rounds!
    randomizeHolidayAvatars();
    setCountdownValue(5);
    setGameState('countdown');
  }, [currentLevel.masterWord, levelIndex, levelSequence.length, generateLevelSequence, randomizeHolidayAvatars]);

  const triggerConfetti = (isLevelFinish = false) => {
    const holidayColors = ['#DC2626', '#16A34A', '#FFFFFF', '#FACC15'];
    if (isLevelFinish) {
      const end = Date.now() + 3000;
      const colors = isHolidayActiveRef.current ? holidayColors : ['#E63946', '#ffffff', '#1A1A1F'];

      (function frame() {
        confetti({
          particleCount: 3,
          angle: 60,
          spread: 55,
          origin: { x: 0 },
          colors: colors
        });
        confetti({
          particleCount: 3,
          angle: 120,
          spread: 55,
          origin: { x: 1 },
          colors: colors
        });

        if (Date.now() < end) {
          requestAnimationFrame(frame);
        }
      }());
    } else {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 },
        colors: isHolidayActiveRef.current ? holidayColors : ['#E63946', '#ffffff']
      });
    }
  };

  // Unified chat message and guess processing (used by Twitch IRC and Developer Simulation)
  const processIncomingChatMessage = useCallback((rawUser: string, message: string, customTags: any = {}) => {
    const userKey = rawUser.toLowerCase();
    const rawTrimmed = message.trim();
    const lowerCmd = rawTrimmed.toLowerCase();

    // Team & Holiday Lobby Commands (!join / !dolacz / !leave)
    if (lowerCmd === '!join' || lowerCmd === '!dolacz' || lowerCmd === '!dołącz') {
      if (gameStateRef.current === 'lobby' && (gameModeRef.current === 'teams' || gameModeRef.current === 'holiday')) {
        setTeamLobbyPlayers(prev => {
          if (prev.some(p => p.toLowerCase() === userKey)) return prev;
          return [...prev, rawUser];
        });
        showFeedback(`${rawUser} DOŁĄCZYŁ DO POCZEKALNI! ⚔️`, "success");
        return;
      }
    }

    if (lowerCmd === '!leave' || lowerCmd === '!opusc' || lowerCmd === '!opuść') {
      if (gameStateRef.current === 'lobby' && (gameModeRef.current === 'teams' || gameModeRef.current === 'holiday')) {
        setTeamLobbyPlayers(prev => prev.filter(p => p.toLowerCase() !== userKey));
        setBlueTeam(prev => prev.filter(p => p.toLowerCase() !== userKey));
        setRedTeam(prev => prev.filter(p => p.toLowerCase() !== userKey));
        showFeedback(`${rawUser} opuścił poczekalnię`, "hazard");
        return;
      }
    }

    // Clean up message: remove leading ! or / and trim for guessing
    let cleanMessage = message.trim();
    if (cleanMessage.startsWith('!') || cleanMessage.startsWith('/')) {
      cleanMessage = cleanMessage.substring(1).trim();
    }
    
    const guess = cleanMessage.toUpperCase();

    // Determine team affiliation
    let userTeam: 'blue' | 'red' | 'spectator' = 'spectator';
    const isTeamBasedMode = gameModeRef.current === 'teams' || gameModeRef.current === 'holiday';
    if (isTeamBasedMode) {
      if (blueTeamRef.current.some(p => p.toLowerCase() === userKey)) {
        userTeam = 'blue';
      } else if (redTeamRef.current.some(p => p.toLowerCase() === userKey)) {
        userTeam = 'red';
      }
    }

    // Check if player is blocked
    if (blockedPlayerRef.current && blockedPlayerRef.current.username.toLowerCase() === userKey && Date.now() < blockedPlayerRef.current.expiresAt) {
      return;
    }

    const color = customTags.color || (
      gameModeRef.current === 'holiday'
        ? (userTeam === 'blue' ? "#f87171" : userTeam === 'red' ? "#4ade80" : "#9146FF")
        : (userTeam === 'blue' ? "#3b82f6" : userTeam === 'red' ? "#ef4444" : "#9146FF")
    );

    // In Team & Holiday Mode, spectators can chat but cannot score/solve words
    if (isTeamBasedMode && gameStateRef.current === 'playing' && userTeam === 'spectator') {
      const newMessage: ChatLog = {
        id: customTags.id || Math.random().toString(),
        username: rawUser,
        message: message,
        color: color,
        isCorrect: false,
        team: 'spectator',
      };
      setMessages((prev) => [...prev, newMessage].slice(-50));
      return;
    }

    // Check if game or round is already locked / match won
    const isGameplayLocked = awardProcessedRef.current || matchEndingRef.current ||
      (gameModeRef.current === 'teams' && teamMatchWinnerRef.current !== null) ||
      (gameModeRef.current === 'holiday' && holidayWinnerRef.current !== null);

    // Holiday 10-second Present Exclusivity & Whole-Round Snowball Freeze BEFORE marking message as correct
    const userHolidayTeam: 'children' | 'grinch' | null = gameModeRef.current === 'holiday'
      ? (userTeam === 'blue' ? 'children' : userTeam === 'red' ? 'grinch' : null)
      : null;

    // Handle !snow Command in Holiday Mode (previous round's MVP freezes the longest word for the whole round)
    if (lowerCmd === '!snow' && gameModeRef.current === 'holiday' && gameStateRef.current === 'playing') {
      const chatTeamCmd: ChatLog['team'] = userTeam === 'blue' ? 'children' : userTeam === 'red' ? 'grinch' : 'spectator';
      setMessages((prev) => [...prev, {
        id: customTags.id || Math.random().toString(),
        username: rawUser,
        message: message,
        color: color,
        isCorrect: false,
        team: chatTeamCmd,
      }].slice(-50));

      if (isGameplayLocked || !userHolidayTeam) return;

      const teamLabel = userHolidayTeam === 'children' ? 'DZIECI' : 'GRINCH';
      const teamMvp = holidayRoundMvpsRef.current[userHolidayTeam];

      if (!teamMvp) {
        showHolidaySnowNotice(
          teamRoundRef.current <= 1
            ? '❄️ KOMENDA !snow DOSTĘPNA DOPIERO OD 2. RUNDY (BRAK MVP Z POPRZEDNIEJ RUNDY)!'
            : `❄️ DRUŻYNA ${teamLabel} NIE MA MVP Z POPRZEDNIEJ RUNDY!`,
          'warning',
          5000
        );
        return;
      }

      if (teamMvp.toLowerCase() !== userKey) {
        showHolidaySnowNotice(
          `❄️ TYLKO MVP DRUŻYNY (${teamMvp}) MOŻE UŻYĆ !snow!`,
          'warning',
          4500
        );
        return;
      }

      if (holidaySnowballsRef.current[userHolidayTeam] < 1) {
        showHolidaySnowNotice(
          `❄️ [${teamLabel}] BRAK ŚNIEŻKI! ZEBRANO ${holidaySnowflakesRef.current[userHolidayTeam]}/${SNOWFLAKES_PER_SNOWBALL} PŁATKÓW ŚNIEGU.`,
          'warning',
          5000
        );
        return;
      }

      const longestWord = possibleAnswersRef.current.includes(currentLevelRef.current.masterWord)
        ? currentLevelRef.current.masterWord
        : possibleAnswersRef.current[0];

      if (!longestWord) return;

      if (processedWordsInRoundRef.current.has(longestWord)) {
        showHolidaySnowNotice(
          `⚠️ NIE MOŻNA ZAMROZIĆ — NAJDŁUŻSZE SŁOWO ("${longestWord}") ZOSTAŁO JUŻ ODGADNIĘTE!`,
          'warning',
          6000
        );
        showFeedback(`⚠️ SŁOWO "${longestWord}" JUŻ ODGADNIĘTE — ŚNIEŻKA ZOSTAJE!`, "hazard");
        return;
      }

      if (holidaySnowFrozenWordsRef.current.includes(longestWord)) {
        showHolidaySnowNotice(
          `❄️ NAJDŁUŻSZE SŁOWO JEST JUŻ ZAMROŻONE NA CAŁĄ RUNDĘ!`,
          'freeze',
          4500
        );
        return;
      }

      // Consume 1 snowball and freeze the longest word for both teams for the entire round
      const nextSnowballs = {
        ...holidaySnowballsRef.current,
        [userHolidayTeam]: holidaySnowballsRef.current[userHolidayTeam] - 1
      };
      holidaySnowballsRef.current = nextSnowballs;
      setHolidaySnowballs(nextSnowballs);

      const nextFrozen = [...holidaySnowFrozenWordsRef.current, longestWord];
      holidaySnowFrozenWordsRef.current = nextFrozen;
      setHolidaySnowFrozenWords(nextFrozen);

      // Remove any active snowflake on the frozen word
      if (activeSnowflakesRef.current.some(sf => sf.word === longestWord)) {
        const remainingSf = activeSnowflakesRef.current.filter(sf => sf.word !== longestWord);
        activeSnowflakesRef.current = remainingSf;
        setActiveSnowflakes(remainingSf);
        if (remainingSf.length === 0) {
          nextSnowflakeSpawnAtRef.current = Date.now() + 2500 + Math.random() * 5000;
        }
      }

      triggerSnowGust(3500);
      showHolidaySnowNotice(
        `❄️ [${teamLabel}] MVP ${rawUser} RZUCIŁ ŚNIEŻKĄ! NAJDŁUŻSZE SŁOWO (${longestWord.length} LIT.) ZAMROŻONE NA CAŁĄ RUNDĘ!`,
        'freeze',
        6000
      );
      showFeedback(`❄️ ${rawUser} ZAMROZIŁ NAJDŁUŻSZE SŁOWO NA CAŁĄ RUNDĘ!`, "freeze", 'BONUS_FREEZE');
      return;
    }

    let blockedByPresentOwner: { ownerTeam: 'children' | 'grinch'; secondsLeft: number } | null = null;
    if (gameModeRef.current === 'holiday' && gameStateRef.current === 'playing' && !isGameplayLocked && guess.length >= 3) {
      const matchingPresent = activeHolidayPresentsRef.current.find(p => p.word === guess);
      if (matchingPresent && Date.now() < matchingPresent.exclusiveUntil && matchingPresent.ownerTeam !== userHolidayTeam) {
        blockedByPresentOwner = {
          ownerTeam: matchingPresent.ownerTeam,
          secondsLeft: Math.max(1, Math.ceil((matchingPresent.exclusiveUntil - Date.now()) / 1000))
        };
      }
    }

    const blockedByHolidaySnow =
      gameModeRef.current === 'holiday' &&
      gameStateRef.current === 'playing' &&
      !isGameplayLocked &&
      guess.length >= 3 &&
      holidaySnowFrozenWordsRef.current.includes(guess);

    // Check if correct before adding to log
    let isCorrectMessage = false;
    if (gameStateRef.current === 'playing' && !isGameplayLocked && !blockedByPresentOwner && !blockedByHolidaySnow && guess.length >= 3) {
      if (!processedWordsInRoundRef.current.has(guess) && possibleAnswersRef.current.includes(guess)) {
        isCorrectMessage = true;
      }
    }

    const chatTeam: ChatLog['team'] = gameModeRef.current === 'holiday'
      ? (userTeam === 'blue' ? 'children' : userTeam === 'red' ? 'grinch' : 'spectator')
      : gameModeRef.current === 'teams'
        ? userTeam
        : undefined;

    // Add to chat log
    const newMessage: ChatLog = {
      id: customTags.id || Math.random().toString(),
      username: rawUser,
      message: message,
      color: color,
      isCorrect: isCorrectMessage,
      team: chatTeam,
    };
    setMessages((prev) => [...prev, newMessage].slice(-50));
    
    if (gameStateRef.current === 'playing') {
      if (isGameplayLocked) return;
      if (guess.length < 3) return;

      if (blockedByHolidaySnow) {
        showHolidaySnowNotice(`❄️ ${rawUser}: TO SŁOWO JEST ZAMROŻONE ŚNIEŻKĄ NA CAŁĄ RUNDĘ!`, 'freeze', 3500);
        showFeedback(`❄️ SŁOWO ZAMROŻONE NA CAŁĄ RUNDĘ!`, "freeze", 'HAZARD_STUN');
        return;
      }

      if (blockedByPresentOwner) {
        const ownerName = blockedByPresentOwner.ownerTeam === 'children' ? 'DZIECI' : 'GRINCHA';
        showFeedback(`🎁 ${rawUser}: PREZENT "${guess}" CHRONIONY! TYLKO ${ownerName} (${blockedByPresentOwner.secondsLeft}s)!`, "hazard");
        return;
      }

      // Check if word is frozen (classic/team only)
      const frostExpiry = frozenWordsRef.current[guess];
      if (gameModeRef.current !== 'holiday' && frostExpiry && Date.now() < frostExpiry) {
        showFeedback(`${rawUser}: SŁOWO "${guess}" JEST ZAMROŻONE! ❄️`, "hazard", 'HAZARD_STUN');
        return;
      }

      // Synchronous check to prevent double-processing of the same word in the same round
      if (processedWordsInRoundRef.current.has(guess)) {
        addDebugLog("Duplicate word blocked", { guess, user: rawUser });
        return;
      }
      
      if (possibleAnswersRef.current.includes(guess)) {
        processedWordsInRoundRef.current.add(guess);
        addDebugLog("Match found", { guess, user: rawUser });
        setLastActionTime(Date.now());
        
        const isMaster = guess === currentLevelRef.current.masterWord;
        const isHolidayCoal = gameModeRef.current === 'holiday' && holidayCoalWordRef.current === guess;
        let specialType: SpecialWordType = gameModeRef.current === 'holiday' ? null : specialWordsRef.current[guess];
        
        // Mystery Resolution (disabled in Holiday mode)
        let mysteryResolvedType: SpecialWordType = null;
        if (gameModeRef.current !== 'holiday' && specialType === 'MYSTERY') {
          const allTypes: SpecialWordType[] = ['FREEZE', 'GOLD', 'TIME', 'SCANNER', 'STORM', 'DARKNESS', 'TRAP', 'LEADER_BLOCK', 'FROST_BITE', 'PARASITE'];
          mysteryResolvedType = allTypes[Math.floor(Math.random() * allTypes.length)];
          specialType = mysteryResolvedType;
          showFeedback(`${rawUser}: NIESPODZIANKA! 🎁`, "success", 'BONUS_MYSTERY');
        }

        let pointsToAdd = isHolidayCoal ? 0 : specialType === 'GOLD' ? guess.length + 10 : guess.length;
        
        // Helper to check and consume shield
        const hasShield = (user: string) => {
          if (gameModeRef.current === 'holiday') return false;
          const shields = sessionShieldsRef.current[user] || 0;
          if (shields > 0) {
            setSessionShields(prev => ({ ...prev, [user]: shields - 1 }));
            return true;
          }
          return false;
        };

        // Handle Special Effects
        if (specialType === 'SHIELD') {
          setSessionShields(prev => ({ 
            ...prev, 
            [rawUser]: Math.min((prev[rawUser] || 0) + 1, 3) 
          }));
          showFeedback(`${rawUser}: TARCZA ZDOBYTA! 🛡️`, "success", 'BONUS_SHIELD');
        } else if (specialType === 'FREEZE') {
          setIsTimeFrozen(true);
          showFeedback(`${rawUser}: CZAS ZAMROŻONY! (10s)`, "freeze", 'BONUS_FREEZE');
          setTimeout(() => setIsTimeFrozen(false), 10000);
        } else if (specialType === 'TIME') {
          setTimeLeft(prev => prev + 15);
          showFeedback(`${rawUser}: DODATKOWY CZAS! (+15s)`, "success", 'BONUS_TIME');
        } else if (specialType === 'SCANNER') {
          showFeedback(`${rawUser}: SKANER LITER!`, "success", 'BONUS_SCANNER');
          setHints(prev => {
            const next = { ...prev };
            const hiddenWords = possibleAnswersRef.current.filter(w => !foundWordsRef.current.find(fw => fw.word === w));
            const count = Math.ceil(hiddenWords.length / 2);
            const selected = hiddenWords.sort(() => Math.random() - 0.5).slice(0, count);
            
            selected.forEach(word => {
              if (!next[word]) next[word] = [];
              if (!next[word].includes(0)) {
                next[word] = [...next[word], 0].sort((a, b) => a - b);
              }
            });
            return next;
          });
        } else if (specialType === 'STORM') {
          if (hasShield(rawUser)) {
            showFeedback(`${rawUser}: TARCZA CHRONI PRZED SZTORMEM! 🛡️`, "success", 'BONUS_SHIELD');
          } else {
            shuffleLetters(true);
            showFeedback(`SZTORM! LITERKI ZOSTAŁY PRZETASOWANE! 🌪️`, "hazard", 'HAZARD_STORM');
          }
        } else if (specialType === 'DARKNESS') {
          if (hasShield(rawUser)) {
            showFeedback(`${rawUser}: TARCZA CHRONI PRZED MROKIEM! 🛡️`, "success", 'BONUS_SHIELD');
          } else {
            showFeedback(`${rawUser}: MROK! (Litery Ukryte)`, "hazard", 'HAZARD_DARKNESS');
            setIsDarknessActive(true);
            setTimeout(() => setIsDarknessActive(false), 7000);
          }
        } else if (specialType === 'TRAP') {
          if (hasShield(rawUser)) {
            showFeedback(`${rawUser}: TARCZA CHRONI PRZED PUŁAPKĄ! 🛡️`, "success", 'BONUS_SHIELD');
          } else {
            showFeedback(`${rawUser}: PUŁAPKA! (-10s)`, "hazard", 'HAZARD_TRAP');
            setTimeLeft(prev => Math.max(0, prev - 10));
          }
        } else if (specialType === 'LEADER_BLOCK') {
          const actualLeader = (Object.entries(sessionScoresRef.current) as [string, number][]).sort((a, b) => b[1] - a[1])[0]?.[0];
          
          if (actualLeader && rawUser !== actualLeader) {
            if (hasShield(actualLeader)) {
              showFeedback(`LIDER ${actualLeader} UŻYŁ TARCZY! 🛡️`, "success", 'BONUS_SHIELD');
            } else {
              setBlockedPlayer({ username: actualLeader, expiresAt: Date.now() + 15000 });
              showFeedback(`${rawUser} BLOKUJE LIDERA (${actualLeader})!`, "hazard", 'HAZARD_BLOCK');
            }
          } else if (actualLeader && rawUser === actualLeader) {
            pointsToAdd += 30;
            showFeedback(`LIDER ${rawUser} ZYSKUJE BONUS! (+30pkt)`, "success", 'BONUS_GOLD');
          } else {
            // No leader yet or solo play
            pointsToAdd += 20;
            showFeedback(`${rawUser}: BONUS SPECJALNY! (+20pkt)`, "success", 'BONUS_GOLD');
          }
        } else if (specialType === 'SELF_STUN') {
          if (hasShield(rawUser)) {
            showFeedback(`${rawUser}: TARCZA CHRONI PRZED PARALIŻEM! 🛡️`, "success", 'BONUS_SHIELD');
          } else {
            setBlockedPlayer({ username: rawUser, expiresAt: Date.now() + 15000 });
            showFeedback(`${rawUser}: PARALIŻ! Zablokowany na 15s 🚫`, "hazard", 'HAZARD_STUN');
          }
        } else if (specialType === 'FROST_BITE') {
          if (hasShield(rawUser)) {
            showFeedback(`${rawUser}: TARCZA CHRONI PRZED MROŹNYM POWIEWEM! 🛡️`, "success", 'BONUS_SHIELD');
          } else {
            const undiscovered = possibleAnswersRef.current.filter(w => 
              w !== currentLevelRef.current.masterWord && 
              !foundWordsRef.current.find(fw => fw.word === w) &&
              !(frozenWordsRef.current[w] && Date.now() < frozenWordsRef.current[w])
            );

            if (undiscovered.length > 0) {
              const targetWord = undiscovered[Math.floor(Math.random() * undiscovered.length)];
              setFrozenWords(prev => ({ ...prev, [targetWord]: Date.now() + 10000 }));
              showFeedback(`${rawUser} aktywował SZRON! Zamrożono: ${targetWord} ❄️`, "hazard", 'HAZARD_FROST_BITE');
            } else {
              showFeedback(`${rawUser}: SZRON! (Brak słów do zamrożenia)`, "hazard", 'HAZARD_FROST_BITE');
            }
          }
        } else if (specialType === 'PARASITE') {
          const otherPlayers = Object.keys(sessionScoresRef.current).filter(u => u.toLowerCase() !== rawUser.toLowerCase());
          if (otherPlayers.length > 0) {
            const victim = otherPlayers[Math.floor(Math.random() * otherPlayers.length)];
            setActiveParasites(prev => ({
              ...prev,
              [rawUser.toLowerCase()]: { victim, expiresAt: Date.now() + 10000 }
            }));
            showFeedback(`${rawUser}: PASOŻYT! Pasożytujesz na ${victim} przez 10s! 👾`, "success", 'BONUS_PARASITE');
          } else {
            showFeedback(`${rawUser}: PASOŻYT! (Brak przeciwników online)`, "success", 'BONUS_PARASITE');
          }
        }
        
        // 1. Update global stats (Atomic Functional Update)
        setGlobalStats(prev => {
          const seasonId = getHolidaySeasonId();
          const userData = prev[userKey] || { 
             displayName: rawUser, 
             points: 0, 
             wins: 0, 
             roundWins: 0, 
             gameWins: 0, 
             masterWordWins: 0, 
             currentStreak: 0, 
             maxStreak: 0,
             maxLevelReached: 0,
             totalShields: 0,
             teamMvp: 0,
             blueTeamMvp: 0,
             redTeamMvp: 0,
             holidayPoints: 0,
             holidaySeasonKey: seasonId
          };

          const existingHolidayPoints = userData.holidaySeasonKey === seasonId ? (userData.holidayPoints || 0) : 0;
          
          const next = {
            ...prev,
            [userKey]: {
              ...userData,
              displayName: rawUser,
              points: (userData.points || 0) + pointsToAdd,
              masterWordWins: isMaster ? (userData.masterWordWins || 0) + 1 : (userData.masterWordWins || 0),
              maxLevelReached: gameModeRef.current === 'solo'
                ? Math.max(userData.maxLevelReached || 0, levelIndexRef.current + 1)
                : (userData.maxLevelReached || 0),
              totalShields: specialType === 'SHIELD' ? (userData.totalShields || 0) + 1 : (userData.totalShields || 0),
              ...(isHolidayActiveRef.current && gameModeRef.current === 'holiday'
                ? {
                    holidayPoints: existingHolidayPoints + pointsToAdd,
                    holidaySeasonKey: seasonId
                  }
                : {})
            }
          };
          saveStats(next);
          return next;
        });

        // 2. UI Feedback
        if (isHolidayCoal) {
          // Handled inside Holiday Mode block with coal trap feedback & sound
        } else if (isMaster) {
          triggerConfetti();
          showFeedback(`${rawUser} ODKRYŁ HASŁO GŁÓWNE!`, "success", 'MASTER_WORD_CORRECT');
        } else if (specialType === 'FREEZE') {
          // Already handled above with specific 'freeze' type
        } else if (specialType === 'GOLD') {
          showFeedback(`${rawUser}: ZŁOTE SŁOWO! (+10pkt)`, "success", 'BONUS_GOLD');
        } else {
          showFeedback(`${rawUser} odgadł: ${guess}`, "success", 'WORD_CORRECT');
        }

        // 3. Update session scores
        setSessionScores(prev => {
          const next = { ...prev };
          next[rawUser] = (next[rawUser] || 0) + pointsToAdd;

          // PARASITE LOGIC: Check if anyone is parasite-linked to this user
          Object.entries(activeParasitesRef.current).forEach(([activator, data]) => {
            const pData = data as { victim: string; expiresAt: number };
            if (pData.victim.toLowerCase() === rawUser.toLowerCase() && Date.now() < pData.expiresAt) {
              const parasiticPoints = Math.floor(pointsToAdd * 0.5);
              if (parasiticPoints > 0) {
                 next[activator] = (next[activator] || 0) + parasiticPoints;
              }
            }
          });

          return next;
        });

        // 4. Update round words
        const wordTeam = (userTeam === 'blue' || userTeam === 'red') ? userTeam : undefined;
        setFoundWords(prev => [...prev, { word: guess, user: rawUser, points: pointsToAdd, team: wordTeam, isCoal: isHolidayCoal }]);

        // 5. Team Mode (Tug-of-War & Team Streaks)
        if (gameModeRef.current === 'teams') {
          const scoringTeam = userTeam as 'blue' | 'red';
          
          // Direct letter count scoring:
          // 3-letter word = 3 pts, 6-letter word = 6 pts, etc.
          // System premiowy (Bonuses):
          // Master word: length + 5 bonus pts
          // GOLD special word: length + 5 bonus pts
          let basePull = guess.length;
          let flatBonus = 0;
          if (isMaster) {
            flatBonus += 5;
          }
          if (specialType === 'GOLD') {
            flatBonus += 5;
          }

          let isAdrenalineHit = false;
          let adrenalineBonusAmount = 0;

          if (activeAdrenalineRef.current) {
            if (activeAdrenalineRef.current.word === guess) {
              if (activeAdrenalineRef.current.team === scoringTeam) {
                isAdrenalineHit = true;
                adrenalineBonusAmount = activeAdrenalineRef.current.bonusPull || 10;
                flatBonus += adrenalineBonusAmount;

                // Track successful Adrenaline rescue usage for this team
                setAdrenalineUsedCount(prev => ({
                  ...prev,
                  [scoringTeam]: prev[scoringTeam] + 1
                }));
                adrenalineUsedCountRef.current = {
                  ...adrenalineUsedCountRef.current,
                  [scoringTeam]: adrenalineUsedCountRef.current[scoringTeam] + 1
                };
              } else {
                showFeedback(`⚠️ ${rawUser} PRZECHWYCIŁ POLE ADRENALINY PRZECIWNIKÓW!`, "hazard");
              }
              setActiveAdrenaline(null);
            }
          }
          
          // Team Streak calculation (Combo Drużynowe)
          let newStreakCount = 1;
          if (currentTeamStreakRef.current.team === scoringTeam) {
            newStreakCount = currentTeamStreakRef.current.count + 1;
          }

          let multiplier = 1.0;
          let bonusPercent = 0;
          if (enableTeamStreakRef.current) {
            const mode = teamStreakModeRef.current;
            if (mode === 'balanced') {
              if (newStreakCount === 2) { multiplier = 1.15; bonusPercent = 15; }
              else if (newStreakCount === 3) { multiplier = 1.25; bonusPercent = 25; }
              else if (newStreakCount >= 4) { multiplier = 1.35; bonusPercent = 35; }
            } else if (mode === 'dynamic') {
              if (newStreakCount === 2) { multiplier = 1.20; bonusPercent = 20; }
              else if (newStreakCount === 3) { multiplier = 1.35; bonusPercent = 35; }
              else if (newStreakCount >= 4) { multiplier = 1.50; bonusPercent = 50; }
            } else if (mode === 'aggressive') {
              if (newStreakCount === 2) { multiplier = 1.25; bonusPercent = 25; }
              else if (newStreakCount === 3) { multiplier = 1.45; bonusPercent = 45; }
              else if (newStreakCount >= 4) { multiplier = 1.65; bonusPercent = 65; }
            }
          }

          // Letters are multiplied by streak, then flat bonuses (Master Word +5, Gold +5, Adrenaline +10) are added cleanly
          const actualPull = Number(((basePull * multiplier) + flatBonus).toFixed(1));

          setCurrentTeamStreak({ team: scoringTeam, count: newStreakCount });
          maxTeamStreakRef.current = {
            ...maxTeamStreakRef.current,
            [scoringTeam]: Math.max(maxTeamStreakRef.current[scoringTeam], newStreakCount)
          };

          setTeamPlayerStats(prev => {
            const cur = prev[userKey] || { username: rawUser, team: scoringTeam, points: 0, wordsFound: 0 };
            return {
              ...prev,
              [userKey]: {
                ...cur,
                points: cur.points + pointsToAdd,
                wordsFound: cur.wordsFound + 1
              }
            };
          });

          setTeamScores(prev => ({
            ...prev,
            [scoringTeam]: prev[scoringTeam] + pointsToAdd
          }));

          // Blue expands towards 100% (right), Red expands towards 0% (left)
          // 50 PKT each on start (scale 0-100 total)
          const curRope = ropePositionRef.current;
          let nextRope = scoringTeam === 'blue' 
            ? Math.min(100, curRope + actualPull) 
            : Math.max(0, curRope - actualPull);
          nextRope = Number(nextRope.toFixed(1));

          // Check KO Instant Win (100 PKT for Blue, 0 PKT for Red)
          if (nextRope >= 100) {
            nextRope = 100;
            ropePositionRef.current = 100;
            teamMatchWinnerRef.current = 'blue';
            teamWinReasonRef.current = 'ko';
            matchEndingRef.current = true;

            setTeamMatchWinner('blue');
            setTeamWinReason('ko');
            setRopePosition(100);
            setLastPullDelta({ team: scoringTeam, amount: actualPull, word: guess, user: rawUser });

            showFeedback(`🏆 K.O.! NIEBIESCY WYGRYWAJĄ MECZ (100 PKT)! 🏆`, "success");
            triggerConfetti(true);
            setTimeout(() => {
              processRoundResults(true);
            }, 1200);
          } else if (nextRope <= 0) {
            nextRope = 0;
            ropePositionRef.current = 0;
            teamMatchWinnerRef.current = 'red';
            teamWinReasonRef.current = 'ko';
            matchEndingRef.current = true;

            setTeamMatchWinner('red');
            setTeamWinReason('ko');
            setRopePosition(0);
            setLastPullDelta({ team: scoringTeam, amount: actualPull, word: guess, user: rawUser });

            showFeedback(`🏆 K.O.! CZERWONI WYGRYWAJĄ MECZ (100 PKT)! 🏆`, "success");
            triggerConfetti(true);
            setTimeout(() => {
              processRoundResults(true);
            }, 1200);
          } else {
            // Synchronously update ropePositionRef so rapid consecutive messages calculate from the fresh position
            ropePositionRef.current = nextRope;
            setRopePosition(nextRope);
            setLastPullDelta({ team: scoringTeam, amount: actualPull, word: guess, user: rawUser });
            const bonusNote = isMaster 
              ? ' [HASŁO GŁÓWNE +5]' 
              : specialType === 'GOLD' 
              ? ' [ZŁOTO +5]' 
              : isAdrenalineHit 
              ? ` [⚡ ADRENALINA +${adrenalineBonusAmount} PKT!]` 
              : '';
            const comboNote = (enableTeamStreakRef.current && newStreakCount >= 2 && bonusPercent > 0) ? ` (COMBO x${newStreakCount}! 🔥 +${bonusPercent}%)` : '';
            const tName = scoringTeam === 'blue' ? 'NIEBIESCY' : 'CZERWONI';
            if (isAdrenalineHit) {
              const maxAllowed = adrenalineLimitRef.current === 'unlimited' ? Infinity : parseInt(adrenalineLimitRef.current, 10);
              const remaining = maxAllowed === Infinity ? '∞' : Math.max(0, maxAllowed - adrenalineUsedCountRef.current[scoringTeam]);
              const limitNote = maxAllowed === Infinity ? '' : remaining === 0 ? ' (Zużyto ostatni ratunek w meczu)' : ` (Pozostało użyć: ${remaining})`;
              showFeedback(`⚡ POTĘŻNE ODBICIE ADRENALINĄ! [${tName}] ${rawUser}: +${actualPull} PKT!${limitNote} ⚡`, "success");
            } else {
              showFeedback(`[${tName}] ${rawUser}: +${actualPull} PKT! (${guess.length}-lit.${bonusNote})${comboNote}`, "success");
            }
          }
        }

        // 6. Holiday Mode (Dzieci vs Grinch - Mikołaj po środku)
        if (gameModeRef.current === 'holiday') {
          const scoringTeam = userTeam as 'blue' | 'red';
          const scoringHolidayTeam: 'children' | 'grinch' = scoringTeam === 'blue' ? 'children' : 'grinch';
          const teamLabel = scoringHolidayTeam === 'children' ? 'DZIECI' : 'GRINCH';

          setTeamPlayerStats(prev => {
            const cur = prev[userKey] || { username: rawUser, team: scoringTeam, points: 0, wordsFound: 0 };
            return {
              ...prev,
              [userKey]: {
                ...cur,
                points: cur.points + pointsToAdd,
                wordsFound: cur.wordsFound + 1
              }
            };
          });

          setTeamScores(prev => ({
            ...prev,
            [scoringTeam]: prev[scoringTeam] + pointsToAdd
          }));

          // Collect Snowflake if active on the solved word (can be on regular word, Coal, or Present!)
          if (activeSnowflakesRef.current.some(sf => sf.word === guess)) {
            const remainingSf = activeSnowflakesRef.current.filter(sf => sf.word !== guess);
            activeSnowflakesRef.current = remainingSf;
            setActiveSnowflakes(remainingSf);
            if (remainingSf.length === 0) {
              nextSnowflakeSpawnAtRef.current = Date.now() + 2200 + Math.random() * 5000;
            }

            const totalFlakes = holidaySnowflakesRef.current[scoringHolidayTeam] + 1;
            const craftedBalls = Math.floor(totalFlakes / SNOWFLAKES_PER_SNOWBALL);
            const leftoverFlakes = totalFlakes % SNOWFLAKES_PER_SNOWBALL;

            const nextFlakes = {
              ...holidaySnowflakesRef.current,
              [scoringHolidayTeam]: leftoverFlakes
            };
            holidaySnowflakesRef.current = nextFlakes;
            setHolidaySnowflakes(nextFlakes);

            if (craftedBalls > 0) {
              const nextBalls = {
                ...holidaySnowballsRef.current,
                [scoringHolidayTeam]: holidaySnowballsRef.current[scoringHolidayTeam] + craftedBalls
              };
              holidaySnowballsRef.current = nextBalls;
              setHolidaySnowballs(nextBalls);

              const curTeamMvp = holidayRoundMvpsRef.current[scoringHolidayTeam];
              const mvpHint = curTeamMvp ? `MVP ${curTeamMvp} MOŻE UŻYĆ !snow` : 'DO UŻYCIA PRZEZ MVP OD 2. RUNDY';
              showHolidaySnowNotice(
                `⚪ [${teamLabel}] ${rawUser} ZEBRAŁ 4. PŁATEK I ULEPIŁ ŚNIEŻKĘ! (${mvpHint})`,
                'freeze',
                6000
              );
              playSound(AUDIO_PATHS.BONUS_SHIELD, 0.9);
            } else {
              showHolidaySnowNotice(
                `❄️ [${teamLabel}] ${rawUser} ZŁAPAŁ PŁATEK ŚNIEGU! (${leftoverFlakes}/${SNOWFLAKES_PER_SNOWBALL})`,
                'info',
                3800
              );
            }
          }

          // Check if the solved word held an active Present
          const presentHitIdx = activeHolidayPresentsRef.current.findIndex(p => p.word === guess);
          let wasPresentHit = false;
          if (presentHitIdx !== -1) {
            wasPresentHit = true;
            const remainingPresents = activeHolidayPresentsRef.current.filter(p => p.word !== guess);
            activeHolidayPresentsRef.current = remainingPresents;
            setActiveHolidayPresents(remainingPresents);

            const nextPresents = {
              ...holidayPresentsRef.current,
              [scoringHolidayTeam]: holidayPresentsRef.current[scoringHolidayTeam] + 1
            };
            holidayPresentsRef.current = nextPresents;
            setHolidayPresents(nextPresents);
            triggerCompanionReaction(scoringHolidayTeam, 'present', rawUser);

            const collected = nextPresents[scoringHolidayTeam];
            if (collected >= HOLIDAY_PRESENT_TARGET) {
              holidayWinnerRef.current = scoringHolidayTeam;
              matchEndingRef.current = true;
              setHolidayWinner(scoringHolidayTeam);
              setHolidayLastEvent({ team: scoringHolidayTeam, amount: guess.length, word: guess, user: rawUser, wasPresent: true });
              showFeedback(
                scoringHolidayTeam === 'children'
                  ? `🎄 DZIECI URATOWAŁY ŚWIĘTA! (10 / 10 PREZENTÓW!) 🎁`
                  : `💚 GRINCH PRZEJĄŁ ŚWIĘTA! (10 / 10 PREZENTÓW!) 😈`,
                "success"
              );
              triggerConfetti(true);
              setTimeout(() => {
                processRoundResults(true);
              }, 1200);
              return;
            } else {
              triggerConfetti();
              showFeedback(`🎁 [${teamLabel}] ${rawUser} ZDOBYWA PREZENT ("${guess}")! (${collected}/10) 🎁`, "success");
            }
          }

          // Handle Coal (Węgiel) hit: subtracts word length from team's rope (clamped at 0; 0 takes nothing)
          if (isHolidayCoal) {
            holidayCoalWordRef.current = null;
            setHolidayCoalWord(null);

            const penaltyAmount = Math.round(guess.length * SANTA_TRACK_MULTIPLIER * 100) / 100;
            const curTracks = holidayTracksRef.current;
            const prevTrack = curTracks[scoringHolidayTeam];
            const nextTeamTrack = Math.round(Math.max(0, prevTrack - penaltyAmount) * 100) / 100;
            const actualLost = Math.round((prevTrack - nextTeamTrack) * 100) / 100;

            const nextTracks = {
              ...curTracks,
              [scoringHolidayTeam]: nextTeamTrack
            };
            holidayTracksRef.current = nextTracks;
            setHolidayTracks(nextTracks);
            triggerCompanionReaction(scoringHolidayTeam, 'coal', rawUser);

            if (prevTrack === 0) {
              showFeedback(
                `🪨 [${teamLabel}] ${rawUser} TRAFIŁ WĘGIEL ("${guess}")! LINA JUŻ NA 0 — NIC NIE TRACICIE!`,
                "hazard",
                'HAZARD_TRAP'
              );
            } else {
              showFeedback(
                `🪨 [${teamLabel}] ${rawUser} TRAFIŁ WĘGIEL ("${guess}")! -${actualLost} PKT NA LINIE (${nextTeamTrack}/${SANTA_TRACK_THRESHOLD})`,
                "hazard",
                'HAZARD_TRAP'
              );
            }

            setHolidayLastEvent({
              team: scoringHolidayTeam,
              amount: actualLost,
              word: guess,
              user: rawUser,
              isCoal: true
            });
          } else {
            // Advance ONLY the scoring team's independent rope from Santa (0 -> SANTA_TRACK_THRESHOLD)
            const pullAmount = Math.round(guess.length * SANTA_TRACK_MULTIPLIER * 100) / 100;
            const curTracks = holidayTracksRef.current;
            const rawNextTeamTrack = Math.round((curTracks[scoringHolidayTeam] + pullAmount) * 100) / 100;
            let wasQueuedForNextRound = false;

            if (rawNextTeamTrack >= SANTA_TRACK_THRESHOLD) {
              // Team rope reached the edge! Reset ONLY this team's rope to 0 (Santa)
              const nextTracks = {
                ...curTracks,
                [scoringHolidayTeam]: 0
              };
              holidayTracksRef.current = nextTracks;
              setHolidayTracks(nextTracks);

              // Only pick a word that is unguessed, has no active Present, is NOT Coal, AND is NOT frozen by !snow
              const existingPresentWords = new Set(activeHolidayPresentsRef.current.map(p => p.word));
              const freePool = possibleAnswersRef.current.filter(
                w =>
                  !processedWordsInRoundRef.current.has(w) &&
                  !existingPresentWords.has(w) &&
                  w !== holidayCoalWordRef.current &&
                  !holidaySnowFrozenWordsRef.current.includes(w)
              );

              if (freePool.length > 0) {
                const targetWord = freePool[Math.floor(Math.random() * freePool.length)];
                const now = Date.now();
                const newPresent: ActiveHolidayPresent = {
                  word: targetWord,
                  ownerTeam: scoringHolidayTeam,
                  spawnedAt: now,
                  exclusiveUntil: now + HOLIDAY_EXCLUSIVE_MS,
                  unlockedAnnounced: false
                };

                const updatedPresentsList = [
                  ...activeHolidayPresentsRef.current,
                  newPresent
                ];
                activeHolidayPresentsRef.current = updatedPresentsList;
                setActiveHolidayPresents(updatedPresentsList);
                setHolidayNow(now);

                // Reveal 50% of letters on targetWord
                setHints(prev => {
                  const existing = prev[targetWord] || [];
                  const desiredCount = Math.min(targetWord.length - 1, Math.ceil(targetWord.length * 0.5));
                  const nextRevealed = [...existing];
                  const remainingIndices = Array.from({ length: targetWord.length }, (_, i) => i)
                    .filter(i => !nextRevealed.includes(i))
                    .sort(() => Math.random() - 0.5);

                  while (nextRevealed.length < desiredCount && remainingIndices.length > 0) {
                    const idxToReveal = remainingIndices.pop();
                    if (idxToReveal !== undefined) nextRevealed.push(idxToReveal);
                  }

                  return {
                    ...prev,
                    [targetWord]: nextRevealed.sort((a, b) => a - b)
                  };
                });

                showFeedback(
                  `🎅 MIKOŁAJ RZUCIŁ PREZENT DLA ${teamLabel} NA "${targetWord}"! TYLKO ${teamLabel} PRZEZ 10s (50% LITER)! 🎁`,
                  scoringHolidayTeam === 'children' ? "success" : "freeze"
                );
              } else {
                // No free unguessed non-coal word left on this board -> queue Present for next round!
                wasQueuedForNextRound = true;
                const nextQueue = [...pendingHolidayPresentsRef.current, scoringHolidayTeam];
                pendingHolidayPresentsRef.current = nextQueue;
                setPendingHolidayPresents(nextQueue);
                if (!wasPresentHit) {
                  showFeedback(
                    `🎁 [${teamLabel}] LINA NA MAKSA! BRAK WOLNEGO POLA — PREZENT PRZECHODZI NA NASTĘPNĄ RUNDĘ (10s + 50% LITER)!`,
                    "freeze"
                  );
                }
              }
            } else {
              const nextTracks = {
                ...curTracks,
                [scoringHolidayTeam]: rawNextTeamTrack
              };
              holidayTracksRef.current = nextTracks;
              setHolidayTracks(nextTracks);
              if (!wasPresentHit) {
                showFeedback(`[${teamLabel}] ${rawUser}: +${pullAmount} NA LINIE (${rawNextTeamTrack}/${SANTA_TRACK_THRESHOLD})`, "success");
              }
            }

            setHolidayLastEvent({
              team: scoringHolidayTeam,
              amount: pullAmount,
              word: guess,
              user: rawUser,
              wasPresent: wasPresentHit,
              queuedPresent: wasQueuedForNextRound
            });
          }
        }
      }
    }
  }, [addDebugLog, playSound, processRoundResults, showFeedback, showHolidaySnowNotice, shuffleLetters, triggerConfetti]);

  const processIncomingChatMessageRef = useRef(processIncomingChatMessage);
  useEffect(() => {
    processIncomingChatMessageRef.current = processIncomingChatMessage;
  }, [processIncomingChatMessage]);

  // Twitch Client Setup (User pattern)
  useEffect(() => {
    if (!activeChannel) return;

    // Singleton check: If a client exists, disconnect it before recreating
    if (tmiClientRef.current) {
        addDebugLog("Destroying old TMI client", { channel: activeChannel });
        tmiClientRef.current.disconnect().catch(e => console.log("cleanup error", e));
        tmiClientRef.current.removeAllListeners();
    }

    const client = new tmi.Client({
      connection: { secure: true, reconnect: true },
      channels: [activeChannel],
    });
    tmiClientRef.current = client;

    addDebugLog("Creating new TMI client", { channel: activeChannel });
    setStatus(`Łączenie z: ${activeChannel}...`);

    client.on('message', (_channel, tags, message, self) => {
      if (self) return;
      const rawUser = tags['display-name'] || tags.username || "Anonim";
      processIncomingChatMessageRef.current(rawUser, message, tags);
    });

    client.connect()
      .then(() => {
        addDebugLog("TMI Connected", { channel: activeChannel });
        setIsConnected(true);
        setStatus(`Aktywne: ${activeChannel}`);
      })
      .catch((err) => {
        addDebugLog("TMI Connect Error", err);
        setIsConnected(false);
        setStatus(`Błąd: ${err}`);
      });

    return () => {
      if (tmiClientRef.current) {
        addDebugLog("Unmounting TMI Cleanup", { channel: activeChannel });
        tmiClientRef.current.disconnect().catch(() => {});
        tmiClientRef.current.removeAllListeners();
        tmiClientRef.current = null;
      }
      setIsConnected(false);
    };
  }, [activeChannel, addDebugLog]);

  // Save stats when globalStats changes
  useEffect(() => {
    if (Object.keys(globalStats).length > 0) {
      saveStats(globalStats);
    }
  }, [globalStats]);

  const handleConnect = () => {
    if (inputValue.trim()) {
      setMessages([]); 
      setActiveChannel(inputValue.trim().toLowerCase());
    }
  };

  // Helper Functions for Team Mode
  const shuffleTeams = useCallback(() => {
    if (teamLobbyPlayers.length < 2) return;
    const shuffled = [...teamLobbyPlayers].sort(() => Math.random() - 0.5);
    const mid = Math.ceil(shuffled.length / 2);
    const blue = shuffled.slice(0, mid);
    const red = shuffled.slice(mid);
    setBlueTeam(blue);
    setRedTeam(red);
    showFeedback("ROZLOSOWANO SKŁADY DRUŻYN (50/50)!", "success");
  }, [teamLobbyPlayers, showFeedback]);

  const distributeUnassigned = useCallback(() => {
    const blueSet = new Set(blueTeam.map(p => p.toLowerCase()));
    const redSet = new Set(redTeam.map(p => p.toLowerCase()));
    const unassigned = teamLobbyPlayers.filter(p => !blueSet.has(p.toLowerCase()) && !redSet.has(p.toLowerCase()));
    if (unassigned.length === 0) return;

    const shuffled = [...unassigned].sort(() => Math.random() - 0.5);
    const newBlue = [...blueTeam];
    const newRed = [...redTeam];

    shuffled.forEach(player => {
      if (newBlue.length <= newRed.length) {
        newBlue.push(player);
      } else {
        newRed.push(player);
      }
    });

    setBlueTeam(newBlue);
    setRedTeam(newRed);
    showFeedback(`Przydzielono ${unassigned.length} graczy z poczekalni!`, "success");
  }, [teamLobbyPlayers, blueTeam, redTeam, showFeedback]);

  const movePlayerToTeam = useCallback((username: string, targetTeam: 'blue' | 'red') => {
    setTeamLobbyPlayers(prev => prev.includes(username) ? prev : [...prev, username]);
    if (targetTeam === 'blue') {
      setRedTeam(prev => prev.filter(p => p !== username));
      setBlueTeam(prev => prev.includes(username) ? prev : [...prev, username]);
    } else {
      setBlueTeam(prev => prev.filter(p => p !== username));
      setRedTeam(prev => prev.includes(username) ? prev : [...prev, username]);
    }
  }, []);

  const revertPlayerToLobby = useCallback((username: string) => {
    setBlueTeam(prev => prev.filter(p => p !== username));
    setRedTeam(prev => prev.filter(p => p !== username));
    setTeamLobbyPlayers(prev => prev.includes(username) ? prev : [...prev, username]);
    showFeedback(`${username} wycofany do poczekalni`, "success");
  }, [showFeedback]);

  const revertAllToLobby = useCallback(() => {
    setBlueTeam([]);
    setRedTeam([]);
    showFeedback("Wszyscy gracze wycofani do poczekalni!", "success");
  }, [showFeedback]);

  const removePlayerFromLobby = useCallback((username: string) => {
    setTeamLobbyPlayers(prev => prev.filter(p => p !== username));
    setBlueTeam(prev => prev.filter(p => p !== username));
    setRedTeam(prev => prev.filter(p => p !== username));
  }, []);

  const addTestPlayer = useCallback(() => {
    const testNames = ["GamerPro", "CyberNinja", "StreamFan", "PixelMaster", "ViperPL", "ShadowWolf", "NeonRider", "TurboHacker"];
    const available = testNames.filter(n => !teamLobbyPlayers.includes(n));
    const newName = available.length > 0 ? available[0] : `Gracz_${teamLobbyPlayers.length + 1}`;
    setTeamLobbyPlayers(prev => [...prev, newName]);
    showFeedback(`Dodano ${newName} do poczekalni`, "success");
  }, [teamLobbyPlayers, showFeedback]);

  const startTeamGame = useCallback(() => {
    // Use the same Twitch connection gate as Classic mode.
    if (!isConnected) {
      showFeedback("NAJPIERW POŁĄCZ BOTA Z KONTEM TWITCH!", "error");
      addDebugLog("Team game start blocked: Twitch disconnected", { channel: activeChannel });
      return;
    }
    addDebugLog("Starting Team Session", { blue: blueTeam.length, red: redTeam.length });
    setLevelSequence(generateLevelSequence());
    setLevelIndex(0);
    setFoundWords([]);
    setSessionScores({});
    awardProcessedRef.current = false;
    sessionAwardedRef.current = false; 
    lettersPoolRef.current = [];
    setBlockedPlayer(null);
    currentSessionIdRef.current = Math.random().toString(36).substring(7);
    lastProcessedLevelRef.current = -1;
    processedWordsInRoundRef.current.clear();
    setTeamRound(1);
    setRopePosition(50);
    setTeamScores({ blue: 0, red: 0 });
    setTeamPlayerStats({});
    setCurrentTeamStreak({ team: null, count: 0 });
    maxTeamStreakRef.current = { blue: 0, red: 0 };
    setTeamMatchWinner(null);
    setTeamWinReason(null);
    setLastPullDelta(null);
    teamMvpAwardedRef.current = false;
    setHints({});
    setFrozenWords({});
    setActiveParasites({});
    setActiveAdrenaline(null);
    setAdrenalineUsedCount({ blue: 0, red: 0 });
    adrenalineUsedCountRef.current = { blue: 0, red: 0 };
    matchEndingRef.current = false;
    teamMatchWinnerRef.current = null;
    teamWinReasonRef.current = null;
    setHolidayTreeStage(0);
    setHolidayCompanionReaction(null);
    randomizeHolidayAvatars('teams');
    setTimeLeft(INITIAL_TIME);
    setCountdownValue(5);
    setGameState('countdown');
  }, [blueTeam.length, redTeam.length, generateLevelSequence, addDebugLog, isConnected, activeChannel, showFeedback, randomizeHolidayAvatars]);

  const startHolidayGame = useCallback(() => {
    if (!isConnected) {
      showFeedback("NAJPIERW POŁĄCZ BOTA Z KONTEM TWITCH!", "error");
      addDebugLog("Holiday game start blocked: Twitch disconnected", { channel: activeChannel });
      return;
    }
    addDebugLog("Starting Holiday Session (Dzieci vs Grinch)", { children: blueTeam.length, grinch: redTeam.length });
    setLevelSequence(generateLevelSequence());
    setLevelIndex(0);
    setFoundWords([]);
    setSessionScores({});
    awardProcessedRef.current = false;
    sessionAwardedRef.current = false;
    lettersPoolRef.current = [];
    setBlockedPlayer(null);
    currentSessionIdRef.current = Math.random().toString(36).substring(7);
    lastProcessedLevelRef.current = -1;
    processedWordsInRoundRef.current.clear();
    setTeamRound(1);
    setTeamScores({ blue: 0, red: 0 });
    setTeamPlayerStats({});
    setHints({});
    setFrozenWords({});
    setActiveParasites({});
    setActiveAdrenaline(null);
    setHolidayTracks({ children: 0, grinch: 0 });
    holidayTracksRef.current = { children: 0, grinch: 0 };
    setHolidayPresents({ children: 0, grinch: 0 });
    holidayPresentsRef.current = { children: 0, grinch: 0 };
    setActiveHolidayPresents([]);
    activeHolidayPresentsRef.current = [];
    setPendingHolidayPresents([]);
    pendingHolidayPresentsRef.current = [];
    setHolidayCoalWord(null);
    holidayCoalWordRef.current = null;
    holidayCoalRoundRef.current = -1;
    setHolidayWinner(null);
    holidayWinnerRef.current = null;
    setHolidayLastEvent(null);
    setHolidaySnowflakes({ children: 0, grinch: 0 });
    holidaySnowflakesRef.current = { children: 0, grinch: 0 };
    setHolidaySnowballs({ children: 0, grinch: 0 });
    holidaySnowballsRef.current = { children: 0, grinch: 0 };
    setActiveSnowflakes([]);
    activeSnowflakesRef.current = [];
    nextSnowflakeSpawnAtRef.current = 0;
    setHolidaySnowFrozenWords([]);
    holidaySnowFrozenWordsRef.current = [];
    setHolidayRoundMvps({ children: null, grinch: null });
    holidayRoundMvpsRef.current = { children: null, grinch: null };
    setHolidaySnowNotice(null);
    holidaySnowNoticeRef.current = null;
    matchEndingRef.current = false;
    teamMatchWinnerRef.current = null;
    teamWinReasonRef.current = null;
    setHolidayTreeStage(0);
    setHolidayCompanionReaction(null);
    randomizeHolidayAvatars('holiday');
    setTimeLeft(INITIAL_TIME);
    setCountdownValue(5);
    setGameState('countdown');
  }, [blueTeam.length, redTeam.length, generateLevelSequence, addDebugLog, isConnected, activeChannel, showFeedback, randomizeHolidayAvatars]);

  const getPlayerTeam = useCallback((username: string): 'blue' | 'red' | 'spectator' => {
    const u = username.toLowerCase();
    if (blueTeam.some(p => p.toLowerCase() === u)) return 'blue';
    if (redTeam.some(p => p.toLowerCase() === u)) return 'red';
    return 'spectator';
  }, [blueTeam, redTeam]);

  const startGame = () => {
    addDebugLog("Starting New Session", {});
    setFoundWords([]);
    setSessionScores({});
    awardProcessedRef.current = false;
    sessionAwardedRef.current = false; 
    lettersPoolRef.current = [];
    setBlockedPlayer(null);
    currentSessionIdRef.current = Math.random().toString(36).substring(7);
    lastProcessedLevelRef.current = -1;
    processedWordsInRoundRef.current.clear();
    setHolidayTreeStage(0);
    setHolidayCompanionReaction(null);
    randomizeHolidayAvatars('solo', true);
    setCountdownValue(5);
    setGameState('countdown');
  };

  const leaders = useMemo(() => {
    const statsEntries = Object.entries(globalStats) as [string, UserStats][];
    if (statsEntries.length === 0) return {};
    
    // Find absolute top 1 for each category
    const getTop = (sortFn: (a: [string, UserStats], b: [string, UserStats]) => number) => {
      const sorted = [...statsEntries].sort(sortFn);
      const top = sorted[0];
      // Only return if they have more than the min threshold to be a leader
      // Also ensure the userKey is in the correct casing (lowercase for mapping)
      return (top && (sortFn(top, ['', { points: 0, wins: 0, roundWins: 0, gameWins: 0, masterWordWins: 0, currentStreak: 0, maxStreak: 0, maxLevelReached: 0, totalShields: 0, teamMvp: 0, holidayPoints: 0, displayName: '' }] as [string, UserStats]) < 0)) ? top[0].toLowerCase() : null;
    };

    const holidaySorted = statsEntries
      .filter(([_, u]) => u.holidaySeasonKey === currentHolidaySeasonId && (u.holidayPoints || 0) > 0)
      .sort((a, b) => (b[1].holidayPoints || 0) - (a[1].holidayPoints || 0) || b[1].points - a[1].points);

    return {
      points: getTop((a, b) => b[1].points - a[1].points),
      roundWins: getTop((a, b) => (b[1].roundWins || 0) - (a[1].roundWins || 0)),
      gameWins: getTop((a, b) => (b[1].gameWins || 0) - (a[1].gameWins || 0)),
      master: getTop((a, b) => (b[1].masterWordWins || 0) - (a[1].masterWordWins || 0)),
      streak: getTop((a, b) => (b[1].maxStreak || 0) - (a[1].maxStreak || 0)),
      teamMvp: getTop((a, b) => (b[1].teamMvp || 0) - (a[1].teamMvp || 0)),
      holiday: holidaySorted[0] ? holidaySorted[0][0].toLowerCase() : null
    };
  }, [globalStats, currentHolidaySeasonId]);

  const UserBadges = ({ username, size = "w-3 h-3" }: { username: string, size?: string }) => {
    const userKey = username.toLowerCase();
    const badgesData: Array<{ icon?: any; customSantaHat?: boolean; color: string; label: string }> = [];
    
    if (isHolidayActive && leaders.holiday === userKey) {
      badgesData.push({ customSantaHat: true, color: "text-red-500", label: "KRÓL ŚWIĄT #1 (CZAPKA MIKOŁAJA)" });
    }
    if (leaders.points === userKey) badgesData.push({ icon: Trophy, color: "text-yellow-500", label: "LIDER PUNKTÓW" });
    if (leaders.roundWins === userKey) badgesData.push({ icon: Trophy, color: "text-green-400", label: "LIDER WYGRANYCH RUND" });
    if (leaders.gameWins === userKey) badgesData.push({ icon: Trophy, color: "text-blue-400", label: "LIDER WYGRANYCH SESJI" });
    if (leaders.master === userKey) badgesData.push({ icon: Crown, color: "text-orange-400", label: "MISTRZ HASEŁ GŁÓWNYCH" });
    if (leaders.streak === userKey) badgesData.push({ icon: Flame, color: "text-purple-400", label: "LIDER REKORDOWEJ SERII" });
    if (leaders.teamMvp === userKey) badgesData.push({ icon: Swords, color: "text-amber-400", label: "LIDER MVP DRUŻYNY" });

    if (badgesData.length === 0) return null;

    return (
      <div className="inline-flex items-center gap-0.5 mr-1.5 h-full">
        {badgesData.map((b, i) => (
          <div key={i} className="relative group/badge flex items-center">
            {b.customSantaHat ? (
              <SantaHatBadge className={`${size} drop-shadow-[0_0_4px_rgba(250,204,21,0.55)] cursor-help`} />
            ) : (
              <b.icon className={`${size} ${b.color} drop-shadow-[0_0_2px_rgba(0,0,0,0.5)] cursor-help`} />
            )}
            
            {/* Badge Tooltip */}
            <div className="invisible group-hover/badge:visible absolute bottom-full left-1/2 -translate-x-1/2 mb-2 p-2 bg-black/95 border border-white/20 rounded-lg text-[8px] font-black text-white whitespace-nowrap z-[110] pointer-events-none opacity-0 group-hover/badge:opacity-100 transition-all shadow-2xl backdrop-blur-md">
              {b.label}
              <div className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[4px] border-t-black"></div>
            </div>
          </div>
        ))}
      </div>
    );
  };
  
  // --- GLOBAL OVERLAYS ---
  const renderGlobalOverlays = () => (
    <>
      {isHolidayActive && <HolidaySnowfall blizzardMode={blizzardMode} gustActive={gustActive} />}
      {isHolidayActive && (gameState === 'playing' || gameState === 'countdown') && (
        <HolidayGrowingTree
          stage={effectiveTreeStage}
          variant="background"
          childAvatarIdx={holidayAvatarPair.childIdx}
          grinchAvatarIdx={holidayAvatarPair.grinchIdx}
          leftPlayerNick={holidayDisplayNicks.left}
          rightPlayerNick={holidayDisplayNicks.right}
          reaction={holidayCompanionReaction}
        />
      )}
      {isHolidayActive && <HolidaySantaSleigh show={showSantaSleigh} />}
      {isHolidayActive && <HolidayGarland />}
      {/* Changelog Modal */}
      <AnimatePresence>
        {showChangelog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-black/95 backdrop-blur-2xl flex items-center justify-center p-4 overflow-y-auto custom-scrollbar"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, y: 20, opacity: 0 }}
              className="bg-bg-card border border-white/10 rounded-[3rem] max-w-2xl w-full flex flex-col shadow-[0_0_100px_rgba(0,0,0,0.8)] relative"
            >
              <button 
                onClick={() => setShowChangelog(false)}
                className="absolute top-8 right-8 p-4 bg-white/5 hover:bg-accent-red rounded-2xl transition-all z-20 group"
              >
                <X className="w-6 h-6 text-white" />
              </button>

              <div className="p-10 border-b border-white/5 bg-gradient-to-br from-white/10 to-transparent">
                <div className="flex items-center gap-4 mb-2">
                  <div className="p-3 bg-yellow-500/20 rounded-2xl border border-yellow-500/20">
                    <Sparkles className="w-8 h-8 text-yellow-400" />
                  </div>
                  <div>
                    <h2 className="text-4xl font-black italic tracking-tighter text-white leading-none">CO NOWEGO?</h2>
                    <p className="text-[10px] font-black tracking-widest text-yellow-400 uppercase mt-2">DZIENNIK ZMIAN I AKTUALIZACJE</p>
                  </div>
                </div>
              </div>

              <div className="p-10 space-y-12 max-h-[60vh] overflow-y-auto custom-scrollbar">
                {CHANGELOG_DATA.map((entry: any, idx: number) => (
                  <div key={idx} className="relative pl-8 border-l-2 border-white/5 space-y-6">
                    <div className="absolute -left-[9px] top-0 w-4 h-4 bg-bg-card border-2 border-accent-red rounded-full shadow-[0_0_10px_rgba(230,57,70,0.4)]" />
                    
                    <div className="space-y-1">
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-black text-white italic tracking-tighter uppercase">{entry.title}</span>
                        <span className="px-3 py-1 bg-white/5 rounded-full text-[9px] font-black text-text-secondary border border-white/5 uppercase tracking-widest">v{entry.version}</span>
                      </div>
                      <span className="text-[10px] font-black text-text-secondary/40 uppercase tracking-widest block">{entry.date}</span>
                    </div>

                    <ul className="space-y-3">
                      {entry.changes.map((change: string, cIdx: number) => (
                        <li key={cIdx} className="flex gap-4 text-sm text-text-secondary leading-relaxed group">
                          <span className="text-accent-red font-black mt-0.5 group-hover:scale-125 transition-transform">•</span>
                          <span className="group-hover:text-white transition-colors uppercase font-medium tracking-tight text-[11px]">{change}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <div className="p-10 bg-white/5 border-t border-white/5 flex flex-col items-center">
                 <button 
                   onClick={() => setShowChangelog(false)}
                   className="w-full bg-white hover:bg-neutral-200 text-black py-5 rounded-2xl font-black tracking-[0.3em] uppercase transition-all shadow-2xl active:scale-95 text-xs"
                 >
                   ZAMKNIJ OKNO
                 </button>
                 <p className="mt-6 text-[9px] font-black text-text-secondary opacity-30 uppercase tracking-widest italic">TWITCH SŁÓWKA • STWORZONE Z PASJĄ DLA SPOŁECZNOŚCI</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-bg-card border border-white/10 rounded-[2.5rem] max-w-2xl w-full overflow-hidden flex flex-col shadow-2xl"
            >
              <div className="p-8 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-6 bg-white/5">
                <div>
                  <h2 className="text-3xl font-black italic tracking-tighter text-white leading-none mb-1">USTAWIENIA</h2>
                  <p className="text-[10px] font-black tracking-widest text-text-secondary uppercase opacity-50">
                    {settingsTab === 'audio' && 'DŹWIĘK I MUZYKA'}
                    {settingsTab === 'layout' && 'UKŁAD I SKALOWANIE'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex bg-black/20 p-1 rounded-2xl border border-white/5">
                    <button 
                      onClick={() => setSettingsTab('audio')}
                      className={`px-6 py-2 rounded-xl text-[10px] font-black tracking-widest transition-all ${settingsTab === 'audio' ? 'bg-white/15 text-white' : 'text-white/30 hover:text-white'}`}
                    >
                      DŹWIĘK
                    </button>
                    <button 
                      onClick={() => setSettingsTab('layout')}
                      className={`px-6 py-2 rounded-xl text-[10px] font-black tracking-widest transition-all ${settingsTab === 'layout' ? 'bg-white/15 text-white' : 'text-white/30 hover:text-white'}`}
                    >
                      UKŁAD
                    </button>
                    <button 
                      onClick={() => setSettingsTab('developer')}
                      className={`px-6 py-2 rounded-xl text-[10px] font-black tracking-widest transition-all ${settingsTab === 'developer' ? 'bg-white/15 text-white' : 'text-white/30 hover:text-white'}`}
                    >
                      DEV
                    </button>
                  </div>
                  <button 
                    onClick={() => setShowSettings(false)}
                    className="p-3 bg-white/5 hover:bg-accent-red rounded-2xl transition-all group ml-2"
                  >
                    <X className="w-6 h-6 text-white" />
                  </button>
                </div>
              </div>

              <div className="p-8 space-y-8 min-h-[300px]">
                {settingsTab === 'audio' && (
                  <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="space-y-8">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Music className="w-5 h-5 text-purple-400" />
                          <span className="text-xs font-black text-white tracking-widest uppercase">GŁOŚNOŚĆ MUZYKI</span>
                        </div>
                        <span className="text-xs font-mono font-black text-purple-400">{Math.round(musicVolume * 100)}%</span>
                      </div>
                      <div className="flex items-center gap-4">
                        {musicVolume === 0 ? <VolumeX className="w-4 h-4 text-neutral-600" /> : <Volume2 className="w-4 h-4 text-neutral-400" />}
                        <input 
                          type="range" 
                          min="0" 
                          max="1" 
                          step="0.01" 
                          value={musicVolume}
                          onChange={(e) => setMusicVolume(parseFloat(e.target.value))}
                          className="flex-1 h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-purple-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Volume2 className="w-5 h-5 text-accent-red" />
                          <span className="text-xs font-black text-white tracking-widest uppercase">EFEKTY DŹWIĘKOWE</span>
                        </div>
                        <span className="text-xs font-mono font-black text-accent-red">{Math.round(soundVolume * 100)}%</span>
                      </div>
                      <div className="flex items-center gap-4">
                        {soundVolume === 0 ? <VolumeX className="w-4 h-4 text-neutral-600" /> : <Volume2 className="w-4 h-4 text-neutral-400" />}
                        <input 
                          type="range" 
                          min="0" 
                          max="1" 
                          step="0.01" 
                          value={soundVolume}
                          onChange={(e) => setSoundVolume(parseFloat(e.target.value))}
                          className="flex-1 h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-accent-red"
                        />
                      </div>
                    </div>
                  </motion.div>
                )}

                {settingsTab === 'layout' && (
                  <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="space-y-8">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Eye className="w-5 h-5 text-cyan-400" />
                          <span className="text-xs font-black text-white tracking-widest uppercase">SKALA CZCIONKI</span>
                        </div>
                        <span className="text-xs font-mono font-black text-cyan-400">{Math.round(wordScale * 100)}%</span>
                      </div>
                      <div className="flex items-center gap-4">
                        <input 
                          type="range" 
                          min="0.5" 
                          max="1.5" 
                          step="0.05" 
                          value={wordScale}
                          onChange={(e) => setWordScale(parseFloat(e.target.value))}
                          className="flex-1 h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black text-white uppercase opacity-60">KOLUMNY</span>
                          <span className="text-xs font-mono font-black text-white">{wordCols}</span>
                        </div>
                        <div className="flex gap-1 bg-black/30 p-1 rounded-xl">
                          {[2, 3, 4, 5].map(c => (
                            <button
                              key={c}
                              onClick={() => setWordCols(c)}
                              className={`flex-1 py-2 text-[10px] font-black rounded-lg transition-all ${wordCols === c ? 'bg-accent-red text-white' : 'hover:bg-white/5 text-white/40'}`}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black text-white uppercase opacity-60">WYSOKOŚĆ</span>
                          <span className="text-xs font-mono font-black text-white">{wordHeight}px</span>
                        </div>
                        <input 
                          type="range" 
                          min="50" 
                          max="150" 
                          step="5" 
                          value={wordHeight}
                          onChange={(e) => setWordHeight(parseInt(e.target.value))}
                          className="w-full h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-white"
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Sparkles className="w-5 h-5 text-yellow-400" />
                          <span className="text-xs font-black text-white tracking-widest uppercase">SKALA LITER (KOSTEK)</span>
                        </div>
                        <span className="text-xs font-mono font-black text-yellow-400">{Math.round(diceScale * 100)}%</span>
                      </div>
                      <div className="flex items-center gap-4">
                        <input 
                          type="range" 
                          min="0.5" 
                          max="2" 
                          step="0.1" 
                          value={diceScale}
                          onChange={(e) => setDiceScale(parseFloat(e.target.value))}
                          className="flex-1 h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-yellow-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Maximize className="w-5 h-5 text-green-400" />
                          <span className="text-xs font-black text-white tracking-widest uppercase">ODSTĘPY KOSTEK</span>
                        </div>
                        <span className="text-xs font-mono font-black text-green-400">{diceSpacing}px</span>
                      </div>
                      <div className="flex items-center gap-4">
                        <input 
                          type="range" 
                          min="0" 
                          max="100" 
                          step="2" 
                          value={diceSpacing}
                          onChange={(e) => setDiceSpacing(parseInt(e.target.value))}
                          className="flex-1 h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-green-500"
                        />
                      </div>
                    </div>

                    <div 
                      onClick={() => setIsCompactLayout(!isCompactLayout)}
                      className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl cursor-pointer hover:bg-white/10 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <Settings className="w-5 h-5 text-neutral-400" />
                        <div>
                          <span className="text-xs font-black text-white uppercase block">TRYB KOMPAKTOWY</span>
                          <span className="text-[9px] text-text-secondary uppercase">ZMNIEJSZA ODSTĘPY MIĘDZY SŁOWAMI</span>
                        </div>
                      </div>
                      <div className={`w-12 h-6 rounded-full p-1 transition-all ${isCompactLayout ? 'bg-accent-red' : 'bg-neutral-800'}`}>
                        <div className={`w-4 h-4 bg-white rounded-full transition-all ${isCompactLayout ? 'translate-x-6' : 'translate-x-0'}`} />
                      </div>
                    </div>
                  </motion.div>
                )}

                {settingsTab === 'developer' && (
                  <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="space-y-8 flex flex-col items-center justify-center py-10">
                    <div className="text-center space-y-4 max-w-sm">
                      <div className="w-16 h-16 bg-white/5 rounded-3xl flex items-center justify-center mx-auto mb-6 border border-white/10 shadow-2xl">
                        <ShieldCheck className={`w-8 h-8 ${isDevAuthorized ? 'text-green-400' : 'text-text-secondary opacity-20'}`} />
                      </div>
                      
                      {isDevAuthorized ? (
                        <div className="space-y-6 w-full max-w-xl">
                          <div className="space-y-4">
                            <h3 className="text-xl font-black text-white italic tracking-tighter uppercase">DOSTĘP AUTORYZOWANY</h3>
                            <p className="text-[10px] font-bold text-green-400/60 uppercase tracking-widest">Narzędzia deweloperskie są teraz aktywne w rogu ekranu.</p>

                            {/* Developer Override: Holiday Christmas Theme (6 Dec - 6 Jan) */}
                            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 text-left space-y-3">
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                  <div className={`p-2 rounded-xl border ${isHolidayActive ? 'bg-emerald-500/20 border-yellow-400/50 text-yellow-300' : 'bg-white/5 border-white/10 text-white/40'}`}>
                                    <Snowflake className="w-5 h-5" />
                                  </div>
                                  <div>
                                    <span className="text-xs font-black text-white uppercase tracking-wider block">
                                      KLIMAT ŚWIĄTECZNY (6 XII – 6 I)
                                    </span>
                                    <span className="text-[9px] text-text-secondary uppercase block">
                                      Data systemowa: {isHolidayDate ? 'W OKRESIE ŚWIĄTECZNYM ✅' : 'POZA TERMINEM (AUTO WYŁ.)'}
                                    </span>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setDevForceHolidayTheme(prev => !prev)}
                                  className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer active:scale-95 ${
                                    devForceHolidayTheme
                                      ? 'bg-emerald-600 text-white border-yellow-400 shadow-[0_0_15px_rgba(250,204,21,0.35)]'
                                      : 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10 hover:text-white'
                                  }`}
                                >
                                  {devForceHolidayTheme ? 'WYMUSZONY: WŁ' : 'WYMUSZONY: WYŁ'}
                                </button>
                              </div>
                              <p className="text-[10px] text-white/40 leading-relaxed">
                                Pozwala przetestować śnieg w tle oraz motyw kolorystyczny (czerwień, zieleń, biel, złoto) również poza okresem od 6 grudnia do 6 stycznia.
                              </p>
                            </div>

                            <p className="text-[9px] font-medium text-white/20 uppercase max-w-[200px] mx-auto italic">Aby edytować changelog, zmień zawartość pliku src/changelog.json</p>
                            <button 
                              onClick={() => setIsDevAuthorized(false)}
                              className="bg-white/5 hover:bg-accent-red text-white px-6 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all"
                            >
                              WYLOGUJ Z TRYBU DEV
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <h3 className="text-xl font-black text-white italic tracking-tighter">TRYB DEWELOPERSKI</h3>
                          <p className="text-[10px] font-bold text-text-secondary/40 uppercase tracking-widest">Wpisz hasło, aby odblokować narzędzia testowe.</p>
                          
                          <div className="relative group">
                            <input 
                              type="password"
                              placeholder="HASŁO..."
                              value={devPasswordInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDevPasswordInput(val);
                                if (val === "Gr54@gmhy453") {
                                  setIsDevAuthorized(true);
                                  setDevPasswordInput("");
                                }
                              }}
                              className="w-full bg-black/40 border border-white/10 rounded-2xl px-6 py-4 text-center text-sm font-mono tracking-[0.3em] focus:border-accent-red outline-none transition-all placeholder:text-white/10"
                            />
                            <div className="absolute inset-0 rounded-2xl bg-accent-red/20 opacity-0 group-hover:opacity-10 pointer-events-none transition-opacity" />
                          </div>

                          {devPasswordInput.length > 0 && devPasswordInput !== "Gr54@gmhy453" && (
                            <motion.p 
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              className="text-[9px] font-black text-accent-red uppercase tracking-widest"
                            >
                              BŁĘDNE HASŁO
                            </motion.p>
                          )}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </div>

              <div className="p-8 bg-white/5 border-t border-white/5">
                 <button 
                   onClick={() => setShowSettings(false)}
                   className="w-full bg-accent-red hover:bg-red-700 text-white py-4 rounded-xl font-black tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95"
                 >
                   GOTOWE
                 </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Instructions Modal */}
      <AnimatePresence>
        {showHelp && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-bg-card border border-white/10 rounded-[2.5rem] max-w-2xl w-full max-h-[85vh] overflow-hidden flex flex-col shadow-2xl"
            >
              <div className="p-6 md:p-8 border-b border-white/5 bg-white/5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl md:text-3xl font-black italic tracking-tighter text-white leading-none mb-1">
                      {helpTab === 'teams'
                        ? 'INSTRUKCJA GRY DRUŻYNOWEJ'
                        : helpTab === 'holiday'
                          ? 'INSTRUKCJA: DZIECI vs GRINCH'
                          : 'INSTRUKCJA GRY KLASYCZNEJ'}
                    </h2>
                    <p className="text-[10px] font-black tracking-widest text-text-secondary uppercase opacity-60">
                      {helpTab === 'teams'
                        ? 'BITWA CZATU • PRZECIĄGANIE LINY • ZASADY & MVP'
                        : helpTab === 'holiday'
                          ? 'TRYB ŚWIĄTECZNY • MIKOŁAJ PO ŚRODKU • CEL: 10 PREZENTÓW'
                          : 'ZASADY I BONUSY SPECJALNE (TRYB FFA)'}
                    </p>
                  </div>
                  <button 
                    onClick={() => setShowHelp(false)}
                    className="p-3 bg-white/5 hover:bg-accent-red rounded-2xl transition-all group cursor-pointer"
                  >
                    <X className="w-6 h-6 text-white" />
                  </button>
                </div>

                {/* Tab Switcher */}
                <div className={`grid ${isHolidayActive ? 'grid-cols-3' : 'grid-cols-2'} gap-2 bg-black/40 p-1.5 rounded-2xl border border-white/10`}>
                  <button
                    onClick={() => setHelpTab('solo')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      helpTab === 'solo'
                        ? 'bg-accent-red text-white shadow-[0_0_15px_rgba(230,57,70,0.5)]'
                        : 'text-text-secondary hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Trophy className="w-4 h-4 shrink-0" />
                    <span>KLASYCZNY</span>
                  </button>
                  <button
                    onClick={() => setHelpTab('teams')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      helpTab === 'teams'
                        ? 'bg-gradient-to-r from-blue-600 via-purple-600 to-red-600 text-white shadow-[0_0_15px_rgba(59,130,246,0.5)]'
                        : 'text-text-secondary hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Swords className="w-4 h-4 text-yellow-300 shrink-0" />
                    <span>DRUŻYNOWY</span>
                  </button>
                  {isHolidayActive && (
                    <button
                      onClick={() => setHelpTab('holiday')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        helpTab === 'holiday'
                          ? 'bg-gradient-to-r from-red-600 via-yellow-500 to-emerald-600 text-white shadow-[0_0_15px_rgba(250,204,21,0.5)]'
                          : 'text-yellow-300/80 hover:text-white hover:bg-emerald-950/60'
                      }`}
                    >
                      <Gift className="w-4 h-4 text-yellow-200 shrink-0" />
                      <span>DZIECI vs GRINCH</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6 md:p-8 custom-scrollbar space-y-8">
                {helpTab === 'holiday' ? (
                  <>
                    {/* SECTION 1: DWIE NIEZALEŻNE LINY OD MIKOŁAJA */}
                    <div className="space-y-4">
                      <h3 className="text-xs font-black tracking-[0.3em] text-yellow-400 uppercase flex items-center gap-2">
                        <Gift className="w-4 h-4 text-red-400" /> WYŚCIG PO PREZENTY (6 XII – 6 I)
                      </h3>

                      <div className="bg-black/40 border border-yellow-500/20 p-5 rounded-2xl flex flex-col gap-3">
                        <div className="flex justify-between text-[10px] font-black tracking-wider uppercase">
                          <span className="text-red-400 flex items-center gap-1">
                            🎄 LINA DZIECI (0 → 15 PKT)
                          </span>
                          <span className="text-yellow-300 font-mono">🎅 MIKOŁAJ PO ŚRODKU</span>
                          <span className="text-emerald-400 flex items-center gap-1">
                            💚 LINA GRINCHA (0 → 15 PKT)
                          </span>
                        </div>
                        <div className="relative h-4 bg-white/5 rounded-full overflow-hidden border border-white/10 flex items-center">
                          <div className="w-1/2 h-full flex justify-end bg-black/40">
                            <div className="w-2/3 h-full bg-gradient-to-l from-yellow-400 to-red-600" />
                          </div>
                          <div className="w-1/2 h-full flex justify-start bg-black/40">
                            <div className="w-1/2 h-full bg-gradient-to-r from-lime-400 to-emerald-600" />
                          </div>
                          <div className="absolute left-1/2 top-0 bottom-0 w-1.5 bg-yellow-400 -translate-x-1/2 shadow-[0_0_8px_#facc15]" />
                        </div>
                        <p className="text-[11px] text-text-secondary leading-relaxed">
                          Od <span className="text-yellow-300 font-bold">Świętego Mikołaja</span> po środku biegną <span className="text-white font-bold">dwie niezależne liny</span> – osobna dla Dzieci i osobna dla Grincha! Odgadnięcie słowa wydłuża wyłącznie linę Waszej drużyny (<span className="text-yellow-200 font-bold">długość słowa × 0.5</span>; przeciwnik nie cofa Waszego postępu).
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="bg-red-950/25 border border-red-500/30 p-4 rounded-2xl flex flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-red-600/30 border border-yellow-400/40 flex items-center justify-center text-yellow-300">
                              <Gift className="w-4 h-4" />
                            </div>
                            <h4 className="text-xs font-black text-red-300 uppercase">RZUT PREZENTU + 50% LITER + 10s</h4>
                          </div>
                          <p className="text-[11px] text-text-secondary leading-relaxed">
                            Gdy lina drużyny dobije do <span className="text-white font-bold">15 PKT</span>, wraca na <span className="text-white font-bold">0</span>, a Mikołaj rzuca <span className="text-yellow-300 font-bold">🎁 Prezent</span> na wolne hasło z <span className="text-white font-bold">50% odsłoniętych liter</span> i <span className="text-white font-bold">10s wyłączności</span> (potem otwarty dla obu drużyn)!
                          </p>
                        </div>

                        <div className="bg-emerald-950/25 border border-emerald-500/30 p-4 rounded-2xl flex flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-emerald-600/30 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                              <Lock className="w-4 h-4" />
                            </div>
                            <h4 className="text-xs font-black text-emerald-300 uppercase">BRAK WOLNEGO POLA = NASTĘPNA RUNDA</h4>
                          </div>
                          <p className="text-[11px] text-text-secondary leading-relaxed">
                            Obie drużyny mogą zrespić swoje prezenty jednocześnie! Jeśli zostało tylko 1 wolne pole i szybsza drużyna je zajęła (lub plansza się skończyła), prezent drugiej drużyny <span className="text-yellow-300 font-bold">przechodzi na następną rundę</span> (z 10s i 50% liter), chyba że gra się zakończy.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 2: WIN CONDITION & NO BONUSES */}
                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h3 className="text-xs font-black tracking-[0.3em] text-emerald-400 uppercase flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-yellow-400" /> CEL GRY I ZASADY CZYSTEJ RYWALIZACJI
                      </h3>
                      <div className="grid gap-2">
                        <div className="flex items-center gap-4 bg-yellow-400/5 border border-yellow-400/20 p-4 rounded-2xl">
                          <div className="w-12 h-12 bg-gradient-to-br from-red-600 to-yellow-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(250,204,21,0.3)] shrink-0">
                            <Gift className="w-6 h-6 text-white" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-yellow-300 uppercase">PIERWSZA DRUŻYNA DO 10 PREZENTÓW WYGRYWA!</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              Odgadnięcie słowa z aktywnym Prezentem daje <span className="text-white font-bold">+1 Prezent</span> dla drużyny rozwiązującej. Gdy <span className="text-red-400 font-bold">Dzieci</span> zbiorą 10 – ratują Święta! Gdy <span className="text-emerald-400 font-bold">Grinch</span> zbierze 10 – przejmuje Święta!
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 bg-stone-900/70 border border-stone-500/40 p-4 rounded-2xl">
                          <div className="w-12 h-12 bg-stone-800 border border-stone-500/50 rounded-xl flex items-center justify-center shrink-0 text-xl">
                            🪨
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-stone-200 uppercase">WĘGIEL (1 RAZ NA RUNDĘ)</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              W każdej rundzie na jednym nieodkrytym słowie pojawia się <span className="text-stone-200 font-bold">🪨 Węgiel</span>. Jego odgadnięcie <span className="text-red-400 font-bold">odbiera z Waszej liny</span> punkty równe długości słowa (jeśli lina ma <span className="text-white font-bold">0 PKT</span>, nic nie tracicie). Gdy na planszy zostanie samo pole Węgla, nowy Prezent przechodzi na następną rundę!
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 bg-cyan-950/35 border border-cyan-400/35 p-4 rounded-2xl">
                          <div className="w-12 h-12 bg-cyan-900/60 border border-cyan-400/50 rounded-xl flex items-center justify-center shrink-0 text-xl">
                            ❄️
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-cyan-300 uppercase">PŁATKI ŚNIEGU, ŚNIEŻKI I !snow (OD 2. RUNDY)</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              Na dowolnych nieodkrytych polach (także na Prezentach i Węglu) losowo spadają <span className="text-cyan-200 font-bold">❄️ Płatki Śniegu</span> (zwykle 1, czasem 2), które po losowym czasie topnieją. Zebranie <span className="text-white font-bold">4 Płatków</span> tworzy <span className="text-white font-bold">⚪ Śnieżkę</span>! Od <span className="text-yellow-300 font-bold">2. rundy</span> MVP drużyny z poprzedniej rundy może użyć <span className="text-cyan-300 font-mono font-bold">!snow</span>, by zamrozić najdłuższe słowo na całą rundę (jeśli jest już odgadnięte, pojawia się komunikat nad czatem).
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 bg-white/5 border border-white/10 p-4 rounded-2xl">
                          <div className="w-12 h-12 bg-emerald-900/60 border border-emerald-500/30 rounded-xl flex items-center justify-center shrink-0">
                            <ShieldCheck className="w-6 h-6 text-emerald-300" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-white uppercase">BRAK KLASYCZNYCH BONUSÓW I KAR</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              Poza Węglem i Śnieżką MVP w trybie świątecznym nie występują klasyczne bonusy specjalne, kary (Mrok, Szron, Pułapki, Fałszywe/Ukryte litery), Adrenalina ani Combo Streak. Liczy się wyłącznie szybkość i współpraca drużyny!
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 3: TWITCH COMMANDS */}
                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h3 className="text-xs font-black tracking-[0.3em] text-white uppercase flex items-center gap-2">
                        <FaTwitch className="w-4 h-4 text-purple-400" /> KOMENDY NA CZACIE TWITCH
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="bg-white/5 border border-white/10 p-3 rounded-xl flex items-center justify-between gap-2">
                          <code className="text-xs font-mono font-black text-yellow-400 bg-black/40 px-2 py-1 rounded">!join</code>
                          <span className="text-[10px] text-text-secondary uppercase font-bold text-right">Dołącz do meczu</span>
                        </div>
                        <div className="bg-white/5 border border-white/10 p-3 rounded-xl flex items-center justify-between gap-2">
                          <code className="text-xs font-mono font-black text-red-400 bg-black/40 px-2 py-1 rounded">!leave</code>
                          <span className="text-[10px] text-text-secondary uppercase font-bold text-right">Opuść poczekalnię</span>
                        </div>
                        <div className="bg-cyan-950/40 border border-cyan-400/30 p-3 rounded-xl flex items-center justify-between gap-2">
                          <code className="text-xs font-mono font-black text-cyan-300 bg-black/40 px-2 py-1 rounded">!snow</code>
                          <span className="text-[10px] text-cyan-200 uppercase font-bold text-right">MVP zamraża najdłuższe</span>
                        </div>
                      </div>
                    </div>
                  </>
                ) : helpTab === 'teams' ? (
                  <>
                    {/* SECTION 1: TUG OF WAR MECHANIC */}
                    <div className="space-y-4">
                      <h3 className="text-xs font-black tracking-[0.3em] text-cyan-400 uppercase flex items-center gap-2">
                        <Swords className="w-4 h-4 text-yellow-400" /> PRZECIĄGANIE LINY (TUG OF WAR)
                      </h3>

                      {/* Visual Rope Gauge Representation */}
                      <div className="bg-black/40 border border-white/10 p-5 rounded-2xl flex flex-col gap-3">
                        <div className="flex justify-between text-[10px] font-black tracking-wider uppercase">
                          <span className="text-blue-400 flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" /> 0% BAZA NIEBIESKICH (K.O.)
                          </span>
                          <span className="text-text-secondary font-mono">50% ŚRODEK</span>
                          <span className="text-red-400 flex items-center gap-1">
                            100% BAZA CZERWONYCH (K.O.) <Flame className="w-3.5 h-3.5" />
                          </span>
                        </div>
                        <div className="relative h-4 bg-white/5 rounded-full overflow-hidden border border-white/10 flex items-center">
                          <div className="w-1/2 h-full bg-blue-600/40" />
                          <div className="w-1/2 h-full bg-red-600/40" />
                          <div className="absolute left-1/2 top-0 bottom-0 w-1.5 bg-yellow-400 -translate-x-1/2 shadow-[0_0_8px_#facc15]" />
                        </div>
                        <p className="text-[11px] text-text-secondary leading-relaxed">
                          Lina na starcie meczu znajduje się na pozycji <span className="text-white font-bold">50%</span>. Gracze <span className="text-blue-400 font-bold">Drużyny Niebieskiej</span> przeciągają ją w lewo (do 0%), a gracze <span className="text-red-400 font-bold">Drużyny Czerwonej</span> w prawo (do 100%).
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="bg-blue-950/20 border border-blue-500/20 p-4 rounded-2xl flex flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-blue-600/30 border border-blue-500/30 flex items-center justify-center text-blue-400">
                              <ShieldCheck className="w-4 h-4" />
                            </div>
                            <h4 className="text-xs font-black text-blue-400 uppercase">NATYCHMIASTOWE K.O.</h4>
                          </div>
                          <p className="text-[11px] text-text-secondary leading-relaxed">
                            Gdy lina osiągnie <span className="text-white font-bold">0%</span> (dla Niebieskich) lub <span className="text-white font-bold">100%</span> (dla Czerwonych), mecz kończy się natychmiastowym zwycięstwem przez K.O.!
                          </p>
                        </div>
                        <div className="bg-red-950/20 border border-red-500/20 p-4 rounded-2xl flex flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-red-600/30 border border-red-500/30 flex items-center justify-center text-red-400">
                              <Timer className="w-4 h-4" />
                            </div>
                            <h4 className="text-xs font-black text-red-400 uppercase">KONIEC CZASU (60S)</h4>
                          </div>
                          <p className="text-[11px] text-text-secondary leading-relaxed">
                            Jeżeli upłynie czas rundy, wygrywa drużyna, która przeciągnęła linę na swoją połowę (&lt;50% Niebiescy, &gt;50% Czerwoni).
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 2: WORD LENGTH & COMBO STREAK */}
                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h3 className="text-xs font-black tracking-[0.3em] text-yellow-400 uppercase flex items-center gap-2">
                        <Flame className="w-4 h-4 text-orange-400" /> SIŁA PRZECIĄGANIA I PŁONĄCE SERIE
                      </h3>
                      <div className="grid gap-2">
                        <div className="flex items-center gap-4 bg-yellow-400/5 border border-yellow-400/10 p-4 rounded-2xl">
                          <div className="w-12 h-12 bg-yellow-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(234,179,8,0.3)] shrink-0">
                            <Trophy className="w-6 h-6 text-white" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-yellow-400 uppercase">DŁUGOŚĆ SŁOWA = SIŁA CIĄGNIĘCIA</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              Każda litera ma znaczenie! Słowo <span className="text-white font-bold">3-literowe przesuwa linę o 3 punkty siły</span>, a słowo <span className="text-white font-bold">6-literowe aż o 6 punktów siły</span>. Odgadywanie dłuższych słów pozwala na potężny zryw!
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 bg-orange-400/5 border border-orange-400/10 p-4 rounded-2xl">
                          <div className="w-12 h-12 bg-orange-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(249,115,22,0.3)] shrink-0">
                            <Flame className="w-6 h-6 text-white" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 mb-0.5">
                              <h4 className="text-sm font-black text-orange-400 uppercase">PŁONĄCA SERIA (COMBO STREAK 🔥)</h4>
                              <span className="text-[9px] bg-orange-500/20 text-orange-300 border border-orange-500/40 px-2 py-0.5 rounded-full font-bold uppercase">OPCJA HOSTA • DOMYŚLNIE WYŁ</span>
                            </div>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              Opcjonalny modyfikator włączany przez Hosta w poczekalni. Gdy ta sama drużyna odgadnie 2 lub więcej haseł z rzędu bez przerwania przez przeciwników, litery słowa zyskują zbalansowany mnożnik siły: <span className="text-white font-bold">Łagodny (+15% / +25% / max +35%)</span>, <span className="text-white font-bold">Średni (+20% / +35% / max +50%)</span> lub <span className="text-white font-bold">Mocny (+25% / +45% / max +65%)</span>. Stałe bonusy (+5 za hasło główne, +5 za złoto, +10 za adrenalinę) dodają się czysto, zapobiegając błyskawicznym wygranym.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 bg-purple-400/5 border border-purple-400/10 p-4 rounded-2xl">
                          <div className="w-12 h-12 bg-purple-600 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(147,51,234,0.3)] shrink-0">
                            <Crown className="w-6 h-6 text-yellow-300" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-purple-400 uppercase">HASŁO GŁÓWNE (MASTER WORD)</h4>
                            <p className="text-[11px] text-text-secondary leading-relaxed">
                              Najdłuższe hasło planszy daje <span className="text-white font-bold">potężne pchnięcie liny</span> dla drużyny, która je rozszyfruje, oraz prestiżowy punkt mistrzowski.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* SECTION: ADRENALINA - BONUS OSTATNIEJ SZANSY */}
                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h3 className="text-xs font-black tracking-[0.3em] text-yellow-300 uppercase flex items-center gap-2">
                        <Zap className="w-4 h-4 text-yellow-300 fill-yellow-300" /> BONUS RATUNKOWY: ADRENALINA (POWRÓT Z KRAWĘDZI K.O.)
                      </h3>
                      <div className="bg-gradient-to-r from-blue-950/40 via-yellow-950/20 to-red-950/40 border-2 border-yellow-500/40 p-5 rounded-2xl flex flex-col gap-3 shadow-[0_0_20px_rgba(234,179,8,0.15)]">
                        <div className="flex items-center gap-3">
                          <div className="p-2.5 bg-yellow-400/20 text-yellow-300 rounded-xl border border-yellow-400/40 shrink-0">
                            <Zap className="w-6 h-6 text-yellow-300 fill-yellow-300 animate-pulse" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-yellow-400 uppercase tracking-wider">
                              SZANSA NA WIDOWISKOWE ODBICIE PRZY KRAWĘDZI K.O.!
                            </h4>
                            <p className="text-[10px] text-white/50 uppercase tracking-widest">
                              Koło ratunkowe hosta • Aktywne przy &lt;15% siły • Konfigurowalny limit użyć
                            </p>
                          </div>
                        </div>
                        <div className="space-y-2 text-[11px] text-text-secondary leading-relaxed">
                          <p>
                            Gdy jedna z drużyn jest na skraju porażki i ma <span className="text-yellow-400 font-bold">mniej niż 15% siły liny</span>, na planszy może aktywować się ratunkowe <span className="text-white font-bold">Pole Adrenaliny</span>!
                          </p>
                          <ul className="list-disc list-inside space-y-1.5 pl-1 text-white/80">
                            <li>
                              <span className="text-white font-bold">Limit użyć na mecz (Domyślnie 1x na grę):</span> Każda drużyna ma swój limit skutecznych użyć ratunku (domyślnie <span className="text-yellow-300 font-bold">1 raz na cały mecz</span>). Gdy drużyna trafi słowo Adrenaliny i odbije linę, jej limit zostaje zużyty i ratunek dla niej już się nie pojawi.
                            </li>
                            <li>
                              <span className="text-white font-bold">Dopóki nie trafione – szansa trwa:</span> Jeśli zagrożona drużyna nie skorzysta z ratunku (np. trafi inne słowo powodujące zniknięcie pola w tej turze lub rywale je przechwycą), limit <span className="text-green-400 font-bold">NIE zostaje zużyty</span> – Adrenalina pojawi się ponownie przy kolejnym spadku poniżej 15%!
                            </li>
                            <li>
                              <span className="text-white font-bold">Opcje Hosta w Lobby:</span> Streamer może włączyć/wyłączyć Adrenalinę oraz ustawić limit klikając w przycisk limitu: <span className="text-yellow-300 font-bold">1x NA MECZ</span>, <span className="text-yellow-300 font-bold">2x NA MECZ</span> lub <span className="text-yellow-300 font-bold">BEZ LIMITU (ZAWSZE)</span>.
                            </li>
                            <li>
                              <span className="text-white font-bold">Aktywne TYLKO przy &lt;15%:</span> Bonus pojawia się wyłącznie wtedy, gdy stan liny spadnie poniżej 15%. Jeśli drużyna odbije i osiągnie 15% lub więcej, pole Adrenaliny natychmiast znika!
                            </li>
                            <li>
                              <span className="text-white font-bold">Pozostaje aktywna dopóki lina ma &lt;15%:</span> Trafienie innego słowa nie usuwa pola Adrenaliny, jeśli po przesunięciu liny drużyna nadal znajduje się poniżej 15% (np. z 5% przesunęła się na 12%). Pole znika dopiero w momencie, gdy drużyna skutecznie przekroczy próg 15% siły lub trafi wskazany ratunek.
                            </li>
                            <li>
                              <span className="text-white font-bold">Miganie w barwach drużyny i znaczek ⚡:</span> Pole ratunkowe pulsuje neonową <span className="text-blue-400 font-bold">niebieską</span> lub <span className="text-red-400 font-bold">czerwoną obramówką</span> ze świecącym symbolem błyskawicy <span className="text-yellow-300 font-bold">⚡ ADRENALINA +10</span>.
                            </li>
                            <li>
                              <span className="text-white font-bold">Potężny bonus odbicia (+10 PKT):</span> Trafienie wskazanego słowa przez zagrożoną drużynę dodaje <span className="text-green-400 font-bold">+10 dodatkowych punktów siły</span>, odrzucając linę daleko od strefy K.O.!
                            </li>
                            <li>
                              <span className="text-white font-bold">Przechwycenie przez rywali:</span> Drużyna przeciwna może odgadnąć to hasło, neutralizując ratunek wroga bez zużywania limitu zagrożonej drużyny.
                            </li>
                          </ul>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 3: MVP DRUŻYNY */}
                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h3 className="text-xs font-black tracking-[0.3em] text-cyan-400 uppercase flex items-center gap-2">
                        <Swords className="w-4 h-4 text-cyan-400" /> SYSTEM MVP DRUŻYNY
                      </h3>
                      <div className="bg-gradient-to-r from-blue-950/30 via-purple-950/20 to-red-950/30 border border-white/10 p-5 rounded-2xl flex flex-col gap-3">
                        <div className="flex items-center gap-3">
                          <div className="p-2.5 bg-yellow-400/20 text-yellow-300 rounded-xl border border-yellow-400/30">
                            <Crown className="w-5 h-5" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-white uppercase tracking-wider">
                              +1 PUNKT MVP DLA LIDERÓW NIEBIESKICH I CZERWONYCH
                            </h4>
                            <p className="text-[10px] text-text-secondary uppercase tracking-widest">
                              Przyznawane automatycznie po zakończeniu każdego meczu
                            </p>
                          </div>
                        </div>
                        <p className="text-[11px] text-text-secondary leading-relaxed">
                          Po zakończeniu każdego meczu wyłaniany jest najlepszy gracz z <span className="text-blue-400 font-bold">Drużyny Niebieskiej</span> oraz z <span className="text-red-400 font-bold">Drużyny Czerwonej</span>. Oboje otrzymują <span className="text-white font-bold">+1 punkt MVP</span> do globalnego rankingu w zakładce <span className="text-yellow-400 font-bold">STATYSTYKI &gt; MVP DRUŻYNY</span>.
                        </p>
                      </div>
                    </div>

                    {/* SECTION 4: TWITCH CHAT COMMANDS */}
                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h3 className="text-xs font-black tracking-[0.3em] text-white uppercase flex items-center gap-2">
                        <FaTwitch className="w-4 h-4 text-purple-400" /> KOMENDY NA CZACIE TWITCH
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="bg-white/5 border border-white/10 p-3 rounded-xl flex items-center justify-between">
                          <code className="text-xs font-mono font-black text-yellow-400 bg-black/40 px-2 py-1 rounded">!join / !dolacz</code>
                          <span className="text-[10px] text-text-secondary uppercase font-bold">Zapisz się do meczu</span>
                        </div>
                        <div className="bg-white/5 border border-white/10 p-3 rounded-xl flex items-center justify-between">
                          <code className="text-xs font-mono font-black text-red-400 bg-black/40 px-2 py-1 rounded">!leave</code>
                          <span className="text-[10px] text-text-secondary uppercase font-bold">Opuść poczekalnię</span>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-4">
                      <h3 className="text-xs font-black tracking-[0.3em] text-cyan-400 uppercase flex items-center gap-2">
                        <Sparkles className="w-4 h-4" /> BONUSY SPECJALNE
                      </h3>
                      <div className="grid gap-2">
                         <div className="flex items-center gap-4 bg-cyan-400/5 border border-cyan-400/10 p-4 rounded-2xl">
                            <div className="w-12 h-12 bg-cyan-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.3)] shrink-0">
                              <ShieldCheck className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-cyan-400 uppercase">TARCZA OCHRONNA</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Automatycznie <span className="text-white font-bold">BLOKUJE NASTĘPNY NEGATYWNY EFEKT</span> (sztorm, mrok, pułapka, paraliż) lub blokadę lidera. Można posiadać <span className="text-white font-bold">max 3 tarcze</span> jednocześnie.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-yellow-400/5 border border-yellow-400/10 p-4 rounded-2xl">
                            <div className="w-12 h-12 bg-yellow-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(234,179,8,0.3)] shrink-0">
                              <Trophy className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-yellow-500 uppercase">ZŁOTE SŁOWO</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Daje bonus <span className="text-white font-bold">+10 PUNKTÓW</span> do podstawowej długości słowa.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-blue-400/5 border border-blue-400/10 p-4 rounded-2xl">
                            <div className="w-12 h-12 bg-blue-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(59,130,246,0.3)] shrink-0">
                              <Timer className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-blue-400 uppercase">MROŹNE SŁOWO</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed"><span className="text-white font-bold">ZAMRAŻA CZAS</span> na 10 sekund, pozwalając czatowi na spokojne odgadywanie haseł.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-green-400/5 border border-green-400/10 p-4 rounded-2xl">
                            <div className="w-12 h-12 bg-green-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(34,197,94,0.3)] shrink-0">
                              <Clock className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-green-500 uppercase">DODATKOWY CZAS</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Natychmiast dodaje <span className="text-white font-bold">+15 SEKUND</span> do licznika rundy.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-cyan-400/5 border border-cyan-400/10 p-4 rounded-2xl">
                            <div className="w-12 h-12 bg-cyan-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.3)] shrink-0">
                              <Search className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-cyan-400 uppercase">SKANER LITER</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Automatycznie odkrywa <span className="text-white font-bold">PIERWSZĄ LITERĘ</span> w połowie nieodkrytych słów.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-purple-400/5 border border-purple-400/10 p-4 rounded-2xl">
                            <div className="w-12 h-12 bg-purple-600 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(168,85,247,0.3)] shrink-0">
                              <Bug className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                 <h4 className="text-sm font-black text-purple-400 uppercase">PASOŻYT</h4>
                                 <span className="text-[8px] font-black bg-purple-500/20 text-purple-400 px-1.5 py-0.5 rounded border border-purple-500/20 uppercase tracking-tighter shrink-0">OD 30. POZIOMU</span>
                               </div>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Przez 10 sekund otrzymujesz <span className="text-white font-bold">50% PUNKTÓW</span> za każde słowo odgadnięte przez wybranego losowo przeciwnika!</p>
                            </div>
                         </div>
                      </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black tracking-[0.3em] text-orange-500 uppercase flex items-center gap-2">
                          <Skull className="w-4 h-4" /> ZAGROŻENIA RUNDY
                        </h3>
                        <span className="text-[9px] font-black bg-orange-500/10 text-orange-500 px-2 py-0.5 rounded border border-orange-500/20 uppercase tracking-tighter">OD 30. POZIOMU</span>
                      </div>
                      <div className="grid gap-2">
                         <div className="flex items-center gap-4 bg-orange-400/5 border border-orange-400/10 p-4 rounded-2xl opacity-80">
                            <div className="w-12 h-12 bg-orange-500 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(249,115,22,0.3)] shrink-0">
                              <Wind className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-orange-500 uppercase">SZTORM</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Natychmiast <span className="text-white font-bold">PRZETASOWUJE</span> wszystkie litery na dolnej belce. Potrafi także zmienić fałszywą oraz ukrytą literkę!</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-purple-400/5 border border-purple-400/10 p-4 rounded-2xl opacity-80">
                            <div className="w-12 h-12 bg-purple-600 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(147,51,234,0.3)] shrink-0">
                              <Ghost className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-purple-400 uppercase">MROK</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed"><span className="text-white font-bold">ROZMYWA TABLICĘ</span> na 7 sekund, czyniąc litery i hasła niemal niewidocznymi.</p>
                            </div>
                         </div>
                          <div className="flex items-center gap-4 bg-red-400/5 border border-red-400/10 p-4 rounded-2xl opacity-80">
                            <div className="w-12 h-12 bg-red-600 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(220,38,38,0.3)] shrink-0">
                              <UserMinus className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                 <h4 className="text-sm font-black text-red-500 uppercase">BLOKADA LIDERA</h4>
                                 <span className="text-[8px] font-black bg-red-500/20 text-red-400 px-1.5 py-0.5 rounded border border-red-500/20 uppercase tracking-tighter shrink-0">OD 25. POZIOMU</span>
                               </div>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Jeśli inny gracz je trafi: <span className="text-white font-bold">BLOKUJE LIDERA</span> na 15s. Jeśli Lider je trafi: zyskuje <span className="text-green-400 font-bold">+30 PKT</span>.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-blue-400/5 border border-blue-400/10 p-4 rounded-2xl opacity-80">
                            <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(37,99,235,0.3)] shrink-0">
                              <Snowflake className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                 <h4 className="text-sm font-black text-blue-400 uppercase">SZRON</h4>
                                 <span className="text-[8px] font-black bg-blue-500/20 text-blue-400 px-1.5 py-0.5 rounded border border-blue-500/20 uppercase tracking-tighter shrink-0">OD 35. POZIOMU</span>
                               </div>
                              <p className="text-[11px] text-text-secondary leading-relaxed"><span className="text-white font-bold">ZAMRAŻA</span> losowe nieodkryte hasło na 10 sekund. W tym czasie nie można go odgadnąć!</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-neutral-400/5 border border-neutral-400/10 p-4 rounded-2xl opacity-80">
                            <div className="w-12 h-12 bg-neutral-700 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(0,0,0,0.3)] shrink-0 border border-red-500/30">
                              <Skull className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-neutral-400 uppercase">PUŁAPKA</h4>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Zabiera rundzie <span className="text-white font-bold">-10 SEKUND</span> cennego czasu.</p>
                            </div>
                         </div>
                         <div className="flex items-center gap-4 bg-red-900/10 border border-red-500/20 p-4 rounded-2xl opacity-80">
                            <div className="w-12 h-12 bg-red-600 rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(220,38,38,0.3)] shrink-0">
                              <Skull className="w-6 h-6 text-white" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                 <h4 className="text-sm font-black text-red-500 uppercase">PARALIŻ</h4>
                                 <span className="text-[8px] font-black bg-red-500/20 text-red-400 px-1.5 py-0.5 rounded border border-red-500/20 uppercase tracking-tighter shrink-0">OD 25. POZIOMU</span>
                              </div>
                              <p className="text-[11px] text-text-secondary leading-relaxed">Gracz, który odkryje to słowo, zostaje <span className="text-white font-bold">ZABLOKOWANY NA 15 SEKUND</span>. Tarcza chroni przed tym efektem.</p>
                            </div>
                         </div>
                      </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black tracking-[0.3em] text-white uppercase flex items-center gap-2">
                          <HelpCircle className="w-4 h-4" /> BONUS NIESPODZIANKA
                        </h3>
                        <span className="text-[9px] font-black bg-white/10 text-white px-2 py-0.5 rounded border border-white/20 uppercase tracking-tighter">OD 15. POZIOMU</span>
                      </div>
                      <div className="bg-white/5 border border-white/10 p-5 rounded-2xl flex items-center gap-4">
                        <div className="w-12 h-12 bg-white rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(255,255,255,0.2)] shrink-0 animate-bounce">
                          <HelpCircle className="w-6 h-6 text-bg-main" />
                        </div>
                        <p className="text-[11px] text-text-secondary leading-relaxed">
                          Nigdy nie wiesz co trafisz! Może to być <span className="text-green-400 font-bold">LEGENDARNY BONUS</span> lub <span className="text-accent-red font-bold">KRYTYCZNE ZAGROŻENIE</span>. Losuje jeden z dostępnych efektów w grze.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-white/5">
                      <h3 className="text-xs font-black tracking-[0.3em] text-accent-red uppercase flex items-center gap-2">
                         <ShieldCheck className="w-4 h-4" /> ELEMENTY ROZGRYWKI
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="bg-white/5 border border-white/5 p-5 rounded-2xl">
                          <div className="flex items-center gap-2 mb-2">
                            <Trash2 className="w-4 h-4 text-accent-red" />
                            <h4 className="text-[11px] font-black text-white uppercase italic">FAŁSZYWE LITERY</h4>
                          </div>
                          <p className="text-[10px] text-text-secondary leading-relaxed">Na belce z literami mogą znajdować się "zmyłki" - litery, które nie pasują do żadnego słowa w rundzie.</p>
                        </div>
                        <div className="bg-white/5 border border-white/5 p-5 rounded-2xl">
                          <div className="flex items-center gap-2 mb-2">
                            <Eye className="w-4 h-4 text-purple-400" />
                            <h4 className="text-[11px] font-black text-white uppercase italic">UKRYTE LITERY</h4>
                          </div>
                          <p className="text-[10px] text-text-secondary leading-relaxed">Od 16. poziomu niektóre wymagane litery mogą być całkowicie ukryte pod znakiem zapytania (?).</p>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="p-6 md:p-8 bg-white/5 border-t border-white/5">
                 <button 
                   onClick={() => setShowHelp(false)}
                   className="w-full bg-accent-red hover:bg-red-700 text-white py-4 rounded-xl font-black tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95 cursor-pointer"
                 >
                   ROZUMIEM, GRAMY!
                 </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Debug Panel */}
      <AnimatePresence>
        {showDebug && (
          <motion.div 
            initial={{ opacity: 0, x: 300 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 300 }}
            className="fixed right-4 bottom-4 w-96 max-h-[80vh] bg-bg-card border border-white/10 rounded-2xl shadow-2xl z-[200] flex flex-col overflow-hidden backdrop-blur-xl"
          >
            <div className="p-4 bg-accent-red flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-white" />
                <span className="text-xs font-black tracking-widest text-white uppercase italic">DEBUG PANEL</span>
              </div>
              <div className="flex gap-2">
                <div className="px-2 py-0.5 bg-yellow-500/20 rounded border border-yellow-500/30 text-yellow-500 font-mono text-[9px] font-black flex items-center gap-2">
                  HASŁO: {currentLevel.masterWord}
                </div>
                <button 
                  onClick={() => {
                    const testWord = possibleAnswers[0] || 'DEBUG';
                    addDebugLog("Testing Idempotency (Guess)", { word: testWord });
                    const simulate = () => {
                        const guess = testWord.toUpperCase();
                        const userKey = "debug_user";
                        if (processedWordsInRoundRef.current.has(guess)) return;
                        processedWordsInRoundRef.current.add(guess);
                        setGlobalStats(prev => ({
                          ...prev,
                          [userKey]: {
                              ...(prev[userKey] || { 
                                displayName: 'DebugUser', 
                                points: 0, 
                                wins: 0, 
                                roundWins: 0, 
                                gameWins: 0, 
                                masterWordWins: 0, 
                                currentStreak: 0, 
                                maxStreak: 0,
                                maxLevelReached: 0,
                                totalShields: 0,
                                teamMvp: 0,
                                blueTeamMvp: 0,
                                redTeamMvp: 0
                              }),
                              points: (prev[userKey]?.points || 0) + guess.length
                          }
                        }));
                    };
                    simulate();
                    simulate(); 
                  }}
                  className="text-[9px] font-bold text-blue-400 hover:text-blue-300"
                >
                  TEST GUESS
                </button>
                <button onClick={() => setDebugLogs([])} className="text-[9px] font-bold hover:text-accent-red text-white">CLEAR</button>
              </div>
            </div>
            <div className="overflow-y-auto p-2 space-y-2 custom-scrollbar flex-1 bg-neutral-900/50">
              {debugLogs.map(log => (
                <div key={log.id} className="text-[9px] border-b border-white/5 pb-2 last:border-0">
                  <div className="flex justify-between text-white/30 mb-0.5">
                    <span className="font-mono">{log.time}</span>
                    <span className="font-black text-accent-red tracking-widest uppercase">{log.event}</span>
                  </div>
                  <pre className="text-[8px] text-white/70 overflow-x-auto bg-black/30 p-1 rounded font-mono">
                    {JSON.stringify(log.data, null, 2)}
                  </pre>
                </div>
              ))}
              {debugLogs.length === 0 && <div className="py-20 text-center text-white/20 text-[9px] font-bold italic">WAITING FOR EVENTS...</div>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Compact Game Menu Top Right */}
      {(gameState === 'playing' || gameState === 'countdown' || gameState === 'roundSummary') && (
        <div className="fixed top-3 right-3 md:top-5 md:right-5 z-50">
          <button
            type="button"
            onClick={() => setShowGameMenu(prev => !prev)}
            aria-label="Otwórz menu gry"
            aria-expanded={showGameMenu}
            title="Menu gry"
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-bg-card/95 border border-border-color text-text-secondary hover:text-white hover:bg-neutral-800 shadow-xl backdrop-blur-sm transition-all active:scale-95"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          <AnimatePresence>
            {showGameMenu && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                className="absolute right-0 top-12 w-52 p-1.5 rounded-xl bg-[#1c1c21] border border-white/10 shadow-2xl backdrop-blur-xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setHelpTab(gameMode === 'teams' ? 'teams' : gameMode === 'holiday' ? 'holiday' : 'solo');
                    setShowHelp(true);
                    setShowGameMenu(false);
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-bold text-text-secondary hover:text-white hover:bg-cyan-600/20 transition-colors"
                >
                  <Info className="w-4 h-4 text-cyan-400" />
                  {gameMode === 'teams' ? 'Instrukcja drużyny' : gameMode === 'holiday' ? 'Instrukcja świąteczna' : 'Instrukcja gry'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSettings(true);
                    setShowGameMenu(false);
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-bold text-text-secondary hover:text-white hover:bg-purple-600/20 transition-colors"
                >
                  <Settings className="w-4 h-4 text-purple-400" />
                  Opcje
                </button>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setShowGameMenu(false);
                    exitToLobby();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-bold text-red-400 hover:text-white hover:bg-red-600/80 transition-colors"
                >
                  <X className="w-4 h-4" />
                  Wyjdź z gry
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Update Modal */}
      <AnimatePresence>
        {showUpdateModal && updateStatus && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-black/90 backdrop-blur-xl flex items-center justify-center p-6"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 30, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, y: 30, opacity: 0 }}
              className="bg-bg-card border border-white/10 rounded-[2.5rem] max-w-md w-full overflow-hidden shadow-2xl flex flex-col"
            >
              <div className="p-8 bg-linear-to-b from-blue-600/20 to-transparent border-b border-white/5 flex flex-col items-center text-center">
                <div className="w-20 h-20 bg-blue-600 rounded-3xl flex items-center justify-center shadow-[0_0_30px_rgba(37,99,235,0.4)] mb-6 rotate-3">
                  <Download className="w-10 h-10 text-white" />
                </div>
                <h2 className="text-3xl font-black italic tracking-tighter text-white uppercase mb-1">AKTUALIZACJA</h2>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black tracking-widest text-blue-400 uppercase">DOSTĘPNA WERSJA {updateStatus.version}</span>
                  {updateStatus.date && <span className="text-[10px] font-bold text-white/30 uppercase">({new Date(updateStatus.date).toLocaleDateString()})</span>}
                </div>
              </div>

              <div className="p-8 flex-1 overflow-y-auto custom-scrollbar max-h-64">
                <div className="flex items-center gap-2 mb-4">
                  <Info className="w-4 h-4 text-white/40" />
                  <span className="text-[10px] font-black text-white/40 uppercase tracking-widest">CO NOWEGO:</span>
                </div>
                <p className="text-sm text-text-secondary leading-relaxed font-medium bg-white/5 p-4 rounded-xl border border-white/5 italic whitespace-pre-wrap">
                  {updateStatus.body || "Wersja stabilna z poprawkami wydajności i nowymi funkcjami."}
                </p>
                {updateError && (
                  <div className="mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-2 text-red-500 text-[10px] font-bold uppercase tracking-wider">
                    <AlertCircle className="w-4 h-4" />
                    {updateError}
                  </div>
                )}
              </div>

              <div className="p-8 space-y-4">
                {isDownloading ? (
                  <div className="space-y-4">
                    <div className="flex justify-between items-end">
                      <span className="text-[10px] font-black text-blue-400 uppercase tracking-widest flex items-center gap-2">
                        <RefreshCw className="w-3 h-3 animate-spin" /> POBIERANIE...
                      </span>
                      <span className="text-2xl font-black font-mono text-white">{downloadProgress}%</span>
                    </div>
                    <div className="w-full h-3 bg-white/5 rounded-full overflow-hidden border border-white/10 p-0.5">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: `${downloadProgress}%` }}
                        className="h-full bg-blue-400 rounded-full shadow-[0_0_15px_rgba(59,130,246,0.5)]"
                      />
                    </div>
                    <p className="text-[9px] text-center text-text-secondary font-bold uppercase opacity-50">APLIKACJA URUCHOMI SIĘ PONOWNIE AUTOMATYCZNIE</p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <button 
                      onClick={handleUpdate}
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white py-5 rounded-2xl font-black tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95 flex items-center justify-center gap-3"
                    >
                      <Download className="w-5 h-5" />
                      AKTUALIZUJ TERAZ
                    </button>
                    <button 
                      onClick={() => setShowUpdateModal(false)}
                      className="w-full bg-white/5 hover:bg-white/10 text-white/50 py-4 rounded-2xl font-black text-[10px] tracking-widest uppercase transition-all border border-white/5"
                    >
                      MOŻE PÓŹNIEJ
                    </button>
                    <div className="flex items-center justify-center gap-2 opacity-30 mt-2">
                      <AlertTriangle className="w-3 h-3" />
                      <span className="text-[8px] font-black uppercase tracking-tighter">ZALECANE DLA NAJLEPSZEJ WYDAJNOŚCI</span>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Developer Debug Panel */}
      {isDevAuthorized && (
        <div className="fixed bottom-4 left-4 z-[9999] flex flex-col items-start gap-2">
          <button 
            onClick={() => setShowDevPanel(!showDevPanel)}
            className="bg-neutral-800 hover:bg-neutral-700 text-white p-2 rounded-full shadow-lg border border-white/10 transition-all active:scale-95 cursor-pointer"
            title="Developer Tools"
          >
            <Settings className={`w-5 h-5 ${showDevPanel ? 'rotate-90' : ''}`} />
          </button>

          <AnimatePresence>
            {showDevPanel && (
              <motion.div 
                initial={{ opacity: 0, y: 20, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 20, scale: 0.9 }}
                className="bg-neutral-900 border border-white/20 p-4 rounded-2xl shadow-2xl w-64 space-y-3 backdrop-blur-xl"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-2 mb-2">
                  <span className="text-[10px] font-black tracking-widest text-white/50 uppercase">DEV TOOLS</span>
                  <span className="text-[9px] font-mono text-white/30 uppercase">v{appVersion}</span>
                </div>

                <div className="space-y-2">
                  {/* Playing mode specific tools */}
                  {gameState === 'playing' && (
                    <>
                      <div className="flex flex-col gap-1">
                        <span className="text-[8px] font-bold text-white/40 uppercase">Master Word</span>
                        <div className="bg-black/50 px-2 py-1 rounded text-xs font-mono text-yellow-500 flex justify-between items-center group overflow-hidden">
                          <span className="whitespace-nowrap overflow-hidden text-ellipsis">{currentLevel.masterWord}</span>
                          <span className="text-[8px] text-white/20 group-hover:text-white/40 shrink-0 ml-2">{gameMode === 'teams' || gameMode === 'holiday' ? `RUNDA ${teamRound}` : `LEVEL ${levelIndex + 1}`}</span>
                        </div>
                      </div>

                      {gameMode === 'solo' && (
                        <div className="flex flex-col gap-1">
                          <span className="text-[8px] font-bold text-white/40 uppercase">Jump to Level</span>
                          <div className="flex gap-2">
                            <input 
                              type="number" 
                              min="1"
                              placeholder="Lvl"
                              className="w-full bg-black/50 px-2 py-1 rounded text-xs font-mono text-white border border-white/10"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const val = parseInt((e.target as HTMLInputElement).value);
                                  if (!isNaN(val)) {
                                    const targetIdx = val - 1;
                                    setLevelIndex(targetIdx);
                                    setFoundWords([]);
                                    (e.target as HTMLInputElement).value = '';
                                    showFeedback(`Skoczono do poziomu ${val}!`, "success");
                                  }
                                }
                              }}
                            />
                          </div>
                        </div>
                      )}

                      <button 
                        onClick={() => {
                          const unplayed = possibleAnswers.filter(w => !foundWords.some(fw => fw.word === w));
                          if (unplayed.length === 0) {
                            showFeedback("Brak słów do rozwiązania!", "hazard");
                            return;
                          }
                          unplayed.forEach((word, idx) => {
                            setTimeout(() => {
                              processIncomingChatMessage(`Bot_${idx + 1}`, word, { color: '#22c55e' });
                            }, idx * 100);
                          });
                          showFeedback(`Rozwiązano ${unplayed.length} haseł!`, "success");
                        }}
                        className="w-full flex items-center justify-center gap-1.5 bg-green-600/20 hover:bg-green-600/30 text-green-400 py-1.5 rounded-xl text-[10px] font-bold uppercase transition-colors"
                      >
                        <Check className="w-3 h-3" /> Rozwiąż Cały Poziom
                      </button>

                      {/* Custom Word / Team Guess */}
                      <div className="flex flex-col gap-1 pt-1 border-t border-white/5">
                        <span className="text-[8px] font-bold text-white/40 uppercase">Wymuś odgadnięcie</span>
                        <input 
                          type="text"
                          placeholder="Wpisz własne słowo..."
                          value={devCustomGuessWord}
                          onChange={(e) => setDevCustomGuessWord(e.target.value.toUpperCase())}
                          className="w-full bg-black/50 px-2 py-1 rounded text-xs font-mono text-white border border-white/10 placeholder:text-white/20 uppercase"
                        />
                      </div>

                      {/* Team Specific Guesses */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <button 
                          onClick={() => {
                            const custom = devCustomGuessWord.trim();
                            const unplayed = possibleAnswers.filter(w => !foundWords.some(fw => fw.word === w));
                            const targetWord = custom || (unplayed.length > 0 ? unplayed[0] : null);

                            if (!targetWord) {
                              showFeedback("Brak wolnych haseł w tej rundzie!", "hazard");
                              return;
                            }

                            let user = blueTeam[Math.floor(Math.random() * blueTeam.length)] || (gameMode === 'holiday' ? 'Dziecko_Bot' : 'Niebieski_Bot');
                            if (!blueTeam.some(p => p.toLowerCase() === user.toLowerCase())) {
                              setBlueTeam(prev => [...prev, user]);
                            }
                            processIncomingChatMessage(user, targetWord, { color: gameMode === 'holiday' ? '#f87171' : '#3b82f6' });
                            if (custom) setDevCustomGuessWord("");
                          }}
                          className={`flex items-center justify-center gap-1.5 border py-2 rounded-xl text-[10px] font-black uppercase transition-all shadow-sm active:scale-95 ${
                            gameMode === 'holiday'
                              ? 'bg-red-600/30 hover:bg-red-600/50 text-yellow-200 border-yellow-400/50'
                              : 'bg-blue-600/30 hover:bg-blue-600/50 text-blue-300 border-blue-500/40'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full animate-pulse ${gameMode === 'holiday' ? 'bg-yellow-400' : 'bg-blue-400'}`} />
                          {gameMode === 'holiday' ? '🎄 Dzieci' : '🔵 Niebiescy'}
                        </button>
                        <button 
                          onClick={() => {
                            const custom = devCustomGuessWord.trim();
                            const unplayed = possibleAnswers.filter(w => !foundWords.some(fw => fw.word === w));
                            const targetWord = custom || (unplayed.length > 0 ? unplayed[0] : null);

                            if (!targetWord) {
                              showFeedback("Brak wolnych haseł w tej rundzie!", "hazard");
                              return;
                            }

                            let user = redTeam[Math.floor(Math.random() * redTeam.length)] || (gameMode === 'holiday' ? 'Grinch_Bot' : 'Czerwony_Bot');
                            if (!redTeam.some(p => p.toLowerCase() === user.toLowerCase())) {
                              setRedTeam(prev => [...prev, user]);
                            }
                            processIncomingChatMessage(user, targetWord, { color: gameMode === 'holiday' ? '#4ade80' : '#ef4444' });
                            if (custom) setDevCustomGuessWord("");
                          }}
                          className={`flex items-center justify-center gap-1.5 border py-2 rounded-xl text-[10px] font-black uppercase transition-all shadow-sm active:scale-95 ${
                            gameMode === 'holiday'
                              ? 'bg-emerald-600/30 hover:bg-emerald-600/50 text-lime-200 border-lime-400/50'
                              : 'bg-red-600/30 hover:bg-red-600/50 text-red-300 border-red-500/40'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full animate-pulse ${gameMode === 'holiday' ? 'bg-lime-400' : 'bg-red-400'}`} />
                          {gameMode === 'holiday' ? '💚 Grinch' : '🔴 Czerwoni'}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button 
                          onClick={() => {
                            const custom = devCustomGuessWord.trim();
                            const unplayed = possibleAnswers.filter(w => !foundWords.some(fw => fw.word === w));
                            const targetWord = custom || (unplayed.length > 0 ? unplayed[0] : null);
                            if (!targetWord) {
                              showFeedback("Brak wolnych haseł!", "hazard");
                              return;
                            }
                            processIncomingChatMessage('DevTester', targetWord, { color: '#eab308' });
                            if (custom) setDevCustomGuessWord("");
                          }}
                          className="w-full flex items-center justify-center gap-1.5 bg-yellow-600/20 hover:bg-yellow-600/30 text-yellow-400 py-1.5 rounded-xl text-[10px] font-bold uppercase transition-colors"
                        >
                          <Sparkles className="w-3 h-3" /> Solo Guess
                        </button>

                        {gameMode === 'teams' && (
                          <button 
                            onClick={() => {
                              setRopePosition(50);
                              setCurrentTeamStreak({ team: null, count: 0 });
                              showFeedback("Lina wyzerowana do 50%!", "success");
                            }}
                            className="w-full flex items-center justify-center gap-1.5 bg-white/10 hover:bg-white/20 text-white/80 py-1.5 rounded-xl text-[10px] font-bold uppercase transition-colors"
                          >
                            ⚖️ Lina 50%
                          </button>
                        )}
                      </div>
                    </>
                  )}

                  {/* Lobby specific dev buttons */}
                  {(gameMode === 'teams' || gameMode === 'holiday') && gameState === 'lobby' && (
                    <button 
                      onClick={addTestPlayer}
                      className="w-full flex items-center justify-center gap-1.5 bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-400 py-1.5 rounded-xl text-[10px] font-bold uppercase transition-colors"
                    >
                      <UserPlus className="w-3 h-3" /> + Dodaj Gracza Testowego
                    </button>
                  )}

                  {/* Team specific dev controls when playing */}
                  {gameMode === 'teams' && gameState === 'playing' && (
                    <div className="pt-1 border-t border-white/5 space-y-1.5">
                      <div className="flex justify-between items-center text-[8px] font-mono text-white/40">
                        <span>Runda: {teamRound}</span>
                        <span>Lina: {ropePosition.toFixed(1)}%</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button 
                          onClick={() => {
                            setRopePosition(94);
                            showFeedback("Ustawiono 94% (blisko K.O. Niebieskich)!", "success");
                          }}
                          className="bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          ⚡ Ustaw 94%
                        </button>
                        <button 
                          onClick={() => {
                            setRopePosition(6);
                            showFeedback("Ustawiono 6% (blisko K.O. Czerwonych)!", "success");
                          }}
                          className="bg-red-500/20 hover:bg-red-500/30 text-red-300 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          ⚡ Ustaw 6%
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button 
                          onClick={() => {
                            matchEndingRef.current = true;
                            teamMatchWinnerRef.current = 'blue';
                            teamWinReasonRef.current = 'ko';
                            ropePositionRef.current = 100;
                            setRopePosition(100);
                            setTeamMatchWinner('blue');
                            setTeamWinReason('ko');
                            processRoundResults(true);
                            showFeedback("🏆 Symulacja: Wygrana Niebieskich (K.O.) + MVP!", "success");
                          }}
                          className="bg-blue-600/30 hover:bg-blue-600/50 text-blue-300 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          🏆 Win Niebiescy (+MVP)
                        </button>
                        <button 
                          onClick={() => {
                            matchEndingRef.current = true;
                            teamMatchWinnerRef.current = 'red';
                            teamWinReasonRef.current = 'ko';
                            ropePositionRef.current = 0;
                            setRopePosition(0);
                            setTeamMatchWinner('red');
                            setTeamWinReason('ko');
                            processRoundResults(true);
                            showFeedback("🏆 Symulacja: Wygrana Czerwonych (K.O.) + MVP!", "success");
                          }}
                          className="bg-red-600/30 hover:bg-red-600/50 text-red-300 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          🏆 Win Czerwoni (+MVP)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Holiday mode specific dev controls when playing */}
                  {gameMode === 'holiday' && gameState === 'playing' && (
                    <div className="pt-1 border-t border-white/5 space-y-1.5">
                      <div className="flex justify-between items-center text-[8px] font-mono text-yellow-300/70">
                        <span>R:{teamRound}</span>
                        <span>Liny: 🎄{holidayTracks.children} / 💚{holidayTracks.grinch}</span>
                        <span>🎁 {holidayPresents.children}:{holidayPresents.grinch}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <button 
                          onClick={() => {
                            holidayTracksRef.current = { children: 0, grinch: 0 };
                            setHolidayTracks({ children: 0, grinch: 0 });
                            showFeedback("🎅 Obie liny wyzerowane (0 / 0)!", "success");
                          }}
                          className="bg-white/10 hover:bg-white/20 text-white py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          🎅 Liny = 0
                        </button>
                        <button 
                          onClick={() => {
                            const existing = new Set(activeHolidayPresentsRef.current.map(p => p.word));
                            const pool = possibleAnswers.filter(w => !foundWords.some(fw => fw.word === w) && !existing.has(w) && w !== holidayCoalWordRef.current);
                            if (pool.length === 0) {
                              const nextQueue = [...pendingHolidayPresentsRef.current, 'children' as const];
                              pendingHolidayPresentsRef.current = nextQueue;
                              setPendingHolidayPresents(nextQueue);
                              showFeedback("🎁 Brak wolnych haseł — Prezent Dzieci dodany na następną rundę!", "freeze");
                              return;
                            }
                            const targetWord = pool[Math.floor(Math.random() * pool.length)];
                            const now = Date.now();
                            const newPresent: ActiveHolidayPresent = {
                              word: targetWord,
                              ownerTeam: 'children',
                              spawnedAt: now,
                              exclusiveUntil: now + HOLIDAY_EXCLUSIVE_MS,
                              unlockedAnnounced: false
                            };
                            const updated = [...activeHolidayPresentsRef.current, newPresent];
                            activeHolidayPresentsRef.current = updated;
                            setActiveHolidayPresents(updated);
                            setHolidayNow(now);
                            setHints(prev => {
                              const cur = prev[targetWord] || [];
                              const desiredCount = Math.min(targetWord.length - 1, Math.ceil(targetWord.length * 0.5));
                              const nextIdx = [...cur];
                              const avail = Array.from({ length: targetWord.length }, (_, i) => i).filter(i => !nextIdx.includes(i)).sort(() => Math.random() - 0.5);
                              while (nextIdx.length < desiredCount && avail.length > 0) {
                                const pick = avail.pop();
                                if (pick !== undefined) nextIdx.push(pick);
                              }
                              return { ...prev, [targetWord]: nextIdx.sort((a, b) => a - b) };
                            });
                            showFeedback(`🎁 Prezent dla DZIECI na "${targetWord}" (50% liter, 10s)!`, "success");
                          }}
                          className="bg-red-600/30 hover:bg-red-600/50 text-yellow-200 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          🎁 +Dzieci
                        </button>
                        <button 
                          onClick={() => {
                            const existing = new Set(activeHolidayPresentsRef.current.map(p => p.word));
                            const pool = possibleAnswers.filter(w => !foundWords.some(fw => fw.word === w) && !existing.has(w) && w !== holidayCoalWordRef.current);
                            if (pool.length === 0) {
                              const nextQueue = [...pendingHolidayPresentsRef.current, 'grinch' as const];
                              pendingHolidayPresentsRef.current = nextQueue;
                              setPendingHolidayPresents(nextQueue);
                              showFeedback("🎁 Brak wolnych haseł — Prezent Grincha dodany na następną rundę!", "freeze");
                              return;
                            }
                            const targetWord = pool[Math.floor(Math.random() * pool.length)];
                            const now = Date.now();
                            const newPresent: ActiveHolidayPresent = {
                              word: targetWord,
                              ownerTeam: 'grinch',
                              spawnedAt: now,
                              exclusiveUntil: now + HOLIDAY_EXCLUSIVE_MS,
                              unlockedAnnounced: false
                            };
                            const updated = [...activeHolidayPresentsRef.current, newPresent];
                            activeHolidayPresentsRef.current = updated;
                            setActiveHolidayPresents(updated);
                            setHolidayNow(now);
                            setHints(prev => {
                              const cur = prev[targetWord] || [];
                              const desiredCount = Math.min(targetWord.length - 1, Math.ceil(targetWord.length * 0.5));
                              const nextIdx = [...cur];
                              const avail = Array.from({ length: targetWord.length }, (_, i) => i).filter(i => !nextIdx.includes(i)).sort(() => Math.random() - 0.5);
                              while (nextIdx.length < desiredCount && avail.length > 0) {
                                const pick = avail.pop();
                                if (pick !== undefined) nextIdx.push(pick);
                              }
                              return { ...prev, [targetWord]: nextIdx.sort((a, b) => a - b) };
                            });
                            showFeedback(`🎁 Prezent dla GRINCHA na "${targetWord}" (50% liter, 10s)!`, "freeze");
                          }}
                          className="bg-emerald-600/30 hover:bg-emerald-600/50 text-lime-200 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          🎁 +Grinch
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button 
                          onClick={() => {
                            const eligible = possibleAnswers.filter(
                              w =>
                                !processedWordsInRoundRef.current.has(w) &&
                                !holidaySnowFrozenWordsRef.current.includes(w) &&
                                !activeSnowflakesRef.current.some(sf => sf.word === w)
                            );
                            if (eligible.length === 0) {
                              showFeedback("❄️ Brak pól do zrespienia płatka!", "error");
                              return;
                            }
                            const pick = eligible[Math.floor(Math.random() * eligible.length)];
                            const now = Date.now();
                            const nextSf = [...activeSnowflakesRef.current, { word: pick, spawnedAt: now, expiresAt: now + 15000 }].slice(-2);
                            activeSnowflakesRef.current = nextSf;
                            setActiveSnowflakes(nextSf);
                            nextSnowflakeSpawnAtRef.current = 0;
                            showFeedback(`❄️ Zrespiono płatek na "${pick}"!`, "freeze");
                          }}
                          className="bg-cyan-600/30 hover:bg-cyan-600/50 text-cyan-200 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          ❄️ Zresp Płatek
                        </button>
                        <button 
                          onClick={() => {
                            const nextBalls = {
                              children: holidaySnowballsRef.current.children + 1,
                              grinch: holidaySnowballsRef.current.grinch + 1
                            };
                            holidaySnowballsRef.current = nextBalls;
                            setHolidaySnowballs(nextBalls);
                            showFeedback("⚪ Dodano +1 Śnieżkę obu drużynom!", "freeze");
                          }}
                          className="bg-sky-600/30 hover:bg-sky-600/50 text-sky-200 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          ⚪ +1 Śnieżka (Obie)
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button 
                          onClick={() => {
                            matchEndingRef.current = true;
                            holidayWinnerRef.current = 'children';
                            holidayPresentsRef.current = { ...holidayPresentsRef.current, children: HOLIDAY_PRESENT_TARGET };
                            setHolidayPresents(holidayPresentsRef.current);
                            setHolidayWinner('children');
                            processRoundResults(true);
                            showFeedback("🎄 Symulacja: Dzieci Uratowały Święta!", "success");
                          }}
                          className="bg-red-600/30 hover:bg-red-600/50 text-yellow-200 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          🎄 Win Dzieci (10)
                        </button>
                        <button 
                          onClick={() => {
                            matchEndingRef.current = true;
                            holidayWinnerRef.current = 'grinch';
                            holidayPresentsRef.current = { ...holidayPresentsRef.current, grinch: HOLIDAY_PRESENT_TARGET };
                            setHolidayPresents(holidayPresentsRef.current);
                            setHolidayWinner('grinch');
                            processRoundResults(true);
                            showFeedback("💚 Symulacja: Grinch Przejął Święta!", "success");
                          }}
                          className="bg-emerald-600/30 hover:bg-emerald-600/50 text-lime-200 py-1 rounded text-[9px] font-bold transition-colors"
                        >
                          💚 Win Grinch (10)
                        </button>
                      </div>
                    </div>
                  )}

                  {isHolidayActive && (
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        onClick={() => setBlizzardMode(prev => !prev)}
                        className={`py-1.5 rounded-lg text-[9px] font-black uppercase transition-colors border ${
                          blizzardMode
                            ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/40'
                            : 'bg-white/5 hover:bg-white/10 text-white/60 border-white/10'
                        }`}
                      >
                        🌬️ Zamieć
                      </button>
                      <button
                        onClick={() => triggerSantaSleigh(7000)}
                        className="bg-red-600/25 hover:bg-red-600/40 text-yellow-200 py-1.5 rounded-lg text-[9px] font-black uppercase transition-colors border border-yellow-400/30"
                      >
                        🦌 Test Sań
                      </button>
                      <button
                        onClick={() => setHolidayTreeStage(prev => (prev >= 10 ? 0 : prev + 1))}
                        className="bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 py-1.5 rounded-lg text-[9px] font-black uppercase transition-colors border border-emerald-400/30"
                      >
                        🎄 Choinka ({effectiveTreeStage}/10)
                      </button>
                    </div>
                  )}

                  <button
                    onClick={() => setDevForceHolidayTheme(prev => !prev)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[10px] font-black uppercase transition-all border cursor-pointer ${
                      devForceHolidayTheme
                        ? 'bg-emerald-600/30 hover:bg-emerald-600/40 text-yellow-300 border-yellow-400/50'
                        : 'bg-white/5 hover:bg-white/10 text-white/70 border-white/10'
                    }`}
                    title="Włącz lub wyłącz motyw świąteczny poza okresem 6 grudnia - 6 stycznia"
                  >
                    <span className="flex items-center gap-1.5">
                      <Snowflake className="w-3.5 h-3.5 text-yellow-300" />
                      Świąteczny (Dev)
                    </span>
                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-mono ${devForceHolidayTheme ? 'bg-yellow-400 text-black' : 'bg-white/15 text-white/60'}`}>
                      {devForceHolidayTheme ? 'WŁ' : isHolidayDate ? 'AUTO' : 'WYŁ'}
                    </span>
                  </button>

                  <button 
                    onClick={() => {
                      clearStats();
                      exitToLobby();
                      window.location.reload();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 bg-red-600/20 hover:bg-red-600/30 text-accent-red py-2 rounded-xl text-[10px] font-bold uppercase transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" /> Hard Reset
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </>
  );

  // --- LOBBY SCREEN ---
  if (gameState === 'lobby') {
    return (
      <div className="min-h-screen bg-bg-main text-text-primary font-sans flex flex-col items-center p-6 pt-12 pb-16 relative overflow-y-auto custom-scrollbar">
        {/* Animated background accents */}
        {isHolidayActive ? (
          <>
            <div className="absolute top-1/4 left-1/4 w-72 h-72 bg-emerald-600/15 rounded-full blur-3xl animate-pulse pointer-events-none" />
            <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-red-600/15 rounded-full blur-3xl animate-pulse delay-700 pointer-events-none" />
            <div className="absolute top-16 left-1/2 -translate-x-1/2 w-80 h-40 bg-yellow-400/10 rounded-full blur-3xl pointer-events-none" />
          </>
        ) : (
          <>
            <div className="absolute top-1/4 left-1/4 w-64 h-64 bg-accent-red/5 rounded-full blur-3xl animate-pulse" />
            <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-purple-500/5 rounded-full blur-3xl animate-pulse delay-700" />
          </>
        )}
        {gameMode === 'teams' && (
          <>
            <div className="absolute top-1/3 left-10 w-80 h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute top-1/3 right-10 w-80 h-80 bg-red-600/10 rounded-full blur-3xl pointer-events-none" />
          </>
        )}
        {gameMode === 'holiday' && (
          <>
            <div className="absolute top-1/3 left-10 w-80 h-80 bg-red-600/15 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute top-1/3 right-10 w-80 h-80 bg-emerald-600/15 rounded-full blur-3xl pointer-events-none" />
          </>
        )}
        
        {/* Settings Button Lobby */}
        <div className="absolute top-8 right-8 z-20">
          <button 
            onClick={() => setShowSettings(true)}
            className={`p-4 border rounded-2xl transition-all active:scale-90 group shadow-xl ${
              isHolidayActive
                ? 'bg-[#0C2217]/95 border-yellow-500/40 hover:bg-emerald-950'
                : 'bg-bg-card border-border-color hover:bg-neutral-800'
            }`}
          >
            <Settings className={`w-6 h-6 group-hover:rotate-90 transition-transform duration-500 ${isHolidayActive ? 'text-yellow-400' : 'text-text-secondary'}`} />
          </button>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          className={`z-10 flex flex-col items-center w-full text-center transition-all duration-300 ${gameMode === 'teams' || gameMode === 'holiday' ? 'max-w-4xl' : 'max-w-md'}`}
        >
          {/* Logo Section */}
          <div className="mb-2 relative group">
            <motion.img 
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              src={logoImg} 
              alt="Logo" 
              className={`w-48 h-48 md:w-56 md:h-56 object-contain transition-all duration-500 group-hover:scale-105 ${
                isHolidayActive
                  ? 'drop-shadow-[0_0_28px_rgba(250,204,21,0.35)]'
                  : 'drop-shadow-[0_0_25px_rgba(230,57,70,0.4)]'
              }`}
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>

          <h1 className="text-4xl font-black tracking-tighter mb-1 italic">
            TWITCH<span className={isHolidayActive ? 'text-red-500 drop-shadow-[0_0_12px_rgba(250,204,21,0.3)]' : 'text-accent-red'}>SŁÓWKA</span>
          </h1>
          {isHolidayActive && (
            <div className="mb-2 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-gradient-to-r from-red-700/80 via-emerald-800/80 to-red-700/80 border border-yellow-400/50 shadow-[0_0_15px_rgba(250,204,21,0.2)]">
              <span className="text-[10px] font-black tracking-[0.2em] text-yellow-300 uppercase">
                🎄 EDYCJA ŚWIĄTECZNA • 6 XII – 6 I
              </span>
            </div>
          )}
          <p className="text-text-secondary font-medium tracking-widest text-[10px] uppercase mb-6 opacity-70">
            INTERAKTYWNA WYKREŚLANKA DLA TWOJEGO CZATU
          </p>

          {/* Mode Selector Tabs */}
          <div className={`w-full grid ${isHolidayActive ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'} gap-2 p-1.5 bg-black/50 border border-white/10 rounded-2xl mb-6 shadow-2xl backdrop-blur-md`}>
            <button
              onClick={() => {
                setGameMode('solo');
                localStorage.setItem('gameMode', 'solo');
              }}
              className={`py-3.5 px-4 rounded-xl font-black text-xs tracking-wider uppercase transition-all flex items-center justify-center gap-2.5 cursor-pointer ${
                gameMode === 'solo'
                  ? 'bg-accent-red text-white shadow-[0_0_20px_rgba(230,57,70,0.5)] scale-[1.02]'
                  : 'text-text-secondary hover:text-white hover:bg-white/5'
              }`}
            >
              <Trophy className="w-4 h-4 shrink-0" />
              KLASYCZNY (FFA)
            </button>
            <button
              onClick={() => {
                setGameMode('teams');
                localStorage.setItem('gameMode', 'teams');
              }}
              className={`py-3.5 px-4 rounded-xl font-black text-xs tracking-wider uppercase transition-all flex items-center justify-center gap-2.5 cursor-pointer ${
                gameMode === 'teams'
                  ? 'bg-gradient-to-r from-blue-600 via-purple-600 to-red-600 text-white shadow-[0_0_25px_rgba(59,130,246,0.5)] scale-[1.02]'
                  : 'text-text-secondary hover:text-white hover:bg-white/5'
              }`}
            >
              <Swords className="w-4 h-4 text-yellow-300 shrink-0" />
              DRUŻYNÓWKA (LINA)
            </button>
            {isHolidayActive && (
              <button
                onClick={() => {
                  setGameMode('holiday');
                  localStorage.setItem('gameMode', 'holiday');
                }}
                className={`py-3.5 px-4 rounded-xl font-black text-xs tracking-wider uppercase transition-all flex items-center justify-center gap-2.5 cursor-pointer ${
                  gameMode === 'holiday'
                    ? 'bg-gradient-to-r from-red-600 via-yellow-500 to-emerald-600 text-white shadow-[0_0_25px_rgba(250,204,21,0.5)] scale-[1.02]'
                    : 'text-yellow-300/80 hover:text-white hover:bg-emerald-950/60'
                }`}
              >
                <Gift className="w-4 h-4 text-yellow-200 shrink-0" />
                🎄 DZIECI vs GRINCH
              </button>
            )}
          </div>

          {/* Twitch Connection Card (Shared) */}
          <div className="w-full bg-bg-card border border-border-color rounded-2xl p-6 shadow-2xl mb-6 text-left">
            <label className="text-[10px] font-black tracking-widest text-text-secondary uppercase ml-1 mb-2 block">
              TWÓJ KANAŁ TWITCH
            </label>
            <div className="flex gap-2">
              <div className="flex-1 bg-bg-main border border-border-color rounded-xl px-4 py-3 flex items-center gap-3 focus-within:border-purple-500/50 transition-all">
                <FaTwitch className="w-4 h-4 text-text-secondary" />
                <input 
                  type="text" 
                  placeholder="NAZWA KANAŁU..."
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleConnect()}
                  className="bg-transparent w-full outline-none text-sm font-bold placeholder:text-neutral-700 uppercase"
                />
              </div>
              <button 
                onClick={handleConnect}
                className="bg-purple-600 hover:bg-purple-700 text-white font-black px-5 rounded-xl text-[11px] tracking-widest uppercase transition-all shadow-lg active:scale-95"
              >
                POŁĄCZ
              </button>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-bg-main border border-border-color mt-3">
              <span className="text-[10px] font-black tracking-widest text-text-secondary uppercase">STATUS BOT'A:</span>
              <span className={`text-[10px] font-black tracking-widest uppercase flex items-center gap-1.5 ${isConnected ? 'text-green-500' : 'text-accent-red'}`}>
                <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
                {status}
              </span>
            </div>
          </div>

          {/* SOLO MODE CONTENT */}
          {gameMode === 'solo' && (
            <div className="w-full bg-bg-card border border-border-color rounded-2xl p-6 shadow-2xl">
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    disabled={!isConnected}
                    onClick={startGame}
                    className={`w-full py-4 rounded-xl font-black text-xs tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95
                      ${isConnected 
                        ? 'bg-accent-red hover:bg-red-700 text-white shadow-[0_0_20px_rgba(230,57,70,0.4)]' 
                        : 'bg-neutral-800 text-neutral-600 cursor-not-allowed opacity-50'
                      }
                    `}
                  >
                    START GRY
                  </button>
                  <button
                    onClick={() => setGameState('stats')}
                    className="w-full py-4 rounded-xl font-black text-xs tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95 bg-neutral-800 text-white hover:bg-neutral-700 border border-neutral-700"
                  >
                    STATYSTYKI
                  </button>
                </div>
                
                <button
                  onClick={() => {
                    setHelpTab('solo');
                    setShowHelp(true);
                  }}
                  className="w-full mt-2 py-3 rounded-xl font-black text-[10px] tracking-[0.3em] uppercase transition-all bg-white/5 text-text-secondary hover:bg-white/10 border border-white/5 flex items-center justify-center gap-2 group cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5 group-hover:text-cyan-400 transition-colors" />
                  INSTRUKCJA GRY
                </button>

                <button
                  onClick={() => setShowChangelog(true)}
                  className="w-full py-3 rounded-xl font-black text-[10px] tracking-[0.3em] uppercase transition-all bg-white/5 text-text-secondary hover:bg-white/10 border border-white/5 flex items-center justify-center gap-2 group"
                >
                  <Sparkles className="w-3.5 h-3.5 group-hover:text-yellow-400 transition-colors" />
                  CO NOWEGO (PATCH NOTES)
                </button>
              </div>
            </div>
          )}

          {/* TEAM MODE CONTENT (DRUŻYNÓWKA) */}
          {gameMode === 'teams' && (
            <div className="w-full flex flex-col gap-6">
              {/* DEDYKOWANY PANEL: MODYFIKATORY ROZGRYWKI DRUŻYNOWEJ (NA GÓRZE) */}
              <div className="w-full bg-gradient-to-br from-neutral-900/90 via-black/80 to-neutral-950/90 border border-white/10 rounded-2xl p-5 shadow-2xl backdrop-blur-md flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-purple-500/20 text-purple-400 border border-purple-500/30 shadow-[0_0_15px_rgba(168,85,247,0.25)]">
                      <Sliders className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs md:text-sm font-black uppercase text-white tracking-wider">
                          MODYFIKATORY ROZGRYWKI DRUŻYNOWEJ
                        </h3>
                        <span className="text-[9px] px-2 py-0.5 rounded-full bg-yellow-400/20 text-yellow-300 border border-yellow-400/40 font-mono font-bold">
                          OPCJE HOSTA
                        </span>
                      </div>
                      <p className="text-[10px] text-white/40 font-bold uppercase tracking-wider">
                        Dostosuj dynamikę przeciągania liny • Ustawienia zachowują się automatycznie
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-wider text-white/50 bg-white/5 px-2.5 py-1 rounded-lg border border-white/5">
                      <span className="w-2 h-2 rounded-full bg-green-400 shadow-[0_0_6px_#4ade80]" />
                      <span>AUTOSAVE</span>
                    </div>
                  </div>
                </div>

                {/* 2-kolumnowy grid ze stabilnymi kartami modyfikatorów */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* MODYFIKATOR 1: BONUS ADRENALINY */}
                  <div className={`p-4 md:p-5 rounded-2xl border transition-all flex flex-col justify-between gap-4 relative overflow-hidden ${
                    enableAdrenalineBonus 
                      ? 'bg-gradient-to-br from-yellow-950/30 via-black/70 to-yellow-950/15 border-yellow-500/40 shadow-[0_0_25px_rgba(234,179,8,0.12)]' 
                      : 'bg-black/40 border-white/5 opacity-75'
                  }`}>
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`p-2.5 rounded-xl border transition-all ${
                            enableAdrenalineBonus 
                              ? 'bg-yellow-400/25 border-yellow-400/50 text-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.4)]' 
                              : 'bg-white/5 border-white/10 text-white/30'
                          }`}>
                            <Zap className="w-4 h-4 fill-current" />
                          </div>
                          <div>
                            <h4 className="text-xs md:text-sm font-black uppercase text-white tracking-wider flex items-center gap-1.5">
                              BONUS ADRENALINY
                              <span className="text-[10px] text-yellow-400 font-mono font-bold">(&lt;15%)</span>
                            </h4>
                            <span className="text-[9px] text-white/40 font-bold uppercase">
                              Ratunek przed K.O. • +10 PKT do liny
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setEnableAdrenalineBonus(prev => !prev)}
                          className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer active:scale-95 shadow-sm ${
                            enableAdrenalineBonus 
                              ? 'bg-yellow-400 text-black border-yellow-300 shadow-[0_0_15px_rgba(250,204,21,0.4)]' 
                              : 'bg-white/5 text-white/50 border-white/10 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {enableAdrenalineBonus ? 'WŁĄCZONE' : 'WYŁĄCZONE'}
                        </button>
                      </div>

                      <p className="text-[11px] text-text-secondary leading-relaxed">
                        Gdy drużyna ma mniej niż 15% liny, losowe hasło staje się świecącym ratunkiem (+10 PKT). Pozostaje aktywne dopóki drużyna nie przekroczy progu 15%!
                      </p>
                    </div>

                    {/* Stabilny wybór limitu użyć na drużynę */}
                    <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
                        <span className="text-white/60">LIMIT UŻYĆ NA DRUŻYNĘ:</span>
                        <span className={`font-mono font-bold ${enableAdrenalineBonus ? 'text-yellow-400' : 'text-white/30'}`}>
                          {enableAdrenalineBonus ? (adrenalineLimit === '1' ? '1x NA MECZ' : adrenalineLimit === '2' ? '2x NA MECZ' : 'BEZ LIMITU') : 'MODYFIKATOR WYŁĄCZONY'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          disabled={!enableAdrenalineBonus}
                          onClick={() => setAdrenalineLimit('1')}
                          className={`py-2 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all text-center ${
                            !enableAdrenalineBonus 
                              ? 'bg-white/5 border-white/5 text-white/20 cursor-not-allowed'
                              : adrenalineLimit === '1'
                              ? 'bg-yellow-400/25 border-yellow-400/70 text-yellow-300 shadow-[0_0_12px_rgba(250,204,21,0.25)] cursor-pointer'
                              : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer active:scale-95'
                          }`}
                        >
                          1x NA MECZ
                        </button>
                        <button
                          type="button"
                          disabled={!enableAdrenalineBonus}
                          onClick={() => setAdrenalineLimit('2')}
                          className={`py-2 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all text-center ${
                            !enableAdrenalineBonus 
                              ? 'bg-white/5 border-white/5 text-white/20 cursor-not-allowed'
                              : adrenalineLimit === '2'
                              ? 'bg-yellow-400/25 border-yellow-400/70 text-yellow-300 shadow-[0_0_12px_rgba(250,204,21,0.25)] cursor-pointer'
                              : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer active:scale-95'
                          }`}
                        >
                          2x NA MECZ
                        </button>
                        <button
                          type="button"
                          disabled={!enableAdrenalineBonus}
                          onClick={() => setAdrenalineLimit('unlimited')}
                          className={`py-2 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all text-center ${
                            !enableAdrenalineBonus 
                              ? 'bg-white/5 border-white/5 text-white/20 cursor-not-allowed'
                              : adrenalineLimit === 'unlimited'
                              ? 'bg-yellow-400/25 border-yellow-400/70 text-yellow-300 shadow-[0_0_12px_rgba(250,204,21,0.25)] cursor-pointer'
                              : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer active:scale-95'
                          }`}
                        >
                          BEZ LIMITU (∞)
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* MODYFIKATOR 2: COMBO STREAK */}
                  <div className={`p-4 md:p-5 rounded-2xl border transition-all flex flex-col justify-between gap-4 relative overflow-hidden ${
                    enableTeamStreak 
                      ? 'bg-gradient-to-br from-orange-950/30 via-black/70 to-orange-950/15 border-orange-500/40 shadow-[0_0_25px_rgba(249,115,22,0.12)]' 
                      : 'bg-black/40 border-white/5 opacity-75'
                  }`}>
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`p-2.5 rounded-xl border transition-all ${
                            enableTeamStreak 
                              ? 'bg-orange-500/25 border-orange-400/50 text-orange-400 shadow-[0_0_15px_rgba(249,115,22,0.4)]' 
                              : 'bg-white/5 border-white/10 text-white/30'
                          }`}>
                            <Flame className="w-4 h-4 fill-current" />
                          </div>
                          <div>
                            <h4 className="text-xs md:text-sm font-black uppercase text-white tracking-wider flex items-center gap-1.5">
                              COMBO STREAK
                              <span className="text-[10px] text-orange-400 font-mono font-bold">(SERIE)</span>
                            </h4>
                            <span className="text-[9px] text-white/40 font-bold uppercase">
                              Zbalansowany mnożnik kolejnych trafień
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setEnableTeamStreak(prev => !prev)}
                          className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer active:scale-95 shadow-sm ${
                            enableTeamStreak 
                              ? 'bg-orange-500 text-black border-orange-400 shadow-[0_0_15px_rgba(249,115,22,0.4)]' 
                              : 'bg-white/5 text-white/50 border-white/10 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {enableTeamStreak ? 'WŁĄCZONE' : 'WYŁĄCZONE'}
                        </button>
                      </div>

                      <p className="text-[11px] text-text-secondary leading-relaxed">
                        Kolejne odgadnięte słowa tej samej drużyny zwiększają siłę liter. Stałe bonusy (+5 hasło główne, +5 złoto, +10 adrenalina) dodają się czysto, zapobiegając K.O. w 15 sekund.
                      </p>
                    </div>

                    {/* Stabilny wybór intensywności serii */}
                    <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
                        <span className="text-white/60">INTENSYWNOŚĆ PREMII (MOC):</span>
                        <span className={`font-mono font-bold ${enableTeamStreak ? 'text-orange-400' : 'text-white/30'}`}>
                          {enableTeamStreak ? (teamStreakMode === 'balanced' ? 'ŁAGODNA (+35%)' : teamStreakMode === 'dynamic' ? 'ŚREDNIA (+50%)' : 'MOCNA (+65%)') : 'MODYFIKATOR WYŁĄCZONY'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          disabled={!enableTeamStreak}
                          onClick={() => setTeamStreakMode('balanced')}
                          className={`py-2 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all text-center ${
                            !enableTeamStreak 
                              ? 'bg-white/5 border-white/5 text-white/20 cursor-not-allowed'
                              : teamStreakMode === 'balanced'
                              ? 'bg-orange-500/25 border-orange-400/70 text-orange-300 shadow-[0_0_12px_rgba(249,115,22,0.25)] cursor-pointer'
                              : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer active:scale-95'
                          }`}
                        >
                          ŁAGODNA (+35%)
                        </button>
                        <button
                          type="button"
                          disabled={!enableTeamStreak}
                          onClick={() => setTeamStreakMode('dynamic')}
                          className={`py-2 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all text-center ${
                            !enableTeamStreak 
                              ? 'bg-white/5 border-white/5 text-white/20 cursor-not-allowed'
                              : teamStreakMode === 'dynamic'
                              ? 'bg-orange-500/25 border-orange-400/70 text-orange-300 shadow-[0_0_12px_rgba(249,115,22,0.25)] cursor-pointer'
                              : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer active:scale-95'
                          }`}
                        >
                          ŚREDNIA (+50%)
                        </button>
                        <button
                          type="button"
                          disabled={!enableTeamStreak}
                          onClick={() => setTeamStreakMode('aggressive')}
                          className={`py-2 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all text-center ${
                            !enableTeamStreak 
                              ? 'bg-white/5 border-white/5 text-white/20 cursor-not-allowed'
                              : teamStreakMode === 'aggressive'
                              ? 'bg-orange-500/25 border-orange-400/70 text-orange-300 shadow-[0_0_12px_rgba(249,115,22,0.25)] cursor-pointer'
                              : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white cursor-pointer active:scale-95'
                          }`}
                        >
                          MOCNA (+65%)
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. POŁĄCZONA POCZEKALNIA I ZARZĄDZANIE DRUŻYNAMI (POD MODYFIKATORAMI) */}
              {blueTeam.length === 0 && redTeam.length === 0 ? (
                /* WAITING POOL (Not yet shuffled) - JEDNA ZUNIFIKOWANA KARTA */
                <div className="w-full bg-bg-card border border-border-color rounded-2xl shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
                  {/* Sekcja 1: Baner informacyjny i komendy czatu */}
                  <div className="w-full bg-gradient-to-r from-blue-950/40 via-purple-950/30 to-red-950/40 border-b border-white/10 p-6 relative overflow-hidden text-center">
                    <div className="flex flex-col items-center">
                      <div className="flex items-center gap-3 mb-2">
                        <span className="p-2 bg-blue-500/20 text-blue-400 rounded-xl border border-blue-500/30">
                          <ShieldCheck className="w-5 h-5" />
                        </span>
                        <span className="font-black italic text-xl md:text-2xl tracking-tighter text-white uppercase">
                          POCZEKALNIA DO WALKI DRUŻYNOWEJ
                        </span>
                        <span className="p-2 bg-red-500/20 text-red-400 rounded-xl border border-red-500/30">
                          <Flame className="w-5 h-5" />
                        </span>
                      </div>
                      <p className="text-yellow-400 font-black tracking-widest text-xs uppercase mb-1">
                        WPISZ NA CZACIE: <span className="bg-yellow-400/20 px-2 py-0.5 rounded text-white border border-yellow-400/40">!join</span> LUB <span className="bg-yellow-400/20 px-2 py-0.5 rounded text-white border border-yellow-400/40">!dolacz</span>
                      </p>
                      <p className="text-white/40 text-[10px] font-bold uppercase tracking-wider">
                        Aby zrezygnować wpisz <span className="text-white/70">!leave</span>. Po starcie meczu zapisy zostają zablokowane!
                      </p>
                    </div>

                    {/* Streamer Quick Management Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 mt-5 pt-4 border-t border-white/10">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-white/70">
                          ZAPISANYCH DO MECZU:
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-black border ${
                          teamLobbyPlayers.length >= 2 
                            ? 'bg-green-500/20 text-green-400 border-green-500/30' 
                            : 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
                        }`}>
                          {teamLobbyPlayers.length} GRACZY
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isDevAuthorized && (
                          <button
                            onClick={addTestPlayer}
                            className="px-3 py-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 rounded-xl text-[10px] font-black text-cyan-400 hover:text-cyan-300 transition-all flex items-center gap-1.5 active:scale-95 shadow-[0_0_10px_rgba(6,182,212,0.15)] cursor-pointer"
                            title="Opcja deweloperska: dodaje gracza testowego do poczekalni"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            + DODAJ GRACZA TESTOWEGO
                          </button>
                        )}
                        {teamLobbyPlayers.length > 0 && (
                          <button
                            onClick={() => {
                              setTeamLobbyPlayers([]);
                              setBlueTeam([]);
                              setRedTeam([]);
                            }}
                            className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-xl text-[10px] font-black text-red-400 hover:text-red-300 transition-all active:scale-95 cursor-pointer"
                          >
                            WYCZYŚĆ POCZEKALNIĘ
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Sekcja 2: Lista graczy w poczekalni i losowanie */}
                  <div className="p-6 flex flex-col items-center">
                    <div className="w-full flex items-center justify-between mb-4">
                      <span className="text-[10px] font-black tracking-widest text-text-secondary uppercase">
                        LISTA GRACZY W POCZEKALNI:
                      </span>
                      <span className="text-[10px] font-bold text-yellow-400/80 bg-yellow-400/10 px-2 py-0.5 rounded border border-yellow-400/20">
                        PRAWY KLIK = PRZYDZIAŁ DO DRUŻYNY
                      </span>
                    </div>

                    {teamLobbyPlayers.length === 0 ? (
                      <div className="py-12 flex flex-col items-center justify-center text-center text-white/30 space-y-2">
                        <Users className="w-10 h-10 stroke-1" />
                        <p className="text-xs font-bold uppercase tracking-wider">
                          Czekam na graczy z czatu...
                        </p>
                        <p className="text-[10px] text-white/20">
                          {isDevAuthorized 
                            ? "Wpisz !join na czacie lub kliknij przycisk „+ Dodaj gracza testowego” powyżej." 
                            : "Wpisz !join na czacie Twitch, aby dołączyć do gry drużynowej."}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap justify-center gap-2 mb-3 max-h-56 overflow-y-auto p-2 w-full custom-scrollbar">
                          {teamLobbyPlayers.map((player) => (
                            <div 
                              key={player}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setLobbyContextMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  player,
                                  source: 'unassigned'
                                });
                              }}
                              className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-yellow-500/40 rounded-xl flex items-center gap-2 group transition-all select-none shadow-sm cursor-context-menu"
                              title="Prawy klik: wybierz drużynę"
                            >
                              <span className="w-2 h-2 rounded-full bg-green-400 shadow-[0_0_6px_#4ade80]" />
                              <span className="text-xs font-bold text-white">{player}</span>
                              <div className="flex items-center gap-1 ml-1 opacity-60 group-hover:opacity-100 transition-opacity">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    movePlayerToTeam(player, 'blue');
                                    showFeedback(`${player} przydzielony do Niebieskich!`, "success");
                                  }}
                                  title="Przydziel do Drużyny Niebieskiej"
                                  className="p-1 text-blue-400 hover:text-white hover:bg-blue-600/40 rounded transition-all cursor-pointer"
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    movePlayerToTeam(player, 'red');
                                    showFeedback(`${player} przydzielony do Czerwonych!`, "success");
                                  }}
                                  title="Przydziel do Drużyny Czerwonej"
                                  className="p-1 text-red-400 hover:text-white hover:bg-red-600/40 rounded transition-all cursor-pointer"
                                >
                                  <Flame className="w-3.5 h-3.5" />
                                </button>
                                <button 
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removePlayerFromLobby(player);
                                  }}
                                  title="Usuń z gry"
                                  className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        <p className="text-[10px] text-white/40 mb-4 flex items-center gap-1.5 text-center">
                          <Lightbulb className="w-3.5 h-3.5 text-yellow-400 shrink-0" />
                          <span>Kliknij prawym przyciskiem myszy na gracza lub użyj ikon przy nicku, aby ręcznie przypisać do drużyny!</span>
                        </p>
                      </>
                    )}

                    <button
                      disabled={teamLobbyPlayers.length < 2}
                      onClick={shuffleTeams}
                      className={`w-full py-4 rounded-xl font-black text-xs tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95 flex items-center justify-center gap-2
                        ${teamLobbyPlayers.length >= 2 
                          ? 'bg-gradient-to-r from-blue-600 via-purple-600 to-red-600 hover:from-blue-500 hover:to-red-500 text-white shadow-[0_0_20px_rgba(147,51,234,0.4)] cursor-pointer' 
                          : 'bg-neutral-800 text-neutral-600 cursor-not-allowed opacity-50'
                        }
                      `}
                    >
                      <Shuffle className="w-4 h-4" />
                      ROZLOSUJ DRUŻYNY (50 / 50)
                    </button>
                    {teamLobbyPlayers.length < 2 && (
                      <span className="text-[9px] font-bold text-yellow-500/80 uppercase tracking-widest mt-2">
                        Wymagane minimum 2 osoby w poczekalni, aby rozlosować składy.
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                /* TEAMS DIVIDED VIEW (Roster cards) */
                <div className="w-full flex flex-col gap-4">
                  {/* Nagłówek rekrutacji dla widoku podzielonych drużyn */}
                  <div className="w-full bg-gradient-to-r from-blue-950/40 via-purple-950/30 to-red-950/40 border border-white/10 rounded-2xl p-4 shadow-xl backdrop-blur-md flex flex-wrap items-center justify-between gap-3 text-center sm:text-left">
                    <div className="flex items-center gap-2.5">
                      <div className="p-1.5 rounded-lg bg-blue-500/20 text-blue-400 border border-blue-500/30">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-white uppercase tracking-wider">
                            SKŁADY ROZLOSOWANE
                          </span>
                          <span className="text-[9px] px-2 py-0.5 rounded bg-green-500/20 text-green-300 border border-green-500/30 font-bold uppercase">
                            GOTOWE DO GRY
                          </span>
                        </div>
                        <p className="text-[10px] text-yellow-400 font-bold uppercase tracking-wider">
                          Nowi widzowie mogą dopisać się wpisując <span className="text-white">!join</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase text-white/60">
                        ŁĄCZNIE: {teamLobbyPlayers.length} GRACZY
                      </span>
                      {isDevAuthorized && (
                        <button
                          onClick={addTestPlayer}
                          className="px-2.5 py-1 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 rounded-lg text-[9px] font-black text-cyan-400 hover:text-cyan-300 transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          + TEST
                        </button>
                      )}
                    </div>
                  </div>
                  {/* Dedicated Unassigned / Poczekalnia Section if there are unassigned players */}
                  {unassignedPlayers.length > 0 && (
                    <div className="w-full bg-neutral-900/90 border-2 border-yellow-500/40 rounded-2xl p-4 shadow-xl flex flex-col backdrop-blur-md">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-3 border-b border-yellow-500/20">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-lg bg-yellow-500/20 border border-yellow-500/40 flex items-center justify-center text-yellow-400">
                            <Users className="w-3.5 h-3.5" />
                          </div>
                          <span className="font-black text-yellow-400 tracking-wider text-xs uppercase">
                            POCZEKALNIA / NIEPRZYDZIELENI GRACZE ({unassignedPlayers.length})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-white/50 hidden sm:inline">
                            Prawy klik na nick = menu przydziału
                          </span>
                          <button
                            onClick={distributeUnassigned}
                            className="px-2.5 py-1 bg-yellow-500/20 hover:bg-yellow-500/30 border border-yellow-500/40 rounded-lg text-[10px] font-black text-yellow-300 hover:text-yellow-200 transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
                            title="Rozlosuj tylko graczy z poczekalni po równo do Niebieskich i Czerwonych"
                          >
                            <Shuffle className="w-3 h-3" />
                            ROZLOSUJ POZOSTAŁYCH
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-1 custom-scrollbar">
                        {unassignedPlayers.map((player) => (
                          <div 
                            key={player}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setLobbyContextMenu({
                                x: e.clientX,
                                y: e.clientY,
                                player,
                                source: 'unassigned'
                              });
                            }}
                            className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-yellow-500/40 rounded-xl flex items-center gap-2 group transition-all select-none shadow-sm cursor-context-menu"
                            title="Prawy klik: wybierz drużynę"
                          >
                            <span className="w-2 h-2 rounded-full bg-yellow-400 shadow-[0_0_6px_#facc15]" />
                            <span className="text-xs font-bold text-white">{player}</span>
                            <div className="flex items-center gap-1 ml-1 opacity-70 group-hover:opacity-100 transition-opacity">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  movePlayerToTeam(player, 'blue');
                                  showFeedback(`${player} przydzielony do Niebieskich!`, "success");
                                }}
                                title="Przydziel do Drużyny Niebieskiej"
                                className="p-1 text-blue-400 hover:text-white hover:bg-blue-600/40 rounded transition-all cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  movePlayerToTeam(player, 'red');
                                  showFeedback(`${player} przydzielony do Czerwonych!`, "success");
                                }}
                                title="Przydziel do Drużyny Czerwonej"
                                className="p-1 text-red-400 hover:text-white hover:bg-red-600/40 rounded transition-all cursor-pointer"
                              >
                                <Flame className="w-3.5 h-3.5" />
                              </button>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removePlayerFromLobby(player);
                                }}
                                title="Usuń całkowicie"
                                className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Blue Team Column */}
                    <div className="bg-blue-950/20 border-2 border-blue-500/40 rounded-2xl p-5 shadow-2xl flex flex-col backdrop-blur-md">
                      <div className="flex items-center justify-between pb-3 mb-3 border-b border-blue-500/30">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-[0_0_10px_rgba(59,130,246,0.5)]">
                            <ShieldCheck className="w-4 h-4" />
                          </div>
                          <span className="font-black text-blue-400 tracking-wider text-sm uppercase">
                            DRUŻYNA NIEBIESKA
                          </span>
                        </div>
                        <span className="text-xs font-mono font-black text-blue-300 bg-blue-500/20 px-2 py-0.5 rounded-full border border-blue-500/30">
                          {blueTeam.length} GRACZY
                        </span>
                      </div>

                      <div className="space-y-1.5 min-h-[160px] max-h-[260px] overflow-y-auto custom-scrollbar pr-1">
                        {blueTeam.map((player) => (
                          <div 
                            key={player}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setLobbyContextMenu({
                                x: e.clientX,
                                y: e.clientY,
                                player,
                                source: 'blue'
                              });
                            }}
                            className="flex items-center justify-between bg-blue-900/30 hover:bg-blue-900/50 border border-blue-500/20 px-3 py-2 rounded-xl transition-colors group select-none"
                          >
                            <span className="text-xs font-bold text-white truncate max-w-[130px]">{player}</span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => revertPlayerToLobby(player)}
                                title="Wycofaj do poczekalni (lobby)"
                                className="px-2 py-1 bg-white/5 hover:bg-yellow-500/25 text-yellow-300 hover:text-yellow-100 border border-yellow-500/20 rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Do poczekalni</span>
                              </button>
                              <button
                                onClick={() => movePlayerToTeam(player, 'red')}
                                title="Przenieś do Czerwonych"
                                className="px-2 py-1 bg-white/5 hover:bg-red-600/40 text-blue-300 hover:text-white rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <span>Do Czerwonych</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => removePlayerFromLobby(player)}
                                title="Usuń całkowicie"
                                className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Red Team Column */}
                    <div className="bg-red-950/20 border-2 border-red-500/40 rounded-2xl p-5 shadow-2xl flex flex-col backdrop-blur-md">
                      <div className="flex items-center justify-between pb-3 mb-3 border-b border-red-500/30">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-red-600 flex items-center justify-center text-white shadow-[0_0_10px_rgba(239,68,68,0.5)]">
                            <Flame className="w-4 h-4" />
                          </div>
                          <span className="font-black text-red-400 tracking-wider text-sm uppercase">
                            DRUŻYNA CZERWONA
                          </span>
                        </div>
                        <span className="text-xs font-mono font-black text-red-300 bg-red-500/20 px-2 py-0.5 rounded-full border border-red-500/30">
                          {redTeam.length} GRACZY
                        </span>
                      </div>

                      <div className="space-y-1.5 min-h-[160px] max-h-[260px] overflow-y-auto custom-scrollbar pr-1">
                        {redTeam.map((player) => (
                          <div 
                            key={player}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setLobbyContextMenu({
                                x: e.clientX,
                                y: e.clientY,
                                player,
                                source: 'red'
                              });
                            }}
                            className="flex items-center justify-between bg-red-900/30 hover:bg-red-900/50 border border-red-500/20 px-3 py-2 rounded-xl transition-colors group select-none"
                          >
                            <span className="text-xs font-bold text-white truncate max-w-[130px]">{player}</span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => movePlayerToTeam(player, 'blue')}
                                title="Przenieś do Niebieskich"
                                className="px-2 py-1 bg-white/5 hover:bg-blue-600/40 text-red-300 hover:text-white rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <ArrowLeft className="w-3 h-3" />
                                <span>Do Niebieskich</span>
                              </button>
                              <button
                                onClick={() => revertPlayerToLobby(player)}
                                title="Wycofaj do poczekalni (lobby)"
                                className="px-2 py-1 bg-white/5 hover:bg-yellow-500/25 text-yellow-300 hover:text-yellow-100 border border-yellow-500/20 rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Do poczekalni</span>
                              </button>
                              <button
                                onClick={() => removePlayerFromLobby(player)}
                                title="Usuń całkowicie"
                                className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Actions Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    <button
                      onClick={shuffleTeams}
                      className="py-3 px-3 bg-white/5 hover:bg-white/10 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Shuffle className="w-4 h-4 text-yellow-400 shrink-0" />
                      <span>PRZETASUJ (50/50)</span>
                    </button>
                    <button
                      onClick={revertAllToLobby}
                      title="Wycofaj wszystkich z drużyn z powrotem do poczekalni bez usuwania graczy"
                      className="py-3 px-3 bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-300 hover:text-yellow-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all border border-yellow-500/20 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4 text-yellow-400 shrink-0" />
                      <span>DO POCZEKALNI</span>
                    </button>
                    <button
                      disabled={!isConnected || blueTeam.length === 0 || redTeam.length === 0}
                      onClick={startTeamGame}
                      title={!isConnected ? "Najpierw połącz bota z kontem Twitch" : undefined}
                      className={`sm:col-span-2 md:col-span-2 py-3.5 rounded-xl font-black text-sm tracking-[0.2em] uppercase transition-all shadow-2xl active:scale-95 flex items-center justify-center gap-2
                        ${isConnected && blueTeam.length > 0 && redTeam.length > 0
                          ? 'bg-gradient-to-r from-blue-600 via-purple-600 to-red-600 hover:from-blue-500 hover:to-red-500 text-white shadow-[0_0_25px_rgba(230,57,70,0.5)] cursor-pointer'
                          : 'bg-neutral-800 text-neutral-600 cursor-not-allowed opacity-50'
                        }
                      `}
                    >
                      <Swords className="w-5 h-5 text-yellow-300" />
                      {!isConnected ? "POŁĄCZ BOTA Z TWITCH, ABY GRAĆ" : "START MECZU DRUŻYNOWEGO"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* HOLIDAY MODE CONTENT (DZIECI vs GRINCH) */}
          {gameMode === 'holiday' && (
            <div className="w-full flex flex-col gap-6">
              {/* Holiday Mode Compact Rules Card (NO BONUSES / PENALTIES) */}
              <div className="w-full bg-gradient-to-br from-[#0F281A]/95 via-[#091810]/95 to-[#220B0E]/95 border border-yellow-500/30 rounded-2xl p-5 shadow-2xl backdrop-blur-md flex flex-col gap-4 text-left">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-yellow-500/20">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-red-600/25 text-yellow-300 border border-yellow-400/40 shadow-[0_0_15px_rgba(250,204,21,0.2)]">
                      <Gift className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-xs md:text-sm font-black uppercase text-white tracking-wider">
                          TRYB ŚWIĄTECZNY: DZIECI vs GRINCH
                        </h3>
                        <span className="text-[9px] px-2 py-0.5 rounded-full bg-yellow-400/20 text-yellow-300 border border-yellow-400/40 font-mono font-bold">
                          CEL: 10 PREZENTÓW
                        </span>
                      </div>
                      <p className="text-[10px] text-emerald-200/70 font-bold uppercase tracking-wider">
                        Dwie niezależne liny od Mikołaja • Zrzut prezentu na 15 PKT • Bez bonusów i kar
                      </p>
                    </div>
                  </div>
                  <div className="px-2.5 py-1 rounded-lg bg-black/40 border border-white/10 text-[9px] font-black uppercase tracking-wider text-yellow-300">
                    BEZ BONUSÓW I KAR
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                  <div className="bg-black/35 border border-red-500/25 rounded-xl p-3.5 flex flex-col gap-1">
                    <span className="text-[10px] font-black text-yellow-300 uppercase tracking-wider">🎅 1. NIEZALEŻNE LINY (0 → 15)</span>
                    <p className="text-white/75 leading-relaxed">
                      Od Mikołaja biegną <span className="text-white font-bold">dwie osobne liny</span>. Słowo ładuje tylko Waszą linę (<span className="text-yellow-200 font-bold">litery × 0.5</span>) do <span className="text-white font-bold">15 PKT</span> – bez cofania przeciwnika!
                    </p>
                  </div>
                  <div className="bg-black/35 border border-yellow-500/25 rounded-xl p-3.5 flex flex-col gap-1">
                    <span className="text-[10px] font-black text-yellow-300 uppercase tracking-wider">🎁 2. PREZENT + 50% + 10s</span>
                    <p className="text-white/75 leading-relaxed">
                      Pełna lina zeruje się i rzuca <span className="text-yellow-300 font-bold">Prezent</span> (<span className="text-white font-bold">50% liter</span>, <span className="text-white font-bold">10s</span> tylko dla Was). Brak wolnego pola? Przechodzi na następną rundę!
                    </p>
                  </div>
                  <div className="bg-black/35 border border-emerald-500/25 rounded-xl p-3.5 flex flex-col gap-1">
                    <span className="text-[10px] font-black text-emerald-300 uppercase tracking-wider">🏆 3. CEL 10 PREZENTÓW & 🪨 WĘGIEL</span>
                    <p className="text-white/75 leading-relaxed">
                      Pierwsza drużyna z <span className="text-white font-bold">10 Prezentami</span> wygrywa! Uważajcie na <span className="text-stone-300 font-bold">1× 🪨 Węgiel</span> co rundę – cofa linę (min. 0).
                    </p>
                  </div>
                  <div className="bg-black/35 border border-cyan-400/25 rounded-xl p-3.5 flex flex-col gap-1">
                    <span className="text-[10px] font-black text-cyan-300 uppercase tracking-wider">❄️ 4. PŁATKI ŚNIEGU & !snow</span>
                    <p className="text-white/75 leading-relaxed">
                      Łapcie spadające <span className="text-cyan-200 font-bold">❄️ Płatki</span> (4 = <span className="text-white font-bold">⚪ Śnieżka</span>). Od <span className="text-yellow-300 font-bold">2. rundy</span> MVP drużyny używa <span className="text-cyan-300 font-mono font-bold">!snow</span>, by zamrozić najdłuższe słowo na całą rundę!
                    </p>
                  </div>
                </div>
              </div>

              {/* Poczekalnia / Podział drużyn Dzieci vs Grinch */}
              {blueTeam.length === 0 && redTeam.length === 0 ? (
                <div className="w-full bg-bg-card border border-yellow-500/30 rounded-2xl shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
                  <div className="w-full bg-gradient-to-r from-red-950/60 via-[#0E261A]/80 to-emerald-950/60 border-b border-yellow-500/20 p-6 relative overflow-hidden text-center">
                    <div className="flex flex-col items-center">
                      <div className="flex items-center gap-3 mb-2">
                        <span className="p-2 bg-red-500/20 text-yellow-300 rounded-xl border border-yellow-400/40">
                          <Gift className="w-5 h-5" />
                        </span>
                        <span className="font-black italic text-xl md:text-2xl tracking-tighter text-white uppercase">
                          POCZEKALNIA: DZIECI vs GRINCH
                        </span>
                        <span className="p-2 bg-emerald-500/20 text-lime-300 rounded-xl border border-emerald-500/40">
                          <Ghost className="w-5 h-5" />
                        </span>
                      </div>
                      <p className="text-yellow-400 font-black tracking-widest text-xs uppercase mb-1">
                        WPISZ NA CZACIE: <span className="bg-yellow-400/20 px-2 py-0.5 rounded text-white border border-yellow-400/40">!join</span> LUB <span className="bg-yellow-400/20 px-2 py-0.5 rounded text-white border border-yellow-400/40">!dolacz</span>
                      </p>
                      <p className="text-white/45 text-[10px] font-bold uppercase tracking-wider">
                        Aby zrezygnować wpisz <span className="text-white/75">!leave</span>. Rozlosuj drużyny Dzieci i Grincha poniżej!
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 mt-5 pt-4 border-t border-white/10">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-white/70">
                          ZAPISANYCH DO MECZU:
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-black border ${
                          teamLobbyPlayers.length >= 2 
                            ? 'bg-green-500/20 text-green-400 border-green-500/30' 
                            : 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
                        }`}>
                          {teamLobbyPlayers.length} GRACZY
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isDevAuthorized && (
                          <button
                            onClick={addTestPlayer}
                            className="px-3 py-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 rounded-xl text-[10px] font-black text-cyan-400 hover:text-cyan-300 transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            + DODAJ GRACZA TESTOWEGO
                          </button>
                        )}
                        {teamLobbyPlayers.length > 0 && (
                          <button
                            onClick={() => {
                              setTeamLobbyPlayers([]);
                              setBlueTeam([]);
                              setRedTeam([]);
                            }}
                            className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-xl text-[10px] font-black text-red-400 hover:text-red-300 transition-all active:scale-95 cursor-pointer"
                          >
                            WYCZYŚĆ POCZEKALNIĘ
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="p-6 flex flex-col items-center">
                    <div className="w-full flex items-center justify-between mb-4">
                      <span className="text-[10px] font-black tracking-widest text-text-secondary uppercase">
                        LISTA GRACZY W POCZEKALNI:
                      </span>
                      <span className="text-[10px] font-bold text-yellow-400/80 bg-yellow-400/10 px-2 py-0.5 rounded border border-yellow-400/20">
                        PRAWY KLIK = PRZYDZIAŁ DO DRUŻYNY
                      </span>
                    </div>

                    {teamLobbyPlayers.length === 0 ? (
                      <div className="py-12 flex flex-col items-center justify-center text-center text-white/30 space-y-2">
                        <Gift className="w-10 h-10 stroke-1 text-yellow-400/50" />
                        <p className="text-xs font-bold uppercase tracking-wider">
                          Czekam na graczy z czatu...
                        </p>
                        <p className="text-[10px] text-white/25">
                          {isDevAuthorized 
                            ? "Wpisz !join na czacie lub kliknij przycisk „+ Dodaj gracza testowego” powyżej." 
                            : "Wpisz !join na czacie Twitch, aby dołączyć do świątecznej bitwy."}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap justify-center gap-2 mb-3 max-h-56 overflow-y-auto p-2 w-full custom-scrollbar">
                          {teamLobbyPlayers.map((player) => (
                            <div 
                              key={player}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setLobbyContextMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  player,
                                  source: 'unassigned'
                                });
                              }}
                              className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-yellow-500/40 rounded-xl flex items-center gap-2 group transition-all select-none shadow-sm cursor-context-menu"
                            >
                              <span className="w-2 h-2 rounded-full bg-yellow-400 shadow-[0_0_6px_#facc15]" />
                              <span className="text-xs font-bold text-white">{player}</span>
                              <div className="flex items-center gap-1 ml-1 opacity-60 group-hover:opacity-100 transition-opacity">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    movePlayerToTeam(player, 'blue');
                                    showFeedback(`${player} przydzielony do Dzieci! 🎄`, "success");
                                  }}
                                  title="Przydziel do Dzieci"
                                  className="p-1 text-yellow-300 hover:text-white hover:bg-red-600/50 rounded transition-all cursor-pointer"
                                >
                                  <Gift className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    movePlayerToTeam(player, 'red');
                                    showFeedback(`${player} przydzielony do Grincha! 💚`, "success");
                                  }}
                                  title="Przydziel do Grincha"
                                  className="p-1 text-lime-400 hover:text-white hover:bg-emerald-600/50 rounded transition-all cursor-pointer"
                                >
                                  <Ghost className="w-3.5 h-3.5" />
                                </button>
                                <button 
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removePlayerFromLobby(player);
                                  }}
                                  title="Usuń z gry"
                                  className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    <button
                      disabled={teamLobbyPlayers.length < 2}
                      onClick={shuffleTeams}
                      className={`w-full py-4 rounded-xl font-black text-xs tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95 flex items-center justify-center gap-2
                        ${teamLobbyPlayers.length >= 2 
                          ? 'bg-gradient-to-r from-red-600 via-yellow-500 to-emerald-600 hover:from-red-500 hover:to-emerald-500 text-white shadow-[0_0_20px_rgba(250,204,21,0.35)] cursor-pointer' 
                          : 'bg-neutral-800 text-neutral-600 cursor-not-allowed opacity-50'
                        }
                      `}
                    >
                      <Shuffle className="w-4 h-4" />
                      ROZLOSUJ: DZIECI vs GRINCH (50 / 50)
                    </button>
                    {teamLobbyPlayers.length < 2 && (
                      <span className="text-[9px] font-bold text-yellow-500/80 uppercase tracking-widest mt-2">
                        Wymagane minimum 2 osoby w poczekalni, aby rozlosować składy.
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="w-full flex flex-col gap-4">
                  <div className="w-full bg-gradient-to-r from-red-950/50 via-[#0E261A]/60 to-emerald-950/50 border border-yellow-500/25 rounded-2xl p-4 shadow-xl backdrop-blur-md flex flex-wrap items-center justify-between gap-3 text-center sm:text-left">
                    <div className="flex items-center gap-2.5">
                      <div className="p-1.5 rounded-lg bg-red-500/20 text-yellow-300 border border-yellow-400/30">
                        <Gift className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-white uppercase tracking-wider">
                            SKŁADY ŚWIĄTECZNE GOTOWE
                          </span>
                          <span className="text-[9px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold uppercase">
                            CEL: 10 PREZENTÓW
                          </span>
                        </div>
                        <p className="text-[10px] text-yellow-400 font-bold uppercase tracking-wider">
                          Nowi widzowie mogą dopisać się wpisując <span className="text-white">!join</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase text-white/60">
                        ŁĄCZNIE: {teamLobbyPlayers.length} GRACZY
                      </span>
                      {isDevAuthorized && (
                        <button
                          onClick={addTestPlayer}
                          className="px-2.5 py-1 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 rounded-lg text-[9px] font-black text-cyan-400 hover:text-cyan-300 transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          + TEST
                        </button>
                      )}
                    </div>
                  </div>

                  {unassignedPlayers.length > 0 && (
                    <div className="w-full bg-neutral-900/90 border-2 border-yellow-500/40 rounded-2xl p-4 shadow-xl flex flex-col backdrop-blur-md">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-3 border-b border-yellow-500/20">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-lg bg-yellow-500/20 border border-yellow-500/40 flex items-center justify-center text-yellow-400">
                            <Users className="w-3.5 h-3.5" />
                          </div>
                          <span className="font-black text-yellow-400 tracking-wider text-xs uppercase">
                            POCZEKALNIA / NIEPRZYDZIELENI ({unassignedPlayers.length})
                          </span>
                        </div>
                        <button
                          onClick={distributeUnassigned}
                          className="px-2.5 py-1 bg-yellow-500/20 hover:bg-yellow-500/30 border border-yellow-500/40 rounded-lg text-[10px] font-black text-yellow-300 hover:text-yellow-200 transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
                        >
                          <Shuffle className="w-3 h-3" />
                          ROZLOSUJ POZOSTAŁYCH
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-1 custom-scrollbar">
                        {unassignedPlayers.map((player) => (
                          <div 
                            key={player}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setLobbyContextMenu({ x: e.clientX, y: e.clientY, player, source: 'unassigned' });
                            }}
                            className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-yellow-500/40 rounded-xl flex items-center gap-2 group transition-all select-none shadow-sm cursor-context-menu"
                          >
                            <span className="w-2 h-2 rounded-full bg-yellow-400 shadow-[0_0_6px_#facc15]" />
                            <span className="text-xs font-bold text-white">{player}</span>
                            <div className="flex items-center gap-1 ml-1 opacity-70 group-hover:opacity-100 transition-opacity">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  movePlayerToTeam(player, 'blue');
                                  showFeedback(`${player} przydzielony do Dzieci! 🎄`, "success");
                                }}
                                title="Przydziel do Dzieci"
                                className="p-1 text-yellow-300 hover:text-white hover:bg-red-600/50 rounded transition-all cursor-pointer"
                              >
                                <Gift className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  movePlayerToTeam(player, 'red');
                                  showFeedback(`${player} przydzielony do Grincha! 💚`, "success");
                                }}
                                title="Przydziel do Grincha"
                                className="p-1 text-lime-400 hover:text-white hover:bg-emerald-600/50 rounded transition-all cursor-pointer"
                              >
                                <Ghost className="w-3.5 h-3.5" />
                              </button>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removePlayerFromLobby(player);
                                }}
                                title="Usuń całkowicie"
                                className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Dzieci Column (stored in blueTeam) */}
                    <div className="bg-red-950/25 border-2 border-red-500/45 rounded-2xl p-5 shadow-2xl flex flex-col backdrop-blur-md">
                      <div className="flex items-center justify-between pb-3 mb-3 border-b border-red-500/30">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-red-600 flex items-center justify-center text-yellow-200 shadow-[0_0_10px_rgba(239,68,68,0.5)]">
                            <Gift className="w-4 h-4" />
                          </div>
                          <span className="font-black text-red-300 tracking-wider text-sm uppercase">
                            🎄 DRUŻYNA DZIECI
                          </span>
                        </div>
                        <span className="text-xs font-mono font-black text-yellow-200 bg-red-500/20 px-2 py-0.5 rounded-full border border-yellow-400/30">
                          {blueTeam.length} GRACZY
                        </span>
                      </div>

                      <div className="space-y-1.5 min-h-[160px] max-h-[260px] overflow-y-auto custom-scrollbar pr-1">
                        {blueTeam.map((player) => (
                          <div 
                            key={player}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setLobbyContextMenu({ x: e.clientX, y: e.clientY, player, source: 'blue' });
                            }}
                            className="flex items-center justify-between bg-red-900/30 hover:bg-red-900/50 border border-red-500/25 px-3 py-2 rounded-xl transition-colors group select-none"
                          >
                            <span className="text-xs font-bold text-white truncate max-w-[130px]">{player}</span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => revertPlayerToLobby(player)}
                                title="Wycofaj do poczekalni"
                                className="px-2 py-1 bg-white/5 hover:bg-yellow-500/25 text-yellow-300 hover:text-yellow-100 border border-yellow-500/20 rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Do poczekalni</span>
                              </button>
                              <button
                                onClick={() => movePlayerToTeam(player, 'red')}
                                title="Przenieś do Grincha"
                                className="px-2 py-1 bg-white/5 hover:bg-emerald-600/40 text-lime-300 hover:text-white rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <span>Do Grincha</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => removePlayerFromLobby(player)}
                                title="Usuń całkowicie"
                                className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Grinch Column (stored in redTeam) */}
                    <div className="bg-emerald-950/30 border-2 border-emerald-500/45 rounded-2xl p-5 shadow-2xl flex flex-col backdrop-blur-md">
                      <div className="flex items-center justify-between pb-3 mb-3 border-b border-emerald-500/30">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-emerald-600 flex items-center justify-center text-lime-200 shadow-[0_0_10px_rgba(34,197,94,0.5)]">
                            <Ghost className="w-4 h-4" />
                          </div>
                          <span className="font-black text-lime-300 tracking-wider text-sm uppercase">
                            💚 DRUŻYNA GRINCHA
                          </span>
                        </div>
                        <span className="text-xs font-mono font-black text-lime-200 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-lime-400/30">
                          {redTeam.length} GRACZY
                        </span>
                      </div>

                      <div className="space-y-1.5 min-h-[160px] max-h-[260px] overflow-y-auto custom-scrollbar pr-1">
                        {redTeam.map((player) => (
                          <div 
                            key={player}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setLobbyContextMenu({ x: e.clientX, y: e.clientY, player, source: 'red' });
                            }}
                            className="flex items-center justify-between bg-emerald-900/30 hover:bg-emerald-900/50 border border-emerald-500/25 px-3 py-2 rounded-xl transition-colors group select-none"
                          >
                            <span className="text-xs font-bold text-white truncate max-w-[130px]">{player}</span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => movePlayerToTeam(player, 'blue')}
                                title="Przenieś do Dzieci"
                                className="px-2 py-1 bg-white/5 hover:bg-red-600/40 text-yellow-200 hover:text-white rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <ArrowLeft className="w-3 h-3" />
                                <span>Do Dzieci</span>
                              </button>
                              <button
                                onClick={() => revertPlayerToLobby(player)}
                                title="Wycofaj do poczekalni"
                                className="px-2 py-1 bg-white/5 hover:bg-yellow-500/25 text-yellow-300 hover:text-yellow-100 border border-yellow-500/20 rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Do poczekalni</span>
                              </button>
                              <button
                                onClick={() => removePlayerFromLobby(player)}
                                title="Usuń całkowicie"
                                className="p-1 text-white/40 hover:text-red-400 transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Actions Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    <button
                      onClick={shuffleTeams}
                      className="py-3 px-3 bg-white/5 hover:bg-white/10 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Shuffle className="w-4 h-4 text-yellow-400 shrink-0" />
                      <span>PRZETASUJ (50/50)</span>
                    </button>
                    <button
                      onClick={revertAllToLobby}
                      className="py-3 px-3 bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-300 hover:text-yellow-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all border border-yellow-500/20 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4 text-yellow-400 shrink-0" />
                      <span>DO POCZEKALNI</span>
                    </button>
                    <button
                      disabled={!isConnected || blueTeam.length === 0 || redTeam.length === 0}
                      onClick={startHolidayGame}
                      title={!isConnected ? "Najpierw połącz bota z kontem Twitch" : undefined}
                      className={`sm:col-span-2 md:col-span-2 py-3.5 rounded-xl font-black text-sm tracking-[0.2em] uppercase transition-all shadow-2xl active:scale-95 flex items-center justify-center gap-2
                        ${isConnected && blueTeam.length > 0 && redTeam.length > 0
                          ? 'bg-gradient-to-r from-red-600 via-yellow-500 to-emerald-600 hover:from-red-500 hover:to-emerald-500 text-white shadow-[0_0_25px_rgba(250,204,21,0.45)] cursor-pointer'
                          : 'bg-neutral-800 text-neutral-600 cursor-not-allowed opacity-50'
                        }
                      `}
                    >
                      <Gift className="w-5 h-5 text-yellow-200" />
                      {!isConnected ? "POŁĄCZ BOTA Z TWITCH, ABY GRAĆ" : "START: DZIECI vs GRINCH"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Shared Context Menu & Bottom Navigation Bar for Teams & Holiday Mode */}
          {(gameMode === 'teams' || gameMode === 'holiday') && (
            <>
              <AnimatePresence>
                {lobbyContextMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-[100]"
                      onClick={() => setLobbyContextMenu(null)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setLobbyContextMenu(null);
                      }}
                    />
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={{ duration: 0.12 }}
                      style={{
                        left: Math.min(lobbyContextMenu.x, (typeof window !== 'undefined' ? window.innerWidth : 1000) - 230),
                        top: Math.min(lobbyContextMenu.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 190),
                      }}
                      className="fixed z-[101] w-56 bg-[#18181c] border border-white/20 rounded-xl shadow-[0_12px_36px_rgba(0,0,0,0.85)] p-1.5 flex flex-col gap-1 backdrop-blur-xl"
                    >
                      <div className="px-3 py-1.5 border-b border-white/10 flex items-center justify-between">
                        <span className="text-xs font-black text-white truncate max-w-[130px]">{lobbyContextMenu.player}</span>
                        <span className="text-[9px] font-bold text-white/40 uppercase">
                          {lobbyContextMenu.source === 'unassigned'
                            ? 'POCZEKALNIA'
                            : lobbyContextMenu.source === 'blue'
                              ? (gameMode === 'holiday' ? 'DZIECI' : 'NIEBIESCY')
                              : (gameMode === 'holiday' ? 'GRINCH' : 'CZERWONI')}
                        </span>
                      </div>

                      {lobbyContextMenu.source !== 'blue' && (
                        <button
                          onClick={() => {
                            movePlayerToTeam(lobbyContextMenu.player, 'blue');
                            setLobbyContextMenu(null);
                            showFeedback(
                              gameMode === 'holiday'
                                ? `${lobbyContextMenu.player} przydzielony do Dzieci! 🎄`
                                : `${lobbyContextMenu.player} przydzielony do Drużyny Niebieskiej!`,
                              "success"
                            );
                          }}
                          className={`w-full px-3 py-2 text-left text-xs font-bold rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
                            gameMode === 'holiday'
                              ? 'text-yellow-300 hover:text-white hover:bg-red-600/35'
                              : 'text-blue-400 hover:text-white hover:bg-blue-600/30'
                          }`}
                        >
                          {gameMode === 'holiday' ? (
                            <Gift className="w-4 h-4 text-yellow-300 shrink-0" />
                          ) : (
                            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
                          )}
                          <span>
                            {lobbyContextMenu.source === 'red'
                              ? (gameMode === 'holiday' ? 'Przenieś do Dzieci' : 'Przenieś do Niebieskich')
                              : (gameMode === 'holiday' ? 'Przydziel do Dzieci' : 'Przydziel do Niebieskich')}
                          </span>
                        </button>
                      )}

                      {lobbyContextMenu.source !== 'red' && (
                        <button
                          onClick={() => {
                            movePlayerToTeam(lobbyContextMenu.player, 'red');
                            setLobbyContextMenu(null);
                            showFeedback(
                              gameMode === 'holiday'
                                ? `${lobbyContextMenu.player} przydzielony do Grincha! 💚`
                                : `${lobbyContextMenu.player} przydzielony do Drużyny Czerwonej!`,
                              "success"
                            );
                          }}
                          className={`w-full px-3 py-2 text-left text-xs font-bold rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
                            gameMode === 'holiday'
                              ? 'text-lime-400 hover:text-white hover:bg-emerald-600/35'
                              : 'text-red-400 hover:text-white hover:bg-red-600/30'
                          }`}
                        >
                          {gameMode === 'holiday' ? (
                            <Ghost className="w-4 h-4 text-lime-400 shrink-0" />
                          ) : (
                            <Flame className="w-4 h-4 text-red-400 shrink-0" />
                          )}
                          <span>
                            {lobbyContextMenu.source === 'blue'
                              ? (gameMode === 'holiday' ? 'Przenieś do Grincha' : 'Przenieś do Czerwonych')
                              : (gameMode === 'holiday' ? 'Przydziel do Grincha' : 'Przydziel do Czerwonych')}
                          </span>
                        </button>
                      )}

                      {lobbyContextMenu.source !== 'unassigned' && (
                        <button
                          onClick={() => {
                            revertPlayerToLobby(lobbyContextMenu.player);
                            setLobbyContextMenu(null);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-bold text-yellow-400 hover:text-white hover:bg-yellow-500/20 rounded-lg flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4 text-yellow-400 shrink-0" />
                          <span>Wycofaj do poczekalni</span>
                        </button>
                      )}

                      <div className="h-[1px] bg-white/10 my-0.5" />
                      <button
                        onClick={() => {
                          removePlayerFromLobby(lobbyContextMenu.player);
                          setLobbyContextMenu(null);
                          showFeedback(`${lobbyContextMenu.player} usunięty z gry`, "hazard");
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-bold text-neutral-400 hover:text-red-400 hover:bg-red-500/20 rounded-lg flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4 text-red-400 shrink-0" />
                        <span>Usuń całkowicie</span>
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>

              {/* Bottom Navigation Bar */}
              <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6">
                <button
                  onClick={() => {
                    setHelpTab(gameMode === 'holiday' ? 'holiday' : 'teams');
                    setShowHelp(true);
                  }}
                  className={`w-full py-4 px-4 rounded-xl font-black text-xs tracking-wider uppercase transition-all border text-white flex items-center justify-center gap-2 group shadow-xl active:scale-95 cursor-pointer ${
                    gameMode === 'holiday'
                      ? 'bg-gradient-to-r from-red-600/25 via-yellow-500/20 to-emerald-600/25 hover:from-red-600/40 hover:to-emerald-600/40 border-yellow-500/40'
                      : 'bg-gradient-to-r from-blue-600/20 via-purple-600/20 to-red-600/20 hover:from-blue-600/35 hover:to-red-600/35 border-purple-500/40'
                  }`}
                >
                  {gameMode === 'holiday' ? (
                    <Gift className="w-4 h-4 text-yellow-300 group-hover:scale-110 transition-transform" />
                  ) : (
                    <Swords className="w-4 h-4 text-yellow-300 group-hover:scale-110 transition-transform" />
                  )}
                  <span>{gameMode === 'holiday' ? 'INSTRUKCJA: DZIECI vs GRINCH' : 'INSTRUKCJA GRY DRUŻYNOWEJ'}</span>
                </button>
                <button
                  onClick={() => setGameState('stats')}
                  className="w-full py-4 px-4 rounded-xl font-black text-xs tracking-wider uppercase transition-all bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-white flex items-center justify-center gap-2 shadow-xl active:scale-95 cursor-pointer"
                >
                  <Trophy className="w-4 h-4 text-accent-red" />
                  <span>STATYSTYKI</span>
                </button>
                <button
                  onClick={() => setShowChangelog(true)}
                  className="w-full py-4 px-4 rounded-xl font-black text-xs tracking-wider uppercase transition-all bg-white/5 hover:bg-white/10 border border-white/10 text-text-secondary hover:text-white flex items-center justify-center gap-2 shadow-xl active:scale-95 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-yellow-400" />
                  <span>CO NOWEGO (PATCH NOTES)</span>
                </button>
              </div>
            </>
          )}

          <div className="mt-8 flex justify-center">
            <span className="text-[9px] font-black tracking-widest text-neutral-600 uppercase">WERSJA: {appVersion}</span>
          </div>
        </motion.div>
        {renderGlobalOverlays()}
      </div>
    );
  }

  // --- COUNTDOWN SCREEN ---
  if (gameState === 'countdown') {
    return (
      <div className="h-screen bg-bg-main flex flex-col items-center justify-center relative overflow-hidden">
         <motion.div 
            key={countdownValue}
            initial={{ scale: 2, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            className={`relative z-10 text-[15rem] font-black italic tracking-tighter ${
              isHolidayActive
                ? 'text-yellow-400 drop-shadow-[0_0_50px_rgba(220,38,38,0.65)]'
                : 'text-accent-red drop-shadow-[0_0_50px_rgba(230,57,70,0.5)]'
            }`}
         >
            {countdownValue > 0 ? countdownValue : "GO!"}
         </motion.div>
         <motion.div 
            initial={{ width: 0 }}
            animate={{ width: "100%" }}
            transition={{ duration: 5 }}
            className={`absolute bottom-0 left-0 h-2 z-10 ${
              isHolidayActive
                ? 'bg-gradient-to-r from-red-600 via-yellow-400 to-emerald-500'
                : 'bg-accent-red'
            }`}
         />
         <div className={`relative z-10 mt-12 text-[10px] font-black tracking-[1em] uppercase ${
           isHolidayActive ? 'text-emerald-200/80' : 'text-text-secondary opacity-50'
         }`}>
            PRZECHODZENIE DO PANELU GRY...
         </div>
         {renderGlobalOverlays()}
      </div>
    );
  }

  // --- STATISTICS SCREEN ---
  if (gameState === 'stats') {
    const sortedByPoints = (Object.entries(globalStats) as [string, UserStats][]).sort((a, b) => b[1].points - a[1].points);
    const sortedByRoundWins = (Object.entries(globalStats) as [string, UserStats][]).sort((a, b) => (b[1].roundWins || 0) - (a[1].roundWins || 0));
    const sortedByGameWins = (Object.entries(globalStats) as [string, UserStats][]).sort((a, b) => (b[1].gameWins || 0) - (a[1].gameWins || 0));
    const sortedByMaster = (Object.entries(globalStats) as [string, UserStats][]).sort((a, b) => (b[1].masterWordWins || 0) - (a[1].masterWordWins || 0));
    const sortedByStreaks = (Object.entries(globalStats) as [string, UserStats][]).sort((a, b) => (b[1].maxStreak || 0) - (a[1].maxStreak || 0));
    const sortedByShields = (Object.entries(globalStats) as [string, UserStats][]).sort((a, b) => (b[1].totalShields || 0) - (a[1].totalShields || 0));
    const sortedByTeamMvp = (Object.entries(globalStats) as [string, UserStats][]).sort((a, b) => (b[1].teamMvp || 0) - (a[1].teamMvp || 0));
    const sortedByHoliday = (Object.entries(globalStats) as [string, UserStats][])
      .filter(([_, u]) => u.holidaySeasonKey === currentHolidaySeasonId && (u.holidayPoints || 0) > 0)
      .sort((a, b) => (b[1].holidayPoints || 0) - (a[1].holidayPoints || 0) || b[1].points - a[1].points);
    const globalMaxLevel = Math.max(...(Object.values(globalStats) as UserStats[]).map(s => s.maxLevelReached || 0), 0);

    const handleReset = () => {
      setGlobalStats({});
      clearStats();
      setShowResetConfirm(false);
      showFeedback("Statystyki zostały zresetowane", "success");
    };

    return (
      <div className="min-h-screen bg-bg-main text-text-primary font-sans flex flex-col items-center p-6 pt-16 pb-16 relative overflow-y-auto custom-scrollbar">
        {/* Reset Confirmation Overlay */}
        <AnimatePresence>
          {showResetConfirm && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
            >
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-bg-card border border-accent-red/30 p-8 rounded-3xl max-w-sm w-full text-center shadow-[0_0_50px_rgba(230,57,70,0.2)]"
              >
                <div className="w-16 h-16 bg-accent-red/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
                  <AlertCircle className="w-8 h-8 text-accent-red" />
                </div>
                <h3 className="text-xl font-black italic mb-2">CZY NA PEWNO?</h3>
                <p className="text-text-secondary text-sm mb-8">Tej operacji nie można cofnąć. Wszystkie zdobyte punkty i wygrane zostaną bezpowrotnie usunięte.</p>
                
                <div className="flex flex-col gap-3">
                  <button 
                    onClick={handleReset}
                    className="w-full bg-accent-red hover:bg-red-700 text-white py-4 rounded-xl font-black text-xs tracking-widest uppercase transition-all shadow-lg active:scale-95"
                  >
                    TAK, USUŃ WSZYSTKO
                  </button>
                  <button 
                    onClick={() => setShowResetConfirm(false)}
                    className="w-full bg-neutral-800 hover:bg-neutral-700 text-white py-4 rounded-xl font-black text-xs tracking-widest uppercase transition-all border border-neutral-700"
                  >
                    ANULUJ
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-6xl w-full z-10 flex flex-col gap-8"
        >
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <h2 className="text-5xl font-black italic tracking-tighter leading-none mb-1">GLOBALNE STATYSTYKI</h2>
              <div className="flex items-center gap-3">
                <span className="h-px w-8 bg-accent-red"></span>
                <p className="text-[10px] font-black tracking-[0.4em] text-text-secondary uppercase opacity-70">HISTORYCZNE ARCHIWUM MISTRZÓW</p>
              </div>
            </div>
            <div className="flex gap-3">
              <button 
                onClick={() => setShowResetConfirm(true)}
                title="Resetuj statystyki"
                className="p-4 bg-bg-card border border-accent-red/20 text-accent-red rounded-xl hover:bg-accent-red hover:text-white transition-all active:scale-90 group"
              >
                <Trash2 className="w-6 h-6 group-hover:rotate-12 transition-transform" />
              </button>
              <button 
                onClick={() => setGameState('lobby')}
                className="p-4 bg-bg-card border border-border-color rounded-xl hover:bg-neutral-800 transition-all active:scale-90 group"
              >
                <RotateCcw className="w-6 h-6 group-hover:-rotate-90 transition-transform duration-500" />
              </button>
            </div>
          </div>

          {/* TAB SWITCHER */}
          <div className="flex bg-bg-card border border-border-color p-1.5 rounded-2xl overflow-x-auto custom-scrollbar shadow-xl gap-1">
            {[
              { id: 'world', icon: Globe, label: 'REKORD', desc: 'Najwyższy poziom osiągnięty przez społeczność (Tylko tryb klasyczny)' },
              { id: 'points', icon: Trophy, label: 'PUNKTY', desc: 'Suma wszystkich odgadniętych liter' },
              { id: 'rounds', icon: CheckCircle2, label: 'RUNDY', desc: 'Liczba rund zakończonych na 1. miejscu' },
              { id: 'games', icon: Trophy, label: 'SESJE', desc: 'Liczba wygranych całych sesji gry' },
              { id: 'masters', icon: Crown, label: 'MISTRZ', desc: 'Pierwsze odkrycia głównego hasła poziomu' },
              { id: 'streaks', icon: Flame, label: 'SERIE', desc: 'Najdłuższa seria wygranych rund z rzędu' },
              { id: 'shields', icon: ShieldCheck, label: 'TARCZE', desc: 'Łączna liczba zebranych tarcz ochronnych' },
              { id: 'teamMvp', icon: Swords, label: 'MVP DRUŻYNY', desc: 'Tytuły MVP drużyny przyznawane najlepszym graczom Niebieskich i Czerwonych po zakończeniu meczu' },
              { id: 'holiday', icon: Snowflake, label: 'ŚWIĄTECZNY', desc: 'Sezonowy ranking edycji świątecznej — wyłącznie gracz #1 otrzymuje ikonę Czapki Mikołaja!' }
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = statsTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setStatsTab(tab.id as any)}
                  className={`flex-1 min-w-[95px] flex flex-col items-center py-4 gap-1.5 rounded-xl transition-all relative group/tab cursor-pointer ${
                    isActive 
                      ? (tab.id === 'holiday' ? 'bg-gradient-to-r from-red-600 via-yellow-500 to-emerald-600 text-white shadow-lg' : 'bg-accent-red text-white shadow-lg')
                      : 'text-text-secondary hover:bg-white/5'
                  }`}
                >
                  {/* Tooltip */}
                  <div className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 w-48 p-2.5 bg-neutral-900 border border-border-color rounded-xl text-[9px] font-bold text-text-secondary text-center z-50 pointer-events-none opacity-0 group-hover/tab:opacity-100 transition-all shadow-2xl scale-95 group-hover/tab:scale-100">
                    {tab.desc}
                    <div className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[4px] border-t-neutral-900"></div>
                  </div>

                  <Icon className={`w-6 h-6 ${isActive ? 'scale-110' : 'opacity-50 group-hover/tab:opacity-100'}`} />
                  <span className="text-[9px] font-black tracking-widest uppercase">{tab.label}</span>
                  {isActive && (
                    <motion.div 
                      layoutId="tab-active"
                      className="absolute -bottom-1 w-1.5 h-1.5 bg-white rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="min-h-[500px] flex flex-col">
            <AnimatePresence mode="wait">
              {statsTab === 'world' && (
                <motion.section 
                  key="world"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="bg-bg-card border border-border-color rounded-[3rem] overflow-hidden shadow-2xl relative group flex-1"
                >
                  <div className="absolute inset-0 bg-linear-to-tr from-accent-red/5 via-transparent to-blue-500/5 opacity-50 group-hover:opacity-100 transition-opacity" />
                  <div className="absolute -top-24 -left-24 w-64 h-64 bg-accent-red/10 blur-[100px] rounded-full" />
                  <div className="absolute -bottom-24 -right-24 w-64 h-64 bg-blue-500/10 blur-[100px] rounded-full" />
                  
                  <div className="relative p-16 flex flex-col items-center justify-center text-center h-full">
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex items-center gap-4 mb-6"
                    >
                      <div className="h-px w-12 bg-accent-red/30" />
                      <span className="text-[10px] font-black tracking-[0.5em] text-accent-red uppercase">NAJDALSZA OSIĄGNIĘTA RUNDA (TRYB KLASYCZNY)</span>
                      <div className="h-px w-12 bg-accent-red/30" />
                    </motion.div>

                    <div className="relative">
                      <motion.div 
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="text-[14rem] font-black font-mono leading-none tracking-tighter text-white drop-shadow-[0_0_30px_rgba(255,255,255,0.1)] mb-6"
                      >
                        {globalMaxLevel}
                      </motion.div>
                      <div className="absolute -left-16 top-1/2 -translate-y-1/2 text-9xl font-thin text-white/5 pointer-events-none">[</div>
                      <div className="absolute -right-16 top-1/2 -translate-y-1/2 text-9xl font-thin text-white/5 pointer-events-none">]</div>
                    </div>

                    <div className="bg-neutral-900/50 border border-white/5 px-10 py-4 rounded-2xl backdrop-blur-sm flex flex-col items-center gap-1">
                      <span className="text-sm font-black italic tracking-[0.2em] text-text-secondary uppercase">REKORD ŚWIATA • TYLKO TRYB KLASYCZNY</span>
                      <span className="text-[9px] font-bold tracking-widest text-white/30 uppercase">*Rundy z trybu drużynowego nie są wliczane do tego rekordu</span>
                    </div>
                  </div>
                </motion.section>
              )}

              {statsTab !== 'world' && (
                <motion.div 
                  key="table"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="bg-bg-card border border-border-color rounded-2xl shadow-2xl flex flex-col overflow-hidden flex-1"
                >
                  <div className="p-6 bg-neutral-900/50 border-b border-border-color flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-black tracking-widest uppercase text-text-secondary">
                        {statsTab === 'points' && 'RANKING PUNKTÓW'}
                        {statsTab === 'rounds' && 'RANKING WYGRANYCH RUND'}
                        {statsTab === 'games' && 'RANKING WYGRANYCH SESJI'}
                        {statsTab === 'masters' && 'RANKING MISTRZÓW'}
                        {statsTab === 'streaks' && 'RANKING SERII'}
                        {statsTab === 'shields' && 'RANKING TARCOWNIKÓW'}
                        {statsTab === 'teamMvp' && 'RANKING MVP DRUŻYNY'}
                        {statsTab === 'holiday' && `SEZONOWY RANKING ŚWIĄTECZNY (${currentHolidaySeasonId})`}
                      </span>
                      <span className="text-[10px] font-bold text-text-secondary/50 uppercase">TOP 50 GRACZY</span>
                    </div>
                    <p className="text-[11px] font-bold text-text-secondary/40 italic">
                      {statsTab === 'points' && 'Łączna liczba liter odgadniętych we wszystkich słowach.'}
                      {statsTab === 'rounds' && 'Ile razy gracz był najszybszy w pojedynczej rundzie.'}
                      {statsTab === 'games' && 'Liczba zwycięstw w całych sesjach gry (najwięcej pkt na koniec).'}
                      {statsTab === 'masters' && 'Liczba odkrytych haseł głównych (tych na samej górze).'}
                      {statsTab === 'streaks' && 'Rekordowa liczba rund wygranych z rzędu przez jednego gracza.'}
                      {statsTab === 'shields' && 'Łączna liczba tarcz zdobytych we wszystkich grach.'}
                      {statsTab === 'teamMvp' && 'Tytuły MVP drużyny przyznawane najlepszym graczom Niebieskich oraz Czerwonych po zakończeniu każdej gry.'}
                      {statsTab === 'holiday' && 'Punkty zdobyte wyłącznie w trybie „Dzieci vs Grinch” podczas Edycji Świątecznej. Jedyna ikona Czapki Mikołaja trafia wyłącznie do lidera #1!'}
                    </p>
                  </div>

                  <div className="max-h-[600px] overflow-y-auto p-6 custom-scrollbar">
                    {statsTab === 'holiday' && sortedByHoliday.length > 0 && (
                      <div className="mb-4 p-4 rounded-2xl bg-gradient-to-r from-red-900/35 via-emerald-900/35 to-yellow-900/25 border border-yellow-400/40 flex items-center justify-between gap-4 shadow-lg">
                        <div className="flex items-center gap-3">
                          <div className="p-2.5 rounded-xl bg-black/40 border border-yellow-400/40">
                            <SantaHatBadge className="w-7 h-7" />
                          </div>
                          <div>
                            <div className="text-[10px] font-black uppercase tracking-widest text-yellow-300">
                              POSIADACZ CZAPKI MIKOŁAJA (#1 SEZONU)
                            </div>
                            <div className="text-xl font-black text-white">
                              {sortedByHoliday[0][1].displayName || sortedByHoliday[0][0]}
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-2xl font-mono font-black text-yellow-300">
                            {sortedByHoliday[0][1].holidayPoints || 0}
                          </div>
                          <div className="text-[9px] font-black uppercase tracking-widest text-emerald-200/70">PKT ŚWIĄTECZNYCH</div>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3">
                      {(() => {
                        let data: [string, UserStats][] = [];
                        let colorClass = "text-accent-red";
                        let valKey: keyof UserStats = "points";

                        if (statsTab === 'points') { data = sortedByPoints; colorClass = "text-yellow-500"; valKey = "points"; }
                        else if (statsTab === 'rounds') { data = sortedByRoundWins; colorClass = "text-green-400"; valKey = "roundWins"; }
                        else if (statsTab === 'games') { data = sortedByGameWins; colorClass = "text-blue-400"; valKey = "gameWins"; }
                        else if (statsTab === 'masters') { data = sortedByMaster; colorClass = "text-orange-400"; valKey = "masterWordWins"; }
                        else if (statsTab === 'streaks') { data = sortedByStreaks; colorClass = "text-purple-400"; valKey = "maxStreak"; }
                        else if (statsTab === 'shields') { data = sortedByShields; colorClass = "text-cyan-400"; valKey = "totalShields"; }
                        else if (statsTab === 'teamMvp') { 
                          data = sortedByTeamMvp.filter(([_, item]) => (item.teamMvp || 0) > 0); 
                          colorClass = "text-amber-400"; 
                          valKey = "teamMvp"; 
                        }
                        else if (statsTab === 'holiday') {
                          data = sortedByHoliday;
                          colorClass = "text-yellow-300";
                          valKey = "holidayPoints";
                        }

                        if (data.length === 0) return (
                          <div className="py-24 text-center opacity-30 text-sm font-black uppercase tracking-widest">
                            {statsTab === 'teamMvp'
                              ? 'BRAK DANYCH (ZAGRAJ I WYGRAJ MECZ DRUŻYNOWY)'
                              : statsTab === 'holiday'
                                ? 'BRAK DANYCH SEZONOWYCH (ZAGRAJ W EDYCJI ŚWIĄTECZNEJ)'
                                : 'BRAK DANYCH'}
                          </div>
                        );

                        return data.slice(0, 50).map(([key, item], idx) => (
                          <motion.div 
                            initial={{ opacity: 0, x: -15 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: idx * 0.02 }}
                            key={key} 
                            className={`flex items-center justify-between p-4 rounded-xl border transition-all group ${
                              statsTab === 'holiday' && idx === 0
                                ? 'bg-gradient-to-r from-red-950/55 via-emerald-950/55 to-black/60 border-yellow-400/50 shadow-[0_0_20px_rgba(250,204,21,0.18)]'
                                : 'bg-bg-main/40 border-white/5 hover:border-white/10'
                            }`}
                          >
                            <div className="flex items-center gap-6">
                              <span className={`text-sm font-black w-8 text-center ${idx < 3 ? colorClass : 'text-text-secondary/30'}`}>#{idx + 1}</span>
                              <div className="flex items-center gap-3">
                                {statsTab === 'holiday' && idx === 0 && (
                                  <SantaHatBadge className="w-6 h-6 shrink-0" />
                                )}
                                <UserBadges username={key} size="w-5 h-5" />
                                <div className="flex flex-col">
                                  <span className={`font-bold text-lg transition-all ${idx < 3 ? 'text-white' : 'text-text-secondary'}`}>{item.displayName || key}</span>
                                  {statsTab === 'teamMvp' && ((item.blueTeamMvp || 0) > 0 || (item.redTeamMvp || 0) > 0) && (
                                    <div className="flex items-center gap-2 mt-0.5">
                                      <span className="text-[10px] font-mono font-bold text-blue-400">
                                        Niebiescy: {item.blueTeamMvp || 0}
                                      </span>
                                      <span className="text-white/20">•</span>
                                      <span className="text-[10px] font-mono font-bold text-red-400">
                                        Czerwoni: {item.redTeamMvp || 0}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-col items-end">
                              <span className={`font-black font-mono text-4xl ${colorClass}`}>
                                {(item[valKey] as number) || 0}
                              </span>
                              <span className="text-[8px] font-black text-text-secondary/30 uppercase tracking-widest">
                                {statsTab === 'points' && 'PKT'}
                                {statsTab === 'rounds' && 'RUND'}
                                {statsTab === 'games' && 'WYGRANYCH'}
                                {statsTab === 'masters' && 'MISTRZOSTW'}
                                {statsTab === 'streaks' && 'SERIA'}
                                {statsTab === 'shields' && 'TARCZ'}
                                {statsTab === 'teamMvp' && 'TYTUŁÓW MVP'}
                                {statsTab === 'holiday' && 'PKT ŚWIĄT'}
                              </span>
                            </div>
                          </motion.div>
                        ));
                      })()}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button 
            onClick={() => setGameState('lobby')}
            className="w-full bg-accent-red hover:bg-red-700 text-white py-6 rounded-2xl font-black tracking-[0.5em] text-lg uppercase transition-all shadow-2xl active:scale-[0.98] mt-4 flex items-center justify-center gap-3"
          >
            POWRÓT DO MENU
          </button>
        </motion.div>
        {renderGlobalOverlays()}
      </div>
    );
  }
  // --- ROUND SUMMARY / LEADERBOARD SCREEN ---
  if (gameState === 'roundSummary') {
    // HOLIDAY MODE SUMMARY VIEW (DZIECI vs GRINCH)
    if (gameMode === 'holiday') {
      const allStats = Object.values(teamPlayerStats) as TeamMemberStat[];
      const childrenStats = allStats.filter(p => p.team === 'blue');
      const grinchStats = allStats.filter(p => p.team === 'red');

      const sortedChildren = [...childrenStats].sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);
      const sortedGrinch = [...grinchStats].sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);

      const childrenMvp: TeamMemberStat | null = (sortedChildren[0] && sortedChildren[0].points > 0) ? sortedChildren[0] : null;
      const grinchMvp: TeamMemberStat | null = (sortedGrinch[0] && sortedGrinch[0].points > 0) ? sortedGrinch[0] : null;

      const isHolidayWon = holidayWinner === 'children' || holidayWinner === 'grinch';

      const getHolidayPlayerTeam = (username: string): 'children' | 'grinch' | 'spectator' => {
        const u = username.toLowerCase();
        if (blueTeam.some(p => p.toLowerCase() === u)) return 'children';
        if (redTeam.some(p => p.toLowerCase() === u)) return 'grinch';
        return 'spectator';
      };

      const roundContributors = foundWords.reduce((acc, fw) => {
        acc[fw.user] = (acc[fw.user] || 0) + (fw.isCoal ? 0 : (fw.points || fw.word.length));
        return acc;
      }, {} as Record<string, number>);

      const sortedRoundContributors = (Object.entries(roundContributors) as [string, number][])
        .sort((a, b) => b[1] - a[1]);

      const roundChildrenPoints = foundWords
        .filter(fw => getHolidayPlayerTeam(fw.user) === 'children')
        .reduce((acc, fw) => acc + (fw.isCoal ? 0 : (fw.points || fw.word.length)), 0);
      const roundGrinchPoints = foundWords
        .filter(fw => getHolidayPlayerTeam(fw.user) === 'grinch')
        .reduce((acc, fw) => acc + (fw.isCoal ? 0 : (fw.points || fw.word.length)), 0);

      const allSessionPlayers = Array.from(new Set([
        ...blueTeam,
        ...redTeam,
        ...Object.keys(sessionScores)
      ])).map(name => {
        const stat = teamPlayerStats[name.toLowerCase()];
        const pts = sessionScores[name] ?? (stat?.points || 0);
        const words = stat?.wordsFound || 0;
        const team = stat ? (stat.team === 'blue' ? 'children' : 'grinch') : getHolidayPlayerTeam(name);
        return { username: name, points: pts, wordsFound: words, team };
      }).filter(p => p.points > 0 || blueTeam.includes(p.username) || redTeam.includes(p.username))
        .sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);

      return (
        <div className="min-h-screen bg-bg-main text-text-primary font-sans flex flex-col items-center p-4 pt-12 pb-16 relative overflow-y-auto custom-scrollbar">
          {isHolidayWon ? (
            holidayWinner === 'children' ? (
              <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[620px] h-[320px] bg-red-600/20 rounded-full blur-3xl pointer-events-none" />
            ) : (
              <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[620px] h-[320px] bg-emerald-600/25 rounded-full blur-3xl pointer-events-none" />
            )
          ) : (
            <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[700px] h-[350px] bg-gradient-to-r from-red-600/15 via-yellow-500/10 to-emerald-600/15 rounded-full blur-3xl pointer-events-none" />
          )}

          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-w-5xl w-full flex flex-col items-center z-10"
          >
            {/* Header */}
            <div className="flex flex-col items-center text-center mb-6">
              {isHolidayWon ? (
                holidayWinner === 'children' ? (
                  <>
                    <div className="w-20 h-20 rounded-2xl bg-red-600/25 border-2 border-yellow-400/60 flex items-center justify-center text-yellow-300 mb-3 shadow-[0_0_30px_rgba(250,204,21,0.45)]">
                      <Gift className="w-10 h-10 text-yellow-300 drop-shadow" />
                    </div>
                    <h2 className="text-4xl md:text-5xl font-black italic tracking-tighter text-yellow-300 uppercase drop-shadow-[0_0_20px_rgba(239,68,68,0.6)]">
                      🎄 DZIECI URATOWAŁY ŚWIĘTA!
                    </h2>
                    <p className="text-red-300 font-bold tracking-widest text-xs uppercase mt-1">
                      🎁 ZEBRANO {HOLIDAY_PRESENT_TARGET} / {HOLIDAY_PRESENT_TARGET} PREZENTÓW W RUNDZIE {teamRound}!
                    </p>
                  </>
                ) : (
                  <>
                    <div className="w-20 h-20 rounded-2xl bg-emerald-600/25 border-2 border-lime-400/60 flex items-center justify-center text-lime-300 mb-3 shadow-[0_0_30px_rgba(34,197,94,0.45)]">
                      <Ghost className="w-10 h-10 text-lime-300 drop-shadow" />
                    </div>
                    <h2 className="text-4xl md:text-5xl font-black italic tracking-tighter text-lime-300 uppercase drop-shadow-[0_0_20px_rgba(34,197,94,0.6)]">
                      💚 GRINCH PRZEJĄŁ ŚWIĘTA!
                    </h2>
                    <p className="text-emerald-300 font-bold tracking-widest text-xs uppercase mt-1">
                      😈 GRINCH ZGARNĄŁ {HOLIDAY_PRESENT_TARGET} / {HOLIDAY_PRESENT_TARGET} PREZENTÓW W RUNDZIE {teamRound}!
                    </p>
                  </>
                )
              ) : (
                <>
                  <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-red-600/25 via-yellow-500/20 to-emerald-600/25 border-2 border-yellow-500/50 flex items-center justify-center text-yellow-300 mb-3 shadow-[0_0_30px_rgba(234,179,8,0.35)]">
                    <Gift className="w-10 h-10 text-yellow-300 drop-shadow" />
                  </div>
                  <h2 className="text-3xl md:text-5xl font-black italic tracking-tighter text-white uppercase drop-shadow-[0_0_25px_rgba(255,255,255,0.35)]">
                    KONIEC RUNDY {teamRound} — WALKA O PREZENTY TRWA!
                  </h2>
                  <p className="text-yellow-400 font-black tracking-widest text-xs uppercase mt-1 flex items-center gap-2 flex-wrap justify-center">
                    <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                    NIKT NIE ZEBRAŁ JESZCZE {HOLIDAY_PRESENT_TARGET} PREZENTÓW. WYNIK I NIEZALEŻNE LINY PRZECHODZĄ DO RUNDY {teamRound + 1}!
                    <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                  </p>
                </>
              )}
            </div>

            {/* Presents Score & Dual Santa Ropes Carry-Over Banner */}
            <div className="w-full bg-bg-card border border-yellow-500/30 rounded-2xl p-4 shadow-xl mb-6 flex flex-col gap-3 relative overflow-hidden">
              <div className="flex flex-wrap justify-between items-center gap-2 text-xs font-black uppercase">
                <span className="text-red-300 font-mono flex items-center gap-1.5">
                  🎁 DZIECI: {holidayPresents.children} / {HOLIDAY_PRESENT_TARGET}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                  isHolidayWon 
                    ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30' 
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse'
                }`}>
                  {isHolidayWon
                    ? 'WYNIK KOŃCOWY'
                    : `🎅 LINY: 🎄 ${holidayTracks.children}/${SANTA_TRACK_THRESHOLD} • 💚 ${holidayTracks.grinch}/${SANTA_TRACK_THRESHOLD} • RUNDA ${teamRound + 1}`}
                </span>
                <span className="text-lime-300 font-mono flex items-center gap-1.5">
                  😈 GRINCH: {holidayPresents.grinch} / {HOLIDAY_PRESENT_TARGET}
                </span>
              </div>

              {!isHolidayWon && pendingHolidayPresents.length > 0 && (
                <div className="bg-yellow-500/15 border border-yellow-400/40 rounded-xl px-3 py-2 text-[10px] font-black uppercase tracking-wider text-yellow-200 flex items-center justify-center gap-2 flex-wrap">
                  <Gift className="w-3.5 h-3.5 text-yellow-300" />
                  <span>
                    PREZENTY PRZECHODZĄCE NA START RUNDY {teamRound + 1} (10s + 50% LITER):
                  </span>
                  {pendingHolidayPresents.filter(t => t === 'children').length > 0 && (
                    <span className="bg-red-600/40 border border-red-400/50 text-red-200 px-2 py-0.5 rounded-full">
                      🎄 DZIECI ×{pendingHolidayPresents.filter(t => t === 'children').length}
                    </span>
                  )}
                  {pendingHolidayPresents.filter(t => t === 'grinch').length > 0 && (
                    <span className="bg-emerald-600/40 border border-emerald-400/50 text-lime-200 px-2 py-0.5 rounded-full">
                      💚 GRINCH ×{pendingHolidayPresents.filter(t => t === 'grinch').length}
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-black/40 border border-red-500/25 rounded-xl p-2.5 flex items-center gap-1.5">
                  {Array.from({ length: HOLIDAY_PRESENT_TARGET }).map((_, i) => (
                    <div
                      key={`ch-gift-${i}`}
                      className={`h-3 flex-1 rounded-sm transition-all ${
                        i < holidayPresents.children
                          ? 'bg-gradient-to-r from-red-500 to-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.5)]'
                          : 'bg-white/10'
                      }`}
                    />
                  ))}
                </div>
                <div className="bg-black/40 border border-emerald-500/25 rounded-xl p-2.5 flex items-center gap-1.5">
                  {Array.from({ length: HOLIDAY_PRESENT_TARGET }).map((_, i) => (
                    <div
                      key={`gr-gift-${i}`}
                      className={`h-3 flex-1 rounded-sm transition-all ${
                        i < holidayPresents.grinch
                          ? 'bg-gradient-to-r from-emerald-500 to-lime-400 shadow-[0_0_8px_rgba(132,204,22,0.5)]'
                          : 'bg-white/10'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* MVP Cards */}
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div className="bg-gradient-to-br from-red-950/45 to-red-900/15 border-2 border-red-500/40 rounded-2xl p-5 shadow-2xl relative overflow-hidden backdrop-blur-md">
                <div className="absolute top-3 right-3 opacity-20">
                  <Gift className="w-20 h-20 text-yellow-400" />
                </div>
                <div className="flex items-center gap-2 mb-2">
                  <Crown className="w-5 h-5 text-yellow-400 drop-shadow" />
                  <span className="text-xs font-black tracking-widest text-red-300 uppercase">
                    LIDER DRUŻYNY DZIECI
                  </span>
                </div>
                {childrenMvp ? (
                  <div>
                    <h3 className="text-2xl md:text-3xl font-black italic text-white tracking-tight truncate">
                      {childrenMvp.username}
                    </h3>
                    <div className="flex items-center gap-3 mt-2">
                      <span className="px-2.5 py-1 bg-red-500/25 text-yellow-200 font-mono font-black text-xs rounded-lg border border-yellow-400/35">
                        +{childrenMvp.points} PKT
                      </span>
                      <span className="text-xs font-bold text-white/50 uppercase">
                        {childrenMvp.wordsFound} {childrenMvp.wordsFound === 1 ? 'HASŁO' : 'HASEŁ'}
                      </span>
                    </div>
                    {!isHolidayWon && (
                      <p className="text-[10px] font-black text-cyan-300 uppercase tracking-wider mt-2">
                        ❄️ Aktywny MVP w rundzie {teamRound + 1} (komenda !snow)
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="py-2 flex flex-col gap-1">
                    <h3 className="text-xl md:text-2xl font-black italic text-white/40 tracking-tight">
                      BRAK LIDERA
                    </h3>
                    <p className="text-xs font-bold text-white/50 uppercase tracking-wider">
                      Żaden gracz Dzieci nie zdobył jeszcze punktów (0 PKT)
                    </p>
                  </div>
                )}
              </div>

              <div className="bg-gradient-to-br from-emerald-950/45 to-emerald-900/15 border-2 border-emerald-500/40 rounded-2xl p-5 shadow-2xl relative overflow-hidden backdrop-blur-md">
                <div className="absolute top-3 right-3 opacity-20">
                  <Ghost className="w-20 h-20 text-lime-400" />
                </div>
                <div className="flex items-center gap-2 mb-2">
                  <Crown className="w-5 h-5 text-yellow-400 drop-shadow" />
                  <span className="text-xs font-black tracking-widest text-lime-300 uppercase">
                    LIDER DRUŻYNY GRINCHA
                  </span>
                </div>
                {grinchMvp ? (
                  <div>
                    <h3 className="text-2xl md:text-3xl font-black italic text-white tracking-tight truncate">
                      {grinchMvp.username}
                    </h3>
                    <div className="flex items-center gap-3 mt-2">
                      <span className="px-2.5 py-1 bg-emerald-500/25 text-lime-200 font-mono font-black text-xs rounded-lg border border-lime-400/35">
                        +{grinchMvp.points} PKT
                      </span>
                      <span className="text-xs font-bold text-white/50 uppercase">
                        {grinchMvp.wordsFound} {grinchMvp.wordsFound === 1 ? 'HASŁO' : 'HASEŁ'}
                      </span>
                    </div>
                    {!isHolidayWon && (
                      <p className="text-[10px] font-black text-cyan-300 uppercase tracking-wider mt-2">
                        ❄️ Aktywny MVP w rundzie {teamRound + 1} (komenda !snow)
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="py-2 flex flex-col gap-1">
                    <h3 className="text-xl md:text-2xl font-black italic text-white/40 tracking-tight">
                      BRAK LIDERA
                    </h3>
                    <p className="text-xs font-bold text-white/50 uppercase tracking-wider">
                      Żaden gracz Grincha nie zdobył jeszcze punktów (0 PKT)
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Side-by-Side Tables */}
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              <div className="bg-bg-card border border-border-color rounded-2xl overflow-hidden shadow-2xl flex flex-col">
                <div className="p-5 bg-neutral-900/60 border-b border-border-color flex justify-between items-center">
                  <div className="flex flex-col">
                    <span className="text-xs font-black tracking-widest uppercase text-text-secondary">
                      WYNIK RUNDY {teamRound}
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[10px] font-mono font-bold text-red-400">
                        DZIECI: +{roundChildrenPoints} pkt
                      </span>
                      <span className="text-white/20">•</span>
                      <span className="text-[10px] font-mono font-bold text-lime-400">
                        GRINCH: +{roundGrinchPoints} pkt
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[8px] font-bold text-text-secondary uppercase">ODGADNIĘTO</p>
                    <p className="text-sm font-black text-yellow-400">{foundWords.length}/{possibleAnswers.length}</p>
                  </div>
                </div>

                <div className="max-h-[300px] min-h-[200px] overflow-y-auto p-4 space-y-2 custom-scrollbar">
                  {sortedRoundContributors.length > 0 ? (
                    sortedRoundContributors.map(([user, points], index) => {
                      const team = getHolidayPlayerTeam(user);
                      return (
                        <motion.div 
                          initial={{ x: -20, opacity: 0 }}
                          animate={{ x: 0, opacity: 1 }}
                          transition={{ delay: index * 0.04 }}
                          key={`holiday-round-${user}`} 
                          className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                            team === 'children' 
                              ? 'bg-red-950/25 border-red-500/30' 
                              : team === 'grinch'
                                ? 'bg-emerald-950/25 border-emerald-500/30'
                                : 'bg-bg-main/50 border-border-color'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`w-5 text-[10px] font-black ${index === 0 ? 'text-yellow-400' : 'text-text-secondary'}`}>
                              #{index + 1}
                            </span>
                            <div className="flex items-center gap-2">
                              {team === 'children' ? (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-yellow-200 border border-yellow-400/30 text-[8px] font-black uppercase tracking-wider">
                                  DZIECI
                                </span>
                              ) : team === 'grinch' ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-lime-200 border border-lime-400/30 text-[8px] font-black uppercase tracking-wider">
                                  GRINCH
                                </span>
                              ) : null}
                              <UserBadges username={user} size="w-3.5 h-3.5" />
                              <span className="font-bold text-sm text-white">{user}</span>
                            </div>
                          </div>
                          <span className={`font-black font-mono text-sm ${team === 'children' ? 'text-yellow-300' : team === 'grinch' ? 'text-lime-400' : 'text-accent-red'}`}>
                            +{points} pkt
                          </span>
                        </motion.div>
                      );
                    })
                  ) : (
                    <div className="py-12 text-center opacity-30 text-[10px] font-black uppercase tracking-widest">
                      Brak odgadniętych haseł w tej rundzie
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-bg-card border border-border-color rounded-2xl overflow-hidden shadow-2xl flex flex-col">
                <div className="p-5 bg-emerald-950/30 border-b border-border-color flex justify-between items-center">
                  <div className="flex flex-col">
                    <span className="text-xs font-black tracking-widest uppercase text-yellow-300">
                      KLASYFIKACJA CAŁEGO MECZU (SESJA)
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[10px] font-mono font-bold text-red-400">
                        DZIECI: {holidayPresents.children} 🎁
                      </span>
                      <span className="text-white/20">•</span>
                      <span className="text-[10px] font-mono font-bold text-lime-400">
                        GRINCH: {holidayPresents.grinch} 🎁
                      </span>
                    </div>
                  </div>
                  <Gift className="w-5 h-5 text-yellow-300" />
                </div>

                <div className="max-h-[300px] min-h-[200px] overflow-y-auto p-4 space-y-2 custom-scrollbar">
                  {allSessionPlayers.length > 0 ? (
                    allSessionPlayers.map((player, index) => (
                      <motion.div 
                        initial={{ x: 20, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        transition={{ delay: index * 0.04 }}
                        key={`holiday-session-${player.username}`} 
                        className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                          player.team === 'children'
                            ? 'bg-red-950/25 border-red-500/30'
                            : player.team === 'grinch'
                              ? 'bg-emerald-950/25 border-emerald-500/30'
                              : 'bg-bg-main/50 border-white/10'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className={`w-5 text-[10px] font-black ${index === 0 ? 'text-yellow-400' : 'text-text-secondary'}`}>
                            #{index + 1}
                          </span>
                          <div className="flex flex-col">
                            <div className="flex items-center gap-2">
                              {player.team === 'children' ? (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-yellow-200 border border-yellow-400/30 text-[8px] font-black uppercase tracking-wider">
                                  DZIECI
                                </span>
                              ) : player.team === 'grinch' ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-lime-200 border border-lime-400/30 text-[8px] font-black uppercase tracking-wider">
                                  GRINCH
                                </span>
                              ) : null}
                              <UserBadges username={player.username} size="w-3.5 h-3.5" />
                              <span className="font-bold text-sm text-white">{player.username}</span>
                            </div>
                            {player.wordsFound > 0 && (
                              <span className="text-[9px] font-bold text-white/40 uppercase mt-0.5 ml-0.5">
                                {player.wordsFound} {player.wordsFound === 1 ? 'hasło' : 'haseł'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className={`font-black font-mono text-sm ${player.team === 'children' ? 'text-yellow-300' : player.team === 'grinch' ? 'text-lime-400' : 'text-white'}`}>
                          {player.points} pkt
                        </span>
                      </motion.div>
                    ))
                  ) : (
                    <div className="py-12 text-center opacity-30 text-[10px] font-black uppercase tracking-widest">
                      Brak punktów w meczu
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Word Breakdown Toggle */}
            <div className="w-full max-w-5xl mb-6 flex flex-col gap-3">
              <button 
                onClick={() => setShowRoundWords(!showRoundWords)}
                className="w-full bg-white/5 border border-white/10 hover:bg-white/10 text-white py-3.5 rounded-xl font-bold tracking-widest uppercase transition-all flex items-center justify-center gap-2 text-xs shadow-lg group cursor-pointer"
              >
                <Lightbulb className={`w-4 h-4 transition-colors ${showRoundWords ? 'text-yellow-400' : 'text-text-secondary group-hover:text-yellow-400'}`} />
                {showRoundWords ? 'UKRYJ HASŁA RUNDY' : 'POKAŻ HASŁA RUNDY'}
              </button>

              {showRoundWords && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-bg-card border border-border-color p-6 rounded-2xl shadow-2xl w-full"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                    {possibleAnswers.map(word => {
                      const found = foundWords.find(fw => fw.word === word);
                      const solverTeam = found ? getHolidayPlayerTeam(found.user) : null;
                      return (
                        <div
                          key={word}
                          className={`p-3 rounded-xl border flex flex-col items-center justify-between min-h-[72px] relative overflow-hidden transition-all ${
                            found
                              ? solverTeam === 'children'
                                ? 'bg-red-950/45 border-2 border-yellow-400/75 text-yellow-100'
                                : solverTeam === 'grinch'
                                  ? 'bg-emerald-950/45 border-2 border-lime-400/75 text-lime-100'
                                  : 'bg-green-950/40 border-2 border-green-500/60 text-green-300'
                              : 'bg-white/5 border-white/10 text-white/30'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between mb-1">
                            {found ? (
                              <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${
                                solverTeam === 'children'
                                  ? 'bg-red-500/30 text-yellow-200'
                                  : solverTeam === 'grinch'
                                    ? 'bg-emerald-500/30 text-lime-200'
                                    : 'bg-green-500/20 text-green-300'
                              }`}>
                                {solverTeam === 'children' ? 'DZIECI' : solverTeam === 'grinch' ? 'GRINCH' : 'GRACZ'}
                              </span>
                            ) : (
                              <span className="text-[8px] font-black uppercase tracking-widest text-white/30">
                                NIEODKRYTE
                              </span>
                            )}
                          </div>
                          <span className={`text-sm font-black font-mono tracking-tight text-center truncate max-w-full ${found ? 'text-white' : 'text-white/40'}`}>
                            {word}
                          </span>
                          {found ? (
                            <div className="w-full mt-1.5 pt-1 border-t border-white/10 flex items-center justify-between text-[9px] font-bold">
                              <span className="truncate max-w-[90px]">{found.user}</span>
                              <span className="font-mono font-black text-yellow-400 shrink-0">+{found.points} pkt</span>
                            </div>
                          ) : (
                            <div className="w-full mt-1 text-[8px] text-white/20 text-center font-mono">
                              {word.length} LIT.
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="w-full max-w-xl space-y-3">
              {!isHolidayWon ? (
                <button 
                  onClick={nextHolidayRound}
                  className="w-full bg-gradient-to-r from-red-600 via-yellow-500 to-emerald-600 hover:from-red-500 hover:to-emerald-500 text-white py-4 rounded-xl font-black tracking-[0.2em] uppercase transition-all shadow-[0_0_25px_rgba(250,204,21,0.4)] active:scale-95 flex items-center justify-center gap-3 text-sm cursor-pointer"
                >
                  <FastForward className="w-5 h-5 text-yellow-200" />
                  NASTĘPNA RUNDA {teamRound + 1} (PREZENTY ZOSTAŁY ➔)
                </button>
              ) : (
                <button 
                  disabled={!isConnected}
                  onClick={startHolidayGame}
                  className={`w-full py-4 rounded-xl font-black tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95 flex items-center justify-center gap-2 text-sm ${
                    isConnected
                      ? 'bg-gradient-to-r from-red-600 via-yellow-500 to-emerald-600 hover:from-red-500 hover:to-emerald-500 text-white cursor-pointer'
                      : 'bg-neutral-800 text-neutral-600 opacity-50 cursor-not-allowed'
                  }`}
                >
                  <Gift className="w-5 h-5 text-yellow-200" />
                  {isConnected ? "ZAGRAJ JESZCZE RAZ (START OD RUNDY 1)" : "POŁĄCZ BOTA Z TWITCH, ABY ZAGRAĆ PONOWNIE"}
                </button>
              )}

              <button 
                onClick={() => {
                  setGameState('lobby');
                  setFoundWords([]);
                  setShowRoundWords(false);
                  setSessionScores({});
                  setLevelIndex(0);
                  setTimeLeft(INITIAL_TIME);
                  setHints({});
                  setTeamRound(1);
                  setTeamScores({ blue: 0, red: 0 });
                  setTeamPlayerStats({});
                  setHolidayTracks({ children: 0, grinch: 0 });
                  holidayTracksRef.current = { children: 0, grinch: 0 };
                  setHolidayPresents({ children: 0, grinch: 0 });
                  holidayPresentsRef.current = { children: 0, grinch: 0 };
                  setActiveHolidayPresents([]);
                  activeHolidayPresentsRef.current = [];
                  setPendingHolidayPresents([]);
                  pendingHolidayPresentsRef.current = [];
                  setHolidayCoalWord(null);
                  holidayCoalWordRef.current = null;
                  holidayCoalRoundRef.current = -1;
                  setHolidayWinner(null);
                  holidayWinnerRef.current = null;
                  setHolidayLastEvent(null);
                  setHolidaySnowflakes({ children: 0, grinch: 0 });
                  holidaySnowflakesRef.current = { children: 0, grinch: 0 };
                  setHolidaySnowballs({ children: 0, grinch: 0 });
                  holidaySnowballsRef.current = { children: 0, grinch: 0 };
                  setActiveSnowflakes([]);
                  activeSnowflakesRef.current = [];
                  nextSnowflakeSpawnAtRef.current = 0;
                  setHolidaySnowFrozenWords([]);
                  holidaySnowFrozenWordsRef.current = [];
                  setHolidayRoundMvps({ children: null, grinch: null });
                  holidayRoundMvpsRef.current = { children: null, grinch: null };
                  setHolidaySnowNotice(null);
                  holidaySnowNoticeRef.current = null;
                  matchEndingRef.current = false;
                }}
                className="w-full bg-white/5 hover:bg-white/10 text-white border border-white/10 py-3.5 rounded-xl font-black tracking-widest text-xs uppercase transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-yellow-400" />
                POWRÓT DO LOBBY DRUŻYN
              </button>

              <button 
                onClick={exitToLobby}
                className="w-full bg-neutral-800 hover:bg-neutral-700 text-white/60 hover:text-white py-3 rounded-xl font-bold tracking-widest text-[10px] uppercase transition-all cursor-pointer"
              >
                MENU GŁÓWNE
              </button>
            </div>
          </motion.div>
          {renderGlobalOverlays()}
        </div>
      );
    }

    // TEAM MODE SUMMARY VIEW
    if (gameMode === 'teams') {
      const allStats = Object.values(teamPlayerStats) as TeamMemberStat[];
      const blueStats = allStats.filter(p => p.team === 'blue');
      const redStats = allStats.filter(p => p.team === 'red');

      const sortedBlue = [...blueStats].sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);
      const sortedRed = [...redStats].sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);

      // Only players with >0 points qualify for MVP. If no one on a team scored points, there is NO MVP for that team.
      const blueMvp: TeamMemberStat | null = (sortedBlue[0] && sortedBlue[0].points > 0) ? sortedBlue[0] : null;
      const redMvp: TeamMemberStat | null = (sortedRed[0] && sortedRed[0].points > 0) ? sortedRed[0] : null;

      const isMatchWon = teamMatchWinner === 'blue' || teamMatchWinner === 'red';
      const winner = teamMatchWinner;


      // Helper to identify player's team
      const getPlayerTeam = (username: string): 'blue' | 'red' | 'spectator' => {
        const u = username.toLowerCase();
        if (blueTeam.some(p => p.toLowerCase() === u)) return 'blue';
        if (redTeam.some(p => p.toLowerCase() === u)) return 'red';
        return 'spectator';
      };

      // 1. ROUND POINTS BREAKDOWN (WYNIK RUNDY)
      const roundContributors = foundWords.reduce((acc, fw) => {
        acc[fw.user] = (acc[fw.user] || 0) + (fw.points || fw.word.length);
        return acc;
      }, {} as Record<string, number>);

      const sortedRoundContributors = (Object.entries(roundContributors) as [string, number][])
        .sort((a, b) => b[1] - a[1]);

      const roundBluePoints = foundWords
        .filter(fw => getPlayerTeam(fw.user) === 'blue')
        .reduce((acc, fw) => acc + (fw.points || fw.word.length), 0);
      const roundRedPoints = foundWords
        .filter(fw => getPlayerTeam(fw.user) === 'red')
        .reduce((acc, fw) => acc + (fw.points || fw.word.length), 0);

      // 2. OVERALL SESSION / MATCH BREAKDOWN (KLASYFIKACJA SESJI)
      const allSessionPlayers = Array.from(new Set([
        ...blueTeam,
        ...redTeam,
        ...Object.keys(sessionScores)
      ])).map(name => {
        const stat = teamPlayerStats[name.toLowerCase()];
        const pts = sessionScores[name] ?? (stat?.points || 0);
        const words = stat?.wordsFound || 0;
        const team = stat?.team || getPlayerTeam(name);
        return { username: name, points: pts, wordsFound: words, team };
      }).filter(p => p.points > 0 || blueTeam.includes(p.username) || redTeam.includes(p.username))
        .sort((a, b) => b.points - a.points || b.wordsFound - a.wordsFound);

      return (
        <div className="min-h-screen bg-bg-main text-text-primary font-sans flex flex-col items-center p-4 pt-12 pb-16 relative overflow-y-auto custom-scrollbar">
          {/* Ambient lighting */}
          {isMatchWon ? (
            winner === 'blue' ? (
              <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
            ) : (
              <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-red-600/20 rounded-full blur-3xl pointer-events-none" />
            )
          ) : (
            <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[700px] h-[350px] bg-gradient-to-r from-blue-600/10 via-purple-600/10 to-red-600/10 rounded-full blur-3xl pointer-events-none" />
          )}

          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-w-5xl w-full flex flex-col items-center z-10"
          >
            {/* Header: KO Match Victory vs Ongoing Round Transition */}
            <div className="flex flex-col items-center text-center mb-6">
              {isMatchWon ? (
                winner === 'blue' ? (
                  <>
                    <div className="w-20 h-20 rounded-2xl bg-blue-600/20 border-2 border-blue-500/50 flex items-center justify-center text-blue-400 mb-3 shadow-[0_0_30px_rgba(59,130,246,0.5)]">
                      <Trophy className="w-10 h-10 text-blue-400 drop-shadow" />
                    </div>
                    <h2 className="text-4xl md:text-5xl font-black italic tracking-tighter text-blue-400 uppercase drop-shadow-[0_0_20px_rgba(59,130,246,0.6)]">
                      ZWYCIĘSTWO DRUŻYNY NIEBIESKIEJ!
                    </h2>
                    <p className="text-blue-300 font-bold tracking-widest text-xs uppercase mt-1">
                      ⚡ WYGRANA PRZEZ K.O. – 100 PKT ZDOBYTE W RUNDZIE {teamRound}!
                    </p>
                  </>
                ) : (
                  <>
                    <div className="w-20 h-20 rounded-2xl bg-red-600/20 border-2 border-red-500/50 flex items-center justify-center text-red-400 mb-3 shadow-[0_0_30px_rgba(239,68,68,0.5)]">
                      <Trophy className="w-10 h-10 text-red-400 drop-shadow" />
                    </div>
                    <h2 className="text-4xl md:text-5xl font-black italic tracking-tighter text-red-400 uppercase drop-shadow-[0_0_20px_rgba(239,68,68,0.6)]">
                      ZWYCIĘSTWO DRUŻYNY CZERWONEJ!
                    </h2>
                    <p className="text-red-300 font-bold tracking-widest text-xs uppercase mt-1">
                      ⚡ WYGRANA PRZEZ K.O. – 100 PKT ZDOBYTE W RUNDZIE {teamRound}!
                    </p>
                  </>
                )
              ) : (
                <>
                  <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-blue-600/20 via-purple-600/20 to-red-600/20 border-2 border-yellow-500/50 flex items-center justify-center text-yellow-400 mb-3 shadow-[0_0_30px_rgba(234,179,8,0.4)]">
                    <Swords className="w-10 h-10 text-yellow-400 drop-shadow" />
                  </div>
                  <h2 className="text-3xl md:text-5xl font-black italic tracking-tighter text-white uppercase drop-shadow-[0_0_25px_rgba(255,255,255,0.4)]">
                    KONIEC RUNDY {teamRound} — WALKA TRWA DALEJ!
                  </h2>
                  <p className="text-yellow-400 font-black tracking-widest text-xs uppercase mt-1 flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                    ŻADNA Z DRUŻYN NIE OSIĄGNĘŁA 100 PKT (BRAK K.O.). PUNKTY I POZYCJA LINY ZOSTAJĄ ZACHOWANE NA RUNDĘ {teamRound + 1}!
                    <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                  </p>
                </>
              )}
            </div>

            {/* Rope Gauge Status with Carry-Over Banner */}
            <div className="w-full bg-bg-card border border-white/10 rounded-2xl p-4 shadow-xl mb-6 flex flex-col gap-2 relative overflow-hidden">
              <div className="flex justify-between items-center text-xs font-black uppercase">
                <span className="text-blue-400 font-mono">NIEBIESCY: {ropePosition.toFixed(1)} PKT ({ropePosition.toFixed(1)}%)</span>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                  isMatchWon 
                    ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30' 
                    : 'bg-green-500/20 text-green-300 border border-green-500/40 animate-pulse'
                }`}>
                  {isMatchWon ? 'STAN KOŃCOWY (K.O.)' : `🔒 PUNKTY I LINA ZACHOWANE NA RUNDĘ ${teamRound + 1}`}
                </span>
                <span className="text-red-400 font-mono">CZERWONI: {(100 - ropePosition).toFixed(1)} PKT ({(100 - ropePosition).toFixed(1)}%)</span>
              </div>

              <div className="relative w-full h-6 bg-neutral-950 rounded-xl overflow-hidden border border-white/10">
                <div 
                  className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-blue-700 to-cyan-400 shadow-[0_0_15px_rgba(59,130,246,0.5)]"
                  style={{ width: `${ropePosition}%` }}
                />
                <div 
                  className="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-red-700 to-orange-400 shadow-[0_0_15px_rgba(239,68,68,0.5)]"
                  style={{ width: `${100 - ropePosition}%` }}
                />
                <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-0.5 bg-white/80 z-10" />

                {/* Knot position indicator */}
                <div 
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 w-5 h-5 rounded-full bg-white border border-yellow-400 shadow-[0_0_10px_#fff]"
                  style={{ left: `${ropePosition}%` }}
                />
              </div>

              {!isMatchWon && (
                <p className="text-center text-[10px] font-bold text-white/50 uppercase tracking-wider mt-1">
                  W Rundzie {teamRound + 1} przeciąganie liny rozpocznie się od tego stanu ({ropePosition.toFixed(1)} PKT vs {(100 - ropePosition).toFixed(1)} PKT)!
                </p>
              )}
            </div>

            {/* MVP CARDS FOR BOTH TEAMS */}
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              {/* Blue Team MVP */}
              <div className="bg-gradient-to-br from-blue-950/40 to-blue-900/10 border-2 border-blue-500/40 rounded-2xl p-5 shadow-2xl relative overflow-hidden backdrop-blur-md">
                <div className="absolute top-3 right-3 opacity-20">
                  <ShieldCheck className="w-20 h-20 text-blue-400" />
                </div>
                <div className="flex items-center gap-2 mb-2">
                  <Crown className="w-5 h-5 text-yellow-400 drop-shadow" />
                  <span className="text-xs font-black tracking-widest text-blue-300 uppercase">
                    MVP DRUŻYNY NIEBIESKIEJ
                  </span>
                </div>
                {blueMvp ? (
                  <div>
                    <h3 className="text-2xl md:text-3xl font-black italic text-white tracking-tight truncate">
                      {blueMvp.username}
                    </h3>
                    <div className="flex items-center gap-3 mt-2">
                      <span className="px-2.5 py-1 bg-blue-500/20 text-blue-300 font-mono font-black text-xs rounded-lg border border-blue-500/30">
                        +{blueMvp.points} PKT
                      </span>
                      <span className="text-xs font-bold text-white/50 uppercase">
                        {blueMvp.wordsFound} {blueMvp.wordsFound === 1 ? 'HASŁO' : 'HASEŁ'}
                      </span>
                    </div>
                    {isMatchWon && (
                      <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-yellow-500/20 text-yellow-300 border border-yellow-500/40 text-[10px] font-black uppercase tracking-wider shadow-[0_0_15px_rgba(234,179,8,0.25)] animate-pulse">
                        <Trophy className="w-3.5 h-3.5 text-yellow-400" />
                        +1 PKT W STATYSTYKACH (MVP DRUŻYNY)
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-2 flex flex-col gap-1">
                    <h3 className="text-xl md:text-2xl font-black italic text-white/40 tracking-tight">
                      BRAK LIDERA MVP
                    </h3>
                    <p className="text-xs font-bold text-white/50 uppercase tracking-wider">
                      Żaden gracz Niebieskich nie zdobył punktów w tym meczu (0 PKT)
                    </p>
                    <div className="mt-2 inline-flex items-center self-start gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 text-white/40 border border-white/10 text-[10px] font-bold uppercase">
                      Brak tytułu MVP dla tej drużyny
                    </div>
                  </div>
                )}
              </div>

              {/* Red Team MVP */}
              <div className="bg-gradient-to-br from-red-950/40 to-red-900/10 border-2 border-red-500/40 rounded-2xl p-5 shadow-2xl relative overflow-hidden backdrop-blur-md">
                <div className="absolute top-3 right-3 opacity-20">
                  <Flame className="w-20 h-20 text-red-400" />
                </div>
                <div className="flex items-center gap-2 mb-2">
                  <Crown className="w-5 h-5 text-yellow-400 drop-shadow" />
                  <span className="text-xs font-black tracking-widest text-red-300 uppercase">
                    MVP DRUŻYNY CZERWONEJ
                  </span>
                </div>
                {redMvp ? (
                  <div>
                    <h3 className="text-2xl md:text-3xl font-black italic text-white tracking-tight truncate">
                      {redMvp.username}
                    </h3>
                    <div className="flex items-center gap-3 mt-2">
                      <span className="px-2.5 py-1 bg-red-500/20 text-red-300 font-mono font-black text-xs rounded-lg border border-red-500/30">
                        +{redMvp.points} PKT
                      </span>
                      <span className="text-xs font-bold text-white/50 uppercase">
                        {redMvp.wordsFound} {redMvp.wordsFound === 1 ? 'HASŁO' : 'HASEŁ'}
                      </span>
                    </div>
                    {isMatchWon && (
                      <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-yellow-500/20 text-yellow-300 border border-yellow-500/40 text-[10px] font-black uppercase tracking-wider shadow-[0_0_15px_rgba(234,179,8,0.25)] animate-pulse">
                        <Trophy className="w-3.5 h-3.5 text-yellow-400" />
                        +1 PKT W STATYSTYKACH (MVP DRUŻYNY)
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-2 flex flex-col gap-1">
                    <h3 className="text-xl md:text-2xl font-black italic text-white/40 tracking-tight">
                      BRAK LIDERA MVP
                    </h3>
                    <p className="text-xs font-bold text-white/50 uppercase tracking-wider">
                      Żaden gracz Czerwonych nie zdobył punktów w tym meczu (0 PKT)
                    </p>
                    <div className="mt-2 inline-flex items-center self-start gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 text-white/40 border border-white/10 text-[10px] font-bold uppercase">
                      Brak tytułu MVP dla tej drużyny
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Side-by-Side Tables: WYNIK RUNDY & KLASYFIKACJA SESJI */}
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              {/* Round Leaderboard Card */}
              <div className="bg-bg-card border border-border-color rounded-2xl overflow-hidden shadow-2xl flex flex-col">
                <div className="p-5 bg-neutral-900/60 border-b border-border-color flex justify-between items-center">
                  <div className="flex flex-col">
                    <span className="text-xs font-black tracking-widest uppercase text-text-secondary">
                      WYNIK RUNDY {teamRound}
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[10px] font-mono font-bold text-blue-400">
                        N: +{roundBluePoints} pkt
                      </span>
                      <span className="text-white/20">•</span>
                      <span className="text-[10px] font-mono font-bold text-red-400">
                        C: +{roundRedPoints} pkt
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[8px] font-bold text-text-secondary uppercase">ODGADNIĘTO</p>
                    <p className="text-sm font-black text-yellow-400">{foundWords.length}/{possibleAnswers.length}</p>
                  </div>
                </div>

                <div className="max-h-[300px] min-h-[200px] overflow-y-auto p-4 space-y-2 custom-scrollbar">
                  {sortedRoundContributors.length > 0 ? (
                    sortedRoundContributors.map(([user, points], index) => {
                      const team = getPlayerTeam(user);
                      return (
                        <motion.div 
                          initial={{ x: -20, opacity: 0 }}
                          animate={{ x: 0, opacity: 1 }}
                          transition={{ delay: index * 0.04 }}
                          key={`round-${user}`} 
                          className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                            team === 'blue' 
                              ? 'bg-blue-950/20 border-blue-500/30' 
                              : team === 'red'
                                ? 'bg-red-950/20 border-red-500/30'
                                : 'bg-bg-main/50 border-border-color'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`w-5 text-[10px] font-black ${index === 0 ? 'text-yellow-400' : 'text-text-secondary'}`}>
                              #{index + 1}
                            </span>
                            <div className="flex items-center gap-2">
                              {team === 'blue' ? (
                                <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[8px] font-black uppercase tracking-wider">
                                  NIEBIESCY
                                </span>
                              ) : team === 'red' ? (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30 text-[8px] font-black uppercase tracking-wider">
                                  CZERWONI
                                </span>
                              ) : null}
                              <UserBadges username={user} size="w-3.5 h-3.5" />
                              <span className="font-bold text-sm text-white">{user}</span>
                            </div>
                          </div>
                          <span className={`font-black font-mono text-sm ${team === 'blue' ? 'text-blue-400' : team === 'red' ? 'text-red-400' : 'text-accent-red'}`}>
                            +{points} pkt
                          </span>
                        </motion.div>
                      );
                    })
                  ) : (
                    <div className="py-12 text-center opacity-30 text-[10px] font-black uppercase tracking-widest">
                      Brak odgadniętych haseł w tej rundzie
                    </div>
                  )}
                </div>
              </div>

              {/* Global Match/Session Leaderboard Card */}
              <div className="bg-bg-card border border-border-color rounded-2xl overflow-hidden shadow-2xl flex flex-col">
                <div className="p-5 bg-purple-900/20 border-b border-border-color flex justify-between items-center">
                  <div className="flex flex-col">
                    <span className="text-xs font-black tracking-widest uppercase text-purple-400">
                      KLASYFIKACJA CAŁEGO MECZU (SESJA)
                    </span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[10px] font-mono font-bold text-blue-400">
                        NIEBIESCY: {teamScores.blue} pkt
                      </span>
                      <span className="text-white/20">•</span>
                      <span className="text-[10px] font-mono font-bold text-red-400">
                        CZERWONI: {teamScores.red} pkt
                      </span>
                    </div>
                  </div>
                  <ShieldCheck className="w-5 h-5 text-purple-400" />
                </div>

                <div className="max-h-[300px] min-h-[200px] overflow-y-auto p-4 space-y-2 custom-scrollbar">
                  {allSessionPlayers.length > 0 ? (
                    allSessionPlayers.map((player, index) => (
                      <motion.div 
                        initial={{ x: 20, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        transition={{ delay: index * 0.04 }}
                        key={`session-${player.username}`} 
                        className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                          player.team === 'blue'
                            ? 'bg-blue-950/20 border-blue-500/30'
                            : player.team === 'red'
                              ? 'bg-red-950/20 border-red-500/30'
                              : 'bg-bg-main/50 border-purple-500/20'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className={`w-5 text-[10px] font-black ${index === 0 ? 'text-yellow-400' : 'text-text-secondary'}`}>
                            #{index + 1}
                          </span>
                          <div className="flex flex-col">
                            <div className="flex items-center gap-2">
                              {player.team === 'blue' ? (
                                <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[8px] font-black uppercase tracking-wider">
                                  NIEBIESCY
                                </span>
                              ) : player.team === 'red' ? (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30 text-[8px] font-black uppercase tracking-wider">
                                  CZERWONI
                                </span>
                              ) : null}
                              <UserBadges username={player.username} size="w-3.5 h-3.5" />
                              <span className="font-bold text-sm text-white">{player.username}</span>
                            </div>
                            {player.wordsFound > 0 && (
                              <span className="text-[9px] font-bold text-white/40 uppercase mt-0.5 ml-0.5">
                                {player.wordsFound} {player.wordsFound === 1 ? 'hasło' : 'haseł'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className={`font-black font-mono text-sm ${player.team === 'blue' ? 'text-blue-400' : player.team === 'red' ? 'text-red-400' : 'text-purple-400'}`}>
                          {player.points} pkt
                        </span>
                      </motion.div>
                    ))
                  ) : (
                    <div className="py-12 text-center opacity-30 text-[10px] font-black uppercase tracking-widest">
                      Brak punktów w meczu
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Word Breakdown Toggle Button & Grid (With Team Colors) */}
            <div className="w-full max-w-5xl mb-6 flex flex-col gap-3">
              <button 
                onClick={() => setShowRoundWords(!showRoundWords)}
                className="w-full bg-white/5 border border-white/10 hover:bg-white/10 text-white py-3.5 rounded-xl font-bold tracking-widest uppercase transition-all flex items-center justify-center gap-2 text-xs shadow-lg group cursor-pointer"
              >
                <Lightbulb className={`w-4 h-4 transition-colors ${showRoundWords ? 'text-yellow-400' : 'text-text-secondary group-hover:text-yellow-400'}`} />
                {showRoundWords ? 'UKRYJ HASŁA RUNDY' : 'POKAŻ HASŁA RUNDY (Z KOLORAMI DRUŻYN)'}
              </button>

              {showRoundWords && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-bg-card border border-border-color p-6 rounded-2xl shadow-2xl w-full"
                >
                  <div className="flex flex-col items-center mb-5">
                    <h3 className="text-[11px] font-black text-text-secondary uppercase tracking-[0.3em] text-center mb-2">
                      HASŁA RUNDY {teamRound} — KTO ODGADŁ DANE SŁOWO
                    </h3>
                    <div className="flex flex-wrap items-center justify-center gap-4 text-[10px] font-bold">
                      <span className="flex items-center gap-1.5 text-blue-400 bg-blue-500/10 px-2.5 py-1 rounded-lg border border-blue-500/30">
                        <span className="w-2.5 h-2.5 rounded-sm bg-blue-500 shadow-[0_0_6px_#3b82f6]" />
                        NIEBIESCY: {foundWords.filter(fw => getPlayerTeam(fw.user) === 'blue').length}
                      </span>
                      <span className="flex items-center gap-1.5 text-red-400 bg-red-500/10 px-2.5 py-1 rounded-lg border border-red-500/30">
                        <span className="w-2.5 h-2.5 rounded-sm bg-red-500 shadow-[0_0_6px_#ef4444]" />
                        CZERWONI: {foundWords.filter(fw => getPlayerTeam(fw.user) === 'red').length}
                      </span>
                      <span className="flex items-center gap-1.5 text-white/50 bg-white/5 px-2.5 py-1 rounded-lg border border-white/10">
                        <span className="w-2.5 h-2.5 rounded-sm bg-white/20" />
                        NIEODKRYTE: {possibleAnswers.length - foundWords.length}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                    {possibleAnswers.map(word => {
                      const found = foundWords.find(fw => fw.word === word);
                      const solverTeam = found ? getPlayerTeam(found.user) : null;
                      const specialType = specialWords[word];
                      const isMaster = word === currentLevel.masterWord;

                      let cardStyle = 'bg-white/5 border-white/10 text-white/30';
                      let teamBadge = null;

                      if (found) {
                        if (solverTeam === 'blue') {
                          cardStyle = 'bg-blue-950/40 border-2 border-blue-500/80 shadow-[0_0_15px_rgba(59,130,246,0.3)] text-blue-200';
                          teamBadge = (
                            <span className="px-1.5 py-0.5 rounded bg-blue-500/30 text-blue-300 border border-blue-400/40 text-[8px] font-black uppercase tracking-wider flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shadow-[0_0_4px_#3b82f6]" />
                              NIEBIESCY
                            </span>
                          );
                        } else if (solverTeam === 'red') {
                          cardStyle = 'bg-red-950/40 border-2 border-red-500/80 shadow-[0_0_15px_rgba(239,68,68,0.3)] text-red-200';
                          teamBadge = (
                            <span className="px-1.5 py-0.5 rounded bg-red-500/30 text-red-300 border border-red-400/40 text-[8px] font-black uppercase tracking-wider flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-red-400 shadow-[0_0_4px_#ef4444]" />
                              CZERWONI
                            </span>
                          );
                        } else {
                          cardStyle = 'bg-green-950/40 border-2 border-green-500/60 text-green-300';
                          teamBadge = (
                            <span className="px-1.5 py-0.5 rounded bg-green-500/20 text-green-300 text-[8px] font-black uppercase">
                              GRACZ
                            </span>
                          );
                        }
                      }

                      return (
                        <div
                          key={word}
                          className={`p-3 rounded-xl border flex flex-col items-center justify-between min-h-[76px] relative overflow-hidden transition-all ${cardStyle}`}
                        >
                          <div className="w-full flex items-center justify-between mb-1">
                            {teamBadge ? (
                              teamBadge
                            ) : (
                              <span className="text-[8px] font-black uppercase tracking-widest text-white/30">
                                {isMaster ? '⭐ GŁÓWNE' : 'NIEODKRYTE'}
                              </span>
                            )}
                            {specialType && !found && (
                              <span className="w-2 h-2 rounded-full bg-yellow-400 shadow-[0_0_6px_#facc15]" title={specialType} />
                            )}
                          </div>

                          <span className={`text-sm font-black font-mono tracking-tight text-center truncate max-w-full ${found ? 'text-white' : 'text-white/40'}`}>
                            {word}
                          </span>

                          {found ? (
                            <div className="w-full mt-1.5 pt-1 border-t border-white/10 flex items-center justify-between text-[9px] font-bold">
                              <span className="truncate max-w-[90px]">{found.user}</span>
                              <span className="font-mono font-black text-yellow-400 shrink-0">+{found.points} pkt</span>
                            </div>
                          ) : (
                            <div className="w-full mt-1 text-[8px] text-white/20 text-center font-mono">
                              {word.length} LIT.
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </div>

            {/* Action Buttons for Team Mode */}
            <div className="w-full max-w-xl space-y-3">
              {!isMatchWon ? (
                <button 
                  onClick={nextTeamRound}
                  className="w-full bg-gradient-to-r from-blue-600 via-purple-600 to-red-600 hover:from-blue-500 hover:to-red-500 text-white py-4 rounded-xl font-black tracking-[0.2em] uppercase transition-all shadow-[0_0_25px_rgba(168,85,247,0.4)] active:scale-95 flex items-center justify-center gap-3 text-sm cursor-pointer"
                >
                  <FastForward className="w-5 h-5 text-yellow-300" />
                  NASTĘPNA RUNDA {teamRound + 1} (LINA ZOSTAJE ➔)
                </button>
              ) : (
                <button 
                  disabled={!isConnected}
                  onClick={startTeamGame}
                  title={!isConnected ? "Najpierw połącz bota z kontem Twitch" : undefined}
                  className={`w-full py-4 rounded-xl font-black tracking-[0.2em] uppercase transition-all shadow-xl active:scale-95 flex items-center justify-center gap-2 text-sm ${isConnected ? 'bg-gradient-to-r from-blue-600 via-purple-600 to-red-600 hover:from-blue-500 hover:to-red-500 text-white cursor-pointer' : 'bg-neutral-800 text-neutral-600 opacity-50 cursor-not-allowed'}`}
                >
                  <Swords className="w-5 h-5 text-yellow-300" />
                  {isConnected ? "ZAGRAJ JESZCZE RAZ TYMI SAMYMI DRUŻYNAMI (START OD RUNDY 1)" : "POŁĄCZ BOTA Z TWITCH, ABY ZAGRAĆ PONOWNIE"}
                </button>
              )}
              
              <button 
                onClick={() => {
                  setGameState('lobby');
                  setFoundWords([]);
                  setShowRoundWords(false);
                  setSessionScores({});
                  setLevelIndex(0);
                  setTimeLeft(INITIAL_TIME);
                  setHints({});
                  setTeamRound(1);
                  setRopePosition(50);
                  setTeamScores({ blue: 0, red: 0 });
                  setTeamPlayerStats({});
                  setCurrentTeamStreak({ team: null, count: 0 });
                  setTeamMatchWinner(null);
                  setTeamWinReason(null);
                  setLastPullDelta(null);
                  teamMvpAwardedRef.current = false;
                  setActiveAdrenaline(null);
                  setAdrenalineUsedCount({ blue: 0, red: 0 });
                  adrenalineUsedCountRef.current = { blue: 0, red: 0 };
                  matchEndingRef.current = false;
                  teamMatchWinnerRef.current = null;
                  teamWinReasonRef.current = null;
                }}
                className="w-full bg-white/5 hover:bg-white/10 text-white border border-white/10 py-3.5 rounded-xl font-black tracking-widest text-xs uppercase transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-cyan-400" />
                POWRÓT DO LOBBY DRUŻYN
              </button>

              <button 
                onClick={exitToLobby}
                className="w-full bg-neutral-800 hover:bg-neutral-700 text-white/60 hover:text-white py-3 rounded-xl font-bold tracking-widest text-[10px] uppercase transition-all cursor-pointer"
              >
                MENU GŁÓWNE
              </button>
            </div>
          </motion.div>
          {renderGlobalOverlays()}
        </div>
      );
    }


    const roundTotalLetters = possibleAnswers.reduce((acc, word) => acc + word.length, 0);
    const roundFoundLetters = foundWords.reduce((acc, fw) => acc + fw.word.length, 0);
    const roundCompletionRate = roundTotalLetters === 0 ? 0 : (roundFoundLetters / roundTotalLetters) * 100;
    const isSuccess = roundCompletionRate >= 70;
    
    // Group round contributors by score
    const roundContributors = foundWords.reduce((acc, fw) => {
      acc[fw.user] = (acc[fw.user] || 0) + (fw.points || fw.word.length);
      return acc;
    }, {} as Record<string, number>);

    const sortedRound = (Object.entries(roundContributors) as [string, number][]).sort((a, b) => b[1] - a[1]);
    const sortedGlobal = (Object.entries(sessionScores) as [string, number][]).sort((a, b) => b[1] - a[1]);

    return (
      <div className="min-h-screen bg-bg-main text-text-primary font-sans flex flex-col items-center p-4 pt-16 pb-16 relative overflow-y-auto custom-scrollbar">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-4xl w-full flex flex-col items-center z-10"
        >
          <div className="mb-6">
            {isSuccess ? (
              <div className="flex flex-col items-center">
                 <Trophy className="w-20 h-20 text-yellow-500 mb-2 drop-shadow-[0_0_15px_rgba(234,179,8,0.4)]" />
                 <h2 className="text-4xl font-black italic tracking-tighter text-white uppercase">POZIOM {levelIndex + 1} UKOŃCZONY</h2>
                 <div className="flex flex-col items-center gap-1">
                    <span className="text-green-500 font-black tracking-[0.2em] text-sm uppercase">LITERY: {roundFoundLetters}/{roundTotalLetters} ({roundCompletionRate.toFixed(0)}%)</span>
                    
                    {/* Next level display */}
                    {(() => {
                      const jump = roundCompletionRate >= 100 ? 3 : (roundCompletionRate >= 85 ? 2 : 1);
                      let nextNum = levelIndex + 1 + jump;
                      if (nextNum > levelSequence.length) nextNum = 1;
                      return (
                        <div className="flex flex-col items-center mt-2 px-6 py-2 bg-white/5 rounded-xl border border-white/10">
                          <span className="text-[10px] font-black tracking-[0.3em] text-white/30 uppercase">NASTĘPNA RUNDA</span>
                          <span className="text-2xl font-black italic tracking-tighter text-white">POZIOM {nextNum}</span>
                        </div>
                      );
                    })()}

                    {roundCompletionRate >= 100 ? (
                      <motion.div 
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="bg-yellow-500/20 text-yellow-400 px-3 py-1 rounded-full text-[10px] font-black tracking-widest border border-yellow-500/30 animate-pulse"
                      >
                        BONUS: +3 POZIOMY! (100%)
                      </motion.div>
                    ) : roundCompletionRate >= 85 ? (
                      <motion.div 
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="bg-blue-500/20 text-blue-400 px-3 py-1 rounded-full text-[10px] font-black tracking-widest border border-blue-500/30"
                      >
                        BONUS: +2 POZIOMY! (85%+)
                      </motion.div>
                    ) : null}
                 </div>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                 <AlertCircle className="w-20 h-20 text-accent-red mb-2" />
                 <h2 className="text-4xl font-black italic tracking-tighter text-white">PORAŻKA!</h2>
                 <span className="text-accent-red font-black tracking-[0.1em] text-sm uppercase mb-1">KONIEC GRY NA POZIOMIE {levelIndex + 1}</span>
                 <span className="text-text-secondary/50 font-black tracking-[0.2em] text-[10px] uppercase">LITERY: {roundFoundLetters}/{roundTotalLetters} ({roundCompletionRate.toFixed(0)}%)</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full">
            {/* Round Leaderboard */}
            <div className="bg-bg-card border border-border-color rounded-2xl overflow-hidden shadow-2xl flex flex-col">
              <div className="p-6 bg-neutral-900/50 border-b border-border-color flex justify-between items-center">
                <span className="text-xs font-black tracking-widest uppercase text-text-secondary">WYNIK RUNDY</span>
                <div className="text-right">
                  <p className="text-[8px] font-bold text-text-secondary uppercase">SŁOWA</p>
                  <p className="text-sm font-black text-accent-red">{foundWords.length}/{possibleAnswers.length}</p>
                </div>
              </div>

              <div className="max-h-[300px] min-h-[200px] overflow-y-auto p-4 space-y-2 custom-scrollbar">
                {sortedRound.length > 0 ? (
                  sortedRound.map(([user, points], index) => (
                    <motion.div 
                      initial={{ x: -20, opacity: 0 }}
                      animate={{ x: 0, opacity: 1 }}
                      transition={{ delay: index * 0.05 }}
                      key={user} 
                      className="flex items-center justify-between bg-bg-main/50 p-3 rounded-xl border border-border-color"
                    >
                      <div className="flex items-center gap-4">
                        <span className={`w-6 text-[10px] font-black ${index === 0 ? 'text-yellow-400' : 'text-text-secondary'}`}>#{index + 1}</span>
                        <div className="flex items-center">
                          <UserBadges username={user} size="w-3.5 h-3.5" />
                          <span className="font-bold text-sm">{user}</span>
                        </div>
                      </div>
                      <span className="font-black text-accent-red text-sm">+{points}</span>
                    </motion.div>
                  ))
                ) : (
                  <div className="py-12 text-center opacity-30 text-[10px] font-black uppercase tracking-widest">Brak haseł</div>
                )}
              </div>
            </div>

            {/* Global Session Leaderboard */}
            <div className="bg-bg-card border border-border-color rounded-2xl overflow-hidden shadow-2xl flex flex-col">
              <div className="p-6 bg-purple-900/20 border-b border-border-color flex justify-between items-center">
                <span className="text-xs font-black tracking-widest uppercase text-purple-400">KLASYFIKACJA SESJI</span>
                <ShieldCheck className="w-4 h-4 text-purple-500" />
              </div>

              <div className="max-h-[300px] min-h-[200px] overflow-y-auto p-4 space-y-2 custom-scrollbar">
                {sortedGlobal.length > 0 ? (
                  sortedGlobal.map(([user, points], index) => (
                    <motion.div 
                      initial={{ x: 20, opacity: 0 }}
                      animate={{ x: 0, opacity: 1 }}
                      transition={{ delay: index * 0.05 }}
                      key={`${user}-global`} 
                      className="flex items-center justify-between bg-bg-main/50 p-3 rounded-xl border border-purple-500/10"
                    >
                      <div className="flex items-center gap-4">
                        <span className={`w-6 text-[10px] font-black ${index === 0 ? 'text-yellow-400' : 'text-text-secondary'}`}>#{index + 1}</span>
                        <div className="flex flex-col">
                          <div className="flex items-center">
                            <UserBadges username={user} size="w-3.5 h-3.5" />
                            <span className="font-bold text-sm text-text-primary">{user}</span>
                          </div>
                          {(sessionShields[user] || 0) > 0 && (
                            <div className="flex items-center gap-0.5 mt-0.5">
                              {[...Array(sessionShields[user])].map((_, i) => (
                                <ShieldCheck key={i} className="w-3 h-3 text-cyan-400" />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="font-black text-purple-400 text-sm">{points} pkt</span>
                    </motion.div>
                  ))
                ) : (
                  <div className="py-12 text-center opacity-30 text-[10px] font-black uppercase tracking-widest">Brak punktów</div>
                )}
              </div>
            </div>
          </div>

          <div className="w-full max-w-xl mt-6 space-y-4">
            {/* Show All Words Button */}
            <button 
              onClick={() => setShowRoundWords(!showRoundWords)}
              className="w-full bg-white/5 border border-white/10 hover:bg-white/10 text-white py-3 rounded-xl font-bold tracking-widest uppercase transition-all flex items-center justify-center gap-2 text-xs"
            >
              <Lightbulb className={`w-4 h-4 ${showRoundWords ? 'text-yellow-400' : 'text-text-secondary'}`} />
              {showRoundWords ? 'UKRYJ HASŁA' : 'POKAŻ WSZYSTKIE HASŁA'}
            </button>

            {showRoundWords && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-bg-card border border-border-color p-6 rounded-2xl shadow-inner"
              >
                <h3 className="text-[10px] font-black text-text-secondary uppercase tracking-[0.3em] mb-4 text-center">LISTA WSZYSTKICH HASEŁ</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {possibleAnswers.map(word => {
                    const isFound = foundWords.some(fw => fw.word === word);
                    const specialType = specialWords[word];
                    const isFrozen = frozenWords[word] && Date.now() < frozenWords[word];
                    return (
                      <div 
                        key={word}
                        className={`p-2 rounded-lg border flex flex-col items-center justify-center relative overflow-hidden ${
                          isFound ? 'bg-green-500/10 border-green-500/30' : isFrozen ? 'bg-blue-500/10 border-blue-500/50' : 'bg-white/5 border-white/10'
                        }`}
                      >
                        <span className={`text-xs font-black font-mono tracking-tighter whitespace-nowrap overflow-hidden ${isFound ? 'text-green-500' : isFrozen ? 'text-blue-300' : 'text-text-secondary'}`}>
                          {word}
                        </span>
                        {isFrozen && (
                          <div className="absolute inset-0 flex items-center justify-center bg-blue-500/5">
                             <Snowflake className="w-4 h-4 text-blue-400 opacity-40 animate-spin" />
                          </div>
                        )}
                        {specialType && !isFound && !isFrozen && (
                          <div className={`absolute top-0 right-0 w-1.5 h-1.5 rounded-full m-1 ${
                            ['FREEZE', 'GOLD', 'TIME', 'SCANNER', 'MYSTERY'].includes(specialType || '') ? 'bg-cyan-400' : 'bg-red-500'
                          }`} />
                        )}
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            <div className="p-6 bg-bg-card border border-border-color rounded-2xl shadow-2xl">
               {isSuccess ? (
                 <button 
                   onClick={nextLevel}
                   className="w-full bg-accent-red hover:bg-red-700 text-white py-4 rounded-xl font-black tracking-[0.3em] uppercase transition-all shadow-xl active:scale-95 flex items-center justify-center gap-3"
                 >
                   NASTĘPNA RUNDA <RotateCcw className="w-4 h-4" />
                 </button>
               ) : (
                 <button 
                   onClick={() => {
                     setGameState('lobby');
                     setFoundWords([]);
                     setShowRoundWords(false);
                     setSessionScores({}); // Reset session scores
                     setLevelIndex(0);
                      // Reshuffle on lobby return
                      setLevelSequence(generateLevelSequence());
                     setTimeLeft(INITIAL_TIME);
                     setHints({});
                   }}
                   className="w-full bg-neutral-800 hover:bg-neutral-700 text-white py-4 rounded-xl font-black tracking-[0.3em] uppercase transition-all shadow-xl active:scale-95 flex items-center justify-center gap-3"
                 >
                   POWRÓT DO STARTU <AlertCircle className="w-4 h-4" />
                 </button>
               )}
            </div>
          </div>
        </motion.div>
        {renderGlobalOverlays()}
      </div>
    );
  }

  // --- GAME ENDED SCREEN (Fallback) ---
  if (gameState === 'ended') {
    return (
      <div className="h-screen bg-bg-main text-text-primary font-sans flex flex-col items-center justify-center p-6 text-center relative overflow-hidden">
         <motion.div 
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="max-w-md w-full relative z-10"
         >
            <AlertCircle className={`w-20 h-20 mx-auto mb-6 ${isHolidayActive ? 'text-yellow-400' : 'text-accent-red'}`} />
            <h1 className="text-5xl font-black italic tracking-tighter mb-2">KONIEC GRY</h1>
            <p className={`font-black tracking-[0.3em] uppercase mb-8 text-sm ${isHolidayActive ? 'text-emerald-400' : 'text-accent-red'}`}>ZAKOŃCZONO NA POZIOMIE {levelIndex + 1}</p>
            <button 
              onClick={() => setGameState('lobby')}
              className={`w-full py-4 rounded-xl font-black tracking-[0.2em] uppercase transition-all active:scale-95 ${
                isHolidayActive
                  ? 'bg-gradient-to-r from-red-600 via-red-700 to-emerald-700 text-white border border-yellow-400/60 hover:brightness-110 shadow-[0_0_25px_rgba(250,204,21,0.25)]'
                  : 'bg-white text-bg-main hover:bg-accent-red hover:text-white'
              }`}
            >
              POWRÓT DO LOBBY
            </button>
         </motion.div>
         {renderGlobalOverlays()}
      </div>
    );
  }

  const masterWordFound = foundWords.some(fw => fw.word === currentLevel.masterWord);
  const decoyItems = shuffledLetters.filter(l => l.isDecoy);
  const hiddenItems = shuffledLetters.filter(l => l.isHidden);
  const isArenaMode = gameMode === 'teams' || gameMode === 'holiday';

  return (
    <div className="h-screen bg-bg-main text-text-primary font-sans flex flex-col overflow-hidden items-center relative">
      
      {/* HOLIDAY ARENA BAR (DZIECI vs GRINCH - DWIE NIEZALEŻNE LINY OD MIKOŁAJA) */}
      {gameMode === 'holiday' && (
        <div className="w-full max-w-7xl mx-auto px-4 pt-2 pb-1 z-40 shrink-0">
          <div className="bg-[#091A12]/90 border border-yellow-500/40 rounded-xl p-2 md:p-2.5 backdrop-blur-xl shadow-2xl flex flex-col gap-1.5 relative overflow-hidden">
            {/* Top Status Header */}
            <div className="flex items-center justify-between px-2">
              {/* Dzieci Info */}
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-red-600/35 border border-yellow-400/60 flex items-center justify-center text-yellow-300 font-black shadow-[0_0_15px_rgba(239,68,68,0.45)]">
                  <Gift className="w-5 h-5 text-yellow-300" />
                </div>
                <div className="flex flex-col text-left">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-red-300 text-sm tracking-wider uppercase drop-shadow-[0_0_8px_rgba(239,68,68,0.5)]">
                      🎄 DZIECI
                    </span>
                    <span className="bg-red-500/25 text-yellow-200 border border-yellow-400/50 text-[10px] font-black px-2 py-0.5 rounded-full font-mono shadow-[0_0_10px_rgba(250,204,21,0.3)]">
                      🎁 {holidayPresents.children} / {HOLIDAY_PRESENT_TARGET}
                    </span>
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-full font-mono border ${
                        holidaySnowballs.children > 0
                          ? 'bg-cyan-500/25 text-cyan-200 border-cyan-300/60 shadow-[0_0_10px_rgba(34,211,238,0.4)] animate-pulse'
                          : 'bg-white/5 text-cyan-200/80 border-cyan-400/30'
                      }`}
                      title={`Płatki śniegu: ${holidaySnowflakes.children}/${SNOWFLAKES_PER_SNOWBALL} • Śnieżki do !snow: ${holidaySnowballs.children}`}
                    >
                      ❄️ {holidaySnowflakes.children}/{SNOWFLAKES_PER_SNOWBALL} • ⚪ {holidaySnowballs.children}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-bold text-white/55 uppercase flex-wrap">
                    <span>{blueTeam.length} GRACZY</span>
                    <span>•</span>
                    <span className="text-yellow-300 font-mono font-bold">
                      ← LINA: {holidayTracks.children} / {SANTA_TRACK_THRESHOLD}
                    </span>
                    <span>•</span>
                    <span className="text-cyan-300 font-black flex items-center gap-1">
                      👑 MVP: {holidayRoundMvps.children ? holidayRoundMvps.children : (teamRound === 1 ? 'od 2. rundy' : 'BRAK')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Center Santa Info & Active Event */}
              <div className="hidden md:flex flex-col items-center">
                <div className="flex items-center gap-1.5 text-[9px] font-black tracking-widest uppercase text-yellow-300/90">
                  <span>🎅 MIKOŁAJ PO ŚRODKU • DWIE NIEZALEŻNE LINY ({SANTA_TRACK_THRESHOLD} PKT = PREZENT)</span>
                </div>
                {holidayLastEvent && (
                  <motion.div
                    key={`${holidayLastEvent.user}-${holidayLastEvent.word}-${holidayLastEvent.amount}-${holidayLastEvent.isCoal ? 'coal' : 'ok'}`}
                    initial={{ scale: 0.85, opacity: 0, y: -4 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    className={`text-[10px] font-black tracking-wider uppercase mt-0.5 flex items-center gap-1 ${
                      holidayLastEvent.isCoal
                        ? 'text-stone-300'
                        : holidayLastEvent.team === 'children'
                          ? 'text-yellow-300'
                          : 'text-lime-300'
                    }`}
                  >
                    {holidayLastEvent.isCoal ? (
                      <span>
                        🪨 [{holidayLastEvent.team === 'children' ? 'DZIECI' : 'GRINCH'}] {holidayLastEvent.user} TRAFIŁ WĘGIEL ("{holidayLastEvent.word}"){holidayLastEvent.amount > 0 ? ` -${holidayLastEvent.amount} PKT` : ' (LINA NA 0)'}
                      </span>
                    ) : holidayLastEvent.wasPresent ? (
                      <span>
                        🎁 [{holidayLastEvent.team === 'children' ? 'DZIECI' : 'GRINCH'}] {holidayLastEvent.user} ZGARNIA PREZENT "{holidayLastEvent.word}"!
                      </span>
                    ) : holidayLastEvent.queuedPresent ? (
                      <span>
                        ⏳ [{holidayLastEvent.team === 'children' ? 'DZIECI' : 'GRINCH'}] BRAK WOLNEGO POLA — PREZENT PRZECHODZI NA NASTĘPNĄ RUNDĘ!
                      </span>
                    ) : (
                      <span>
                        {holidayLastEvent.team === 'children' ? '◄' : '►'} +{holidayLastEvent.amount} NA LINIE {holidayLastEvent.team === 'children' ? 'DZIECI' : 'GRINCHA'} ("{holidayLastEvent.word}") OD {holidayLastEvent.user}
                      </span>
                    )}
                  </motion.div>
                )}
              </div>

              {/* Grinch Info */}
              <div className="flex items-center gap-3 flex-row-reverse text-right">
                <div className="w-8 h-8 rounded-lg bg-emerald-600/35 border border-lime-400/60 flex items-center justify-center text-lime-300 font-black shadow-[0_0_15px_rgba(34,197,94,0.45)]">
                  <Ghost className="w-5 h-5 text-lime-300" />
                </div>
                <div className="flex flex-col items-end">
                  <div className="flex items-center gap-2 flex-row-reverse flex-wrap">
                    <span className="font-black text-lime-300 text-sm tracking-wider uppercase drop-shadow-[0_0_8px_rgba(34,197,94,0.5)]">
                      💚 GRINCH
                    </span>
                    <span className="bg-emerald-500/25 text-lime-200 border border-lime-400/50 text-[10px] font-black px-2 py-0.5 rounded-full font-mono shadow-[0_0_10px_rgba(132,204,22,0.3)]">
                      🎁 {holidayPresents.grinch} / {HOLIDAY_PRESENT_TARGET}
                    </span>
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-full font-mono border ${
                        holidaySnowballs.grinch > 0
                          ? 'bg-cyan-500/25 text-cyan-200 border-cyan-300/60 shadow-[0_0_10px_rgba(34,211,238,0.4)] animate-pulse'
                          : 'bg-white/5 text-cyan-200/80 border-cyan-400/30'
                      }`}
                      title={`Płatki śniegu: ${holidaySnowflakes.grinch}/${SNOWFLAKES_PER_SNOWBALL} • Śnieżki do !snow: ${holidaySnowballs.grinch}`}
                    >
                      ❄️ {holidaySnowflakes.grinch}/{SNOWFLAKES_PER_SNOWBALL} • ⚪ {holidaySnowballs.grinch}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-bold text-white/55 uppercase flex-wrap justify-end">
                    <span className="text-cyan-300 font-black flex items-center gap-1">
                      👑 MVP: {holidayRoundMvps.grinch ? holidayRoundMvps.grinch : (teamRound === 1 ? 'od 2. rundy' : 'BRAK')}
                    </span>
                    <span>•</span>
                    <span className="text-lime-300 font-mono font-bold">
                      LINA: {holidayTracks.grinch} / {SANTA_TRACK_THRESHOLD} →
                    </span>
                    <span>•</span>
                    <span>{redTeam.length} GRACZY</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Dual Independent Ropes Extending Outward from Center Santa (0 -> 15) */}
            <div className="relative w-full h-6 bg-neutral-950 rounded-xl border border-yellow-500/30 overflow-hidden shadow-[inset_0_2px_8px_rgba(0,0,0,0.85)] flex items-center">
              {/* Children's Independent Rope (Center -> Left) */}
              <div 
                className="absolute right-1/2 top-0 bottom-0 bg-gradient-to-l from-yellow-400 via-red-500 to-red-700 transition-all duration-300 shadow-[0_0_18px_rgba(239,68,68,0.65)]"
                style={{ width: `${(Math.min(SANTA_TRACK_THRESHOLD, holidayTracks.children) / SANTA_TRACK_THRESHOLD) * 50}%` }}
              />
              {/* Grinch's Independent Rope (Center -> Right) */}
              <div 
                className="absolute left-1/2 top-0 bottom-0 bg-gradient-to-r from-lime-400 via-emerald-500 to-emerald-700 transition-all duration-300 shadow-[0_0_18px_rgba(34,197,94,0.65)]"
                style={{ width: `${(Math.min(SANTA_TRACK_THRESHOLD, holidayTracks.grinch) / SANTA_TRACK_THRESHOLD) * 50}%` }}
              />

              {/* Center Anchor Line */}
              <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-0.5 bg-white/80 z-10 pointer-events-none" />

              {/* Left & Right Independent Rope Labels */}
              <div className="absolute left-3 text-[9px] font-black tracking-widest text-white drop-shadow z-10">
                ◄ PREZENT DZIECI ({holidayTracks.children}/{SANTA_TRACK_THRESHOLD})
              </div>
              <div className="absolute right-3 text-[9px] font-black tracking-widest text-white drop-shadow z-10">
                ({holidayTracks.grinch}/{SANTA_TRACK_THRESHOLD}) PREZENT GRINCHA ►
              </div>

              {/* Fixed Center Santa Anchor */}
              <div className="absolute left-1/2 top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 flex items-center justify-center pointer-events-none">
                <div className="w-8 h-8 rounded-full bg-white border-2 border-yellow-400 shadow-[0_0_20px_#ffffff,0_0_12px_#facc15] flex items-center justify-center text-base leading-none">
                  🎅
                </div>
              </div>
            </div>

            {/* Active Presents Live Countdown, Next-Round Queue & Active Coal Strip */}
            {(activeHolidayPresents.length > 0 || pendingHolidayPresents.length > 0 || Boolean(holidayCoalWord)) && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                {activeHolidayPresents.map((p) => {
                  const isLocked = holidayNow < p.exclusiveUntil;
                  const secs = Math.max(1, Math.ceil((p.exclusiveUntil - holidayNow) / 1000));
                  return (
                    <div
                      key={p.word}
                      className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 border ${
                        !isLocked
                          ? 'bg-yellow-500/20 text-yellow-200 border-yellow-400/60 animate-pulse'
                          : p.ownerTeam === 'children'
                            ? 'bg-red-600/30 text-yellow-200 border-yellow-400/50'
                            : 'bg-emerald-600/30 text-lime-200 border-lime-400/50'
                      }`}
                    >
                      <Gift className="w-3 h-3" />
                      <span>
                        {isLocked
                          ? `🔒 TYLKO ${p.ownerTeam === 'children' ? 'DZIECI' : 'GRINCH'} (${secs}s)`
                          : '🔓 WOLNY PREZENT (DLA OBU DRUŻYN!)'}
                      </span>
                    </div>
                  );
                })}
                {holidayCoalWord && (
                  <div className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider flex items-center gap-1 border bg-stone-900/90 text-stone-300 border-stone-500/60">
                    <span>🪨 WĘGIEL NA PLANSZY (-{holidayCoalWord.length} PKT)</span>
                  </div>
                )}
                {holidaySnowFrozenWords.length > 0 && (
                  <div className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider flex items-center gap-1 border bg-cyan-950/90 text-cyan-200 border-cyan-400/60">
                    <span>❄️ NAJDŁUŻSZE ZAMROŻONE NA CAŁĄ RUNDĘ!</span>
                  </div>
                )}
                {pendingHolidayPresents.filter(t => t === 'children').length > 0 && (
                  <div className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 border bg-red-950/60 text-yellow-300 border-yellow-400/40">
                    <span>
                      ⏳ DZIECI +{pendingHolidayPresents.filter(t => t === 'children').length} PREZENT NA NASTĘPNĄ RUNDĘ
                    </span>
                  </div>
                )}
                {pendingHolidayPresents.filter(t => t === 'grinch').length > 0 && (
                  <div className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 border bg-emerald-950/60 text-lime-300 border-lime-400/40">
                    <span>
                      ⏳ GRINCH +{pendingHolidayPresents.filter(t => t === 'grinch').length} PREZENT NA NASTĘPNĄ RUNDĘ
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TUG OF WAR ARENA BAR (TEAM MODE) */}
      {gameMode === 'teams' && (
        <div className="w-full max-w-7xl mx-auto px-4 pt-2 pb-1 z-40 shrink-0">
          <div className={`${isHolidayActive ? 'bg-[#091A12]/90 border-yellow-500/35' : 'bg-black/60 border-white/10'} border rounded-xl p-2 md:p-2.5 backdrop-blur-xl shadow-2xl flex flex-col gap-1.5 relative overflow-hidden`}>
            {/* Top Team Status Header */}
            <div className="flex items-center justify-between px-2">
              {/* Blue Team Info */}
              <div className="flex items-center gap-3">
                <div className="w-7 h-7 rounded-lg bg-blue-600/30 border border-blue-500/50 flex items-center justify-center text-blue-400 font-black shadow-[0_0_15px_rgba(59,130,246,0.4)]">
                  <ShieldCheck className="w-5 h-5 text-blue-400" />
                </div>
                <div className="flex flex-col text-left">
                  <div className="flex items-center gap-2">
                    <span className="font-black text-blue-400 text-sm tracking-wider uppercase drop-shadow-[0_0_8px_rgba(59,130,246,0.6)]">
                      DRUŻYNA NIEBIESKA
                    </span>
                    {enableTeamStreak && currentTeamStreak.team === 'blue' && currentTeamStreak.count >= 2 && (
                      <span className="bg-blue-500/20 text-blue-300 border border-blue-500/40 text-[9px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 animate-pulse shadow-[0_0_10px_rgba(59,130,246,0.4)]">
                        <Flame className="w-3 h-3 text-blue-400" />
                        COMBO x{currentTeamStreak.count} (+{getStreakBonusPercent(currentTeamStreak.count, teamStreakMode)}% SIŁY)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-bold text-white/50 uppercase">
                    <span>{blueTeam.length} GRACZY</span>
                    <span>•</span>
                    <span className="text-blue-300 font-mono font-bold">PUNKTY: {ropePosition.toFixed(1)} / 100 PKT ({ropePosition.toFixed(1)}%) →</span>
                  </div>
                </div>
              </div>

              {/* Center Tug of War Label & Delta */}
              <div className="hidden md:flex flex-col items-center">
                <div className="flex items-center gap-1.5 text-[9px] font-black tracking-widest uppercase text-white/50">
                  <Swords className="w-3.5 h-3.5 text-yellow-400" />
                  <span>PRZECIĄGANIE LINY • START: 50 / 50 PKT</span>
                </div>
                {activeAdrenaline && (
                  <motion.div
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: [1, 1.05, 1], opacity: 1 }}
                    transition={{ duration: 1, repeat: Infinity }}
                    className={`mt-0.5 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 border shadow-lg ${
                      activeAdrenaline.team === 'blue'
                        ? 'bg-blue-600/30 text-blue-300 border-blue-400/50 shadow-[0_0_12px_rgba(59,130,246,0.6)]'
                        : 'bg-red-600/30 text-red-300 border-red-400/50 shadow-[0_0_12px_rgba(239,68,68,0.6)]'
                    }`}
                  >
                    <Zap className="w-3 h-3 text-yellow-300 fill-yellow-300 animate-bounce" />
                    <span>
                      ADRENALINA DLA {activeAdrenaline.team === 'blue' ? 'NIEBIESKICH' : 'CZERWONYCH'} (+{activeAdrenaline.bonusPull} PKT)
                      {adrenalineLimit !== 'unlimited' ? ` • UŻYCIE ${adrenalineUsedCount[activeAdrenaline.team] + 1}/${adrenalineLimit}` : ''}!
                    </span>
                  </motion.div>
                )}
                {lastPullDelta && !activeAdrenaline && (
                  <motion.div
                    key={`${lastPullDelta.user}-${lastPullDelta.amount}-${Date.now()}`}
                    initial={{ scale: 0.8, opacity: 0, y: -4 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    className={`text-[10px] font-black tracking-wider uppercase mt-0.5 flex items-center gap-1 ${
                      lastPullDelta.team === 'blue' ? 'text-blue-400' : 'text-red-400'
                    }`}
                  >
                    {lastPullDelta.team === 'blue' ? (
                      <span>► +{lastPullDelta.amount} PKT ("{lastPullDelta.word}" • {lastPullDelta.word.length} LIT.) OD {lastPullDelta.user}!</span>
                    ) : (
                      <span>◄ +{lastPullDelta.amount} PKT ("{lastPullDelta.word}" • {lastPullDelta.word.length} LIT.) OD {lastPullDelta.user}!</span>
                    )}
                  </motion.div>
                )}
              </div>

              {/* Red Team Info */}
              <div className="flex items-center gap-3 flex-row-reverse text-right">
                <div className="w-7 h-7 rounded-lg bg-red-600/30 border border-red-500/50 flex items-center justify-center text-red-400 font-black shadow-[0_0_15px_rgba(239,68,68,0.4)]">
                  <Flame className="w-5 h-5 text-red-400" />
                </div>
                <div className="flex flex-col items-end">
                  <div className="flex items-center gap-2 flex-row-reverse">
                    <span className="font-black text-red-400 text-sm tracking-wider uppercase drop-shadow-[0_0_8px_rgba(239,68,68,0.6)]">
                      DRUŻYNA CZERWONA
                    </span>
                    {enableTeamStreak && currentTeamStreak.team === 'red' && currentTeamStreak.count >= 2 && (
                      <span className="bg-red-500/20 text-red-300 border border-red-500/40 text-[9px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.4)]">
                        <Flame className="w-3 h-3 text-red-400" />
                        COMBO x{currentTeamStreak.count} (+{getStreakBonusPercent(currentTeamStreak.count, teamStreakMode)}% SIŁY)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-bold text-white/50 uppercase">
                    <span className="text-red-300 font-mono font-bold">← PUNKTY: {(100 - ropePosition).toFixed(1)} / 100 PKT ({(100 - ropePosition).toFixed(1)}%)</span>
                    <span>•</span>
                    <span>{redTeam.length} GRACZY</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Dynamic Tug-of-War Laser Bar */}
            <div className="relative w-full h-6 bg-neutral-950 rounded-xl border border-white/20 overflow-hidden shadow-[inset_0_2px_8px_rgba(0,0,0,0.8)] flex items-center">
              {/* Blue fill */}
              <div 
                className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-blue-700 via-blue-500 to-cyan-400 transition-all duration-300 shadow-[0_0_20px_rgba(59,130,246,0.6)]"
                style={{ width: `${ropePosition}%` }}
              />
              {/* Red fill */}
              <div 
                className="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-red-700 via-red-500 to-orange-400 transition-all duration-300 shadow-[0_0_20px_rgba(239,68,68,0.6)]"
                style={{ width: `${100 - ropePosition}%` }}
              />

              {/* Center Line Marker (50 PKT Start) */}
              <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-0.5 bg-white/70 z-10 flex flex-col justify-between items-center py-0.5 pointer-events-none">
                <span className="text-[7px] font-black text-white/80 bg-black/60 px-1 rounded-sm leading-none">50</span>
                <span className="text-[7px] font-black text-white/80 bg-black/60 px-1 rounded-sm leading-none">PKT</span>
              </div>

              {/* Left & Right K.O. Threshold Indicators */}
              <div className="absolute left-3 text-[9px] font-black tracking-widest text-white drop-shadow z-10 flex items-center gap-1">
                <span>◄ K.O. CZERWONI (100 PKT)</span>
              </div>
              <div className="absolute right-3 text-[9px] font-black tracking-widest text-white drop-shadow z-10 flex items-center gap-1">
                <span>(100 PKT) K.O. NIEBIESCY ►</span>
              </div>

              {/* Sliding Laser Knot Indicator */}
              <motion.div
                animate={{ left: `${ropePosition}%` }}
                transition={{ type: "spring", stiffness: 300, damping: 25 }}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 flex items-center justify-center pointer-events-none"
              >
                <div className="w-8 h-8 rounded-full bg-white border-2 border-yellow-400 shadow-[0_0_25px_#ffffff,0_0_15px_#facc15] flex items-center justify-center">
                  <Swords className="w-4 h-4 text-neutral-900 animate-spin-slow" />
                </div>
              </motion.div>
            </div>
          </div>
        </div>
      )}

      {/* Letters Section (The Scrambler) */}
      <section className={`w-full ${isArenaMode ? 'h-[170px] md:h-[180px]' : 'h-[240px]'} shrink-0 flex flex-col items-center justify-center relative transition-all duration-700 overflow-visible ${
        isHolidayActive
          ? 'bg-gradient-to-b from-emerald-950/35 via-transparent to-transparent z-10'
          : 'bg-linear-to-b from-bg-card to-bg-main z-30'
      } ${isDarknessActive ? 'blur-xl grayscale opacity-30 pointer-events-none scale-110' : ''}`}>
          <div 
            className="relative z-30 flex flex-wrap justify-center items-center px-4 transition-transform duration-300 overflow-visible max-w-full"
            style={{ 
              transform: `scale(${diceScale})`, 
              transformOrigin: 'center center',
              gap: `${shuffledLetters.length > 10 ? diceSpacing / 2 : diceSpacing}px`,
            }}
          >
            <AnimatePresence mode="popLayout">
              {shuffledLetters.map((item, idx) => {
                const masterWordFound = foundWords.some(fw => fw.word === currentLevel.masterWord);
                const isDecoyRevealed = item.isDecoy && (masterWordFound || timeLeft < 30);
                const isHiddenRevealed = item.isHidden && (masterWordFound || timeLeft < 30);
                
                const displayChar = (item.isHidden && !isHiddenRevealed) ? "?" : item.char;
                
                // Dynamic sizing logic based on word length
                const isLongWord = shuffledLetters.length > 8;
                const isVeryLongWord = shuffledLetters.length > 10;
                
                const tileSizeClass = isVeryLongWord 
                  ? 'w-[50px] h-[50px] md:w-[75px] md:h-[75px] text-2xl md:text-5xl mb-6' 
                  : isLongWord 
                    ? 'w-[60px] h-[60px] md:w-[85px] md:h-[85px] text-3xl md:text-6xl mb-8'
                    : 'w-[70px] h-[70px] md:w-[105px] md:h-[105px] text-4xl md:text-7xl mb-10';

                const isGreenHolidayShadow = isHolidayActive && idx % 2 === 1;

                const shadowClass = isDecoyRevealed 
                  ? (isVeryLongWord ? 'shadow-[0_6px_0_#2a0000]' : isLongWord ? 'shadow-[0_8px_0_#2a0000]' : 'shadow-[0_10px_0_#2a0000]')
                  : isHiddenRevealed
                    ? (isVeryLongWord ? 'shadow-[0_6px_0_#ca8a04]' : isLongWord ? 'shadow-[0_8px_0_#ca8a04]' : 'shadow-[0_10px_0_#ca8a04]')
                    : isGreenHolidayShadow
                      ? (isVeryLongWord ? 'shadow-[0_6px_0_#15803d]' : isLongWord ? 'shadow-[0_8px_0_#15803d]' : 'shadow-[0_10px_0_#15803d]')
                      : (isVeryLongWord ? 'shadow-[0_6px_0_#b91c1c]' : isLongWord ? 'shadow-[0_8px_0_#b91c1c]' : 'shadow-[0_10px_0_#b91c1c]');

                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, scale: 0.8, y: 15 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 350, damping: 25 }}
                    className={`relative z-30 flex-shrink-0 flex items-center justify-center font-black rounded-2xl uppercase transition-all ${tileSizeClass}
                      ${isDecoyRevealed 
                        ? 'bg-[#4a0000] text-red-500 border-2 border-red-900 ' + shadowClass
                        : isHiddenRevealed
                          ? 'bg-yellow-400 text-black border-2 border-yellow-600 ' + shadowClass
                          : isHolidayActive
                            ? 'bg-white text-black border-2 border-yellow-400/80 ' + shadowClass
                            : 'bg-white text-black border-t border-white/20 ' + shadowClass}
                    `}
                  >
                    {displayChar}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        
        {/* Time Progress Bar (No Digital Clock) */}
        <div className={`z-30 absolute ${isArenaMode ? 'bottom-2' : 'bottom-4'} left-1/2 -translate-x-1/2 w-[95%] max-w-7xl`}>
          <div className={`w-full h-5 rounded-full border-2 overflow-hidden shadow-[inset_0_2px_4px_rgba(0,0,0,0.5)] flex justify-start relative ${
            isHolidayActive ? 'bg-[#06130D]/90 border-yellow-500/40' : 'bg-black/40 border-white/10'
          }`}>
            <motion.div 
              initial={{ width: "100%" }}
              animate={{ width: `${(timeLeft / INITIAL_TIME) * 100}%` }}
              transition={{ duration: 1, ease: "linear" }}
              className={`h-full rounded-full shadow-[0_0_20px_rgba(230,57,70,0.6)]
                ${isTimeFrozen
                  ? 'bg-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.8)] animate-pulse'
                  : timeLeft < 30
                    ? 'bg-red-500 animate-pulse'
                    : isHolidayActive
                      ? 'bg-gradient-to-r from-red-600 via-yellow-400 to-emerald-500 shadow-[0_0_20px_rgba(250,204,21,0.45)]'
                      : 'bg-accent-red'}
              `}
            />
          </div>
        </div>
      </section>

      {/* Main Gameplay Area with Grid and Chat */}
      <main className={`relative z-10 flex-1 min-h-0 w-full max-w-[1800px] flex ${isArenaMode ? 'gap-5 p-3 md:p-4' : 'gap-10 p-4 md:p-10'} overflow-hidden items-stretch`}>
        
        {/* Answers Grid Section */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className={`flex justify-between items-center ${isArenaMode ? 'mb-2 pb-2' : 'mb-4 pb-4'} border-b ${isHolidayActive ? 'border-yellow-500/20' : 'border-white/5'}`}>
            <div className="flex flex-col min-w-[150px]">
              <div className="flex items-center gap-3 mb-1">
                <span className={`text-[10px] font-black tracking-[0.3em] uppercase ${isHolidayActive ? 'text-emerald-300/80' : 'text-text-secondary opacity-50'}`}>
                  {gameMode === 'teams' ? 'PRZECIĄGANIE LINY' : gameMode === 'holiday' ? 'ŚWIĄTECZNY WYŚCIG PO PREZENTY' : 'STREFA GRY'}
                </span>
              </div>
              <span className={`${isArenaMode ? 'text-2xl md:text-3xl' : 'text-4xl'} font-black italic tracking-tighter uppercase leading-none ${
                isHolidayActive ? 'text-yellow-400 drop-shadow-[0_0_12px_rgba(250,204,21,0.35)]' : 'text-accent-red'
              }`}>
                {isArenaMode ? `RUNDA ${teamRound}` : `POZIOM ${levelIndex + 1}`}
              </span>
            </div>

            {/* Notifications Middle */}
            <div className="flex-1 flex flex-col items-center justify-center gap-2 px-4 h-full pt-4">
               {isTimeFrozen && (
                <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-[9px] font-black text-cyan-400 tracking-widest animate-bounce bg-cyan-400/10 px-3 py-1 rounded-full border border-cyan-400/20 whitespace-nowrap">
                  CZAS ZAMROŻONY 🧊
                </motion.div>
              )}
              {isDarknessActive && (
                <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-[9px] font-black text-purple-400 tracking-widest animate-pulse bg-purple-400/10 px-3 py-1 rounded-full border border-purple-400/20 whitespace-nowrap">
                  MROK AKTYWNY 🌫️
                </motion.div>
              )}
              {blockedPlayer && Date.now() < blockedPlayer.expiresAt && (
                 <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="bg-red-600/20 px-4 py-1.5 rounded-full text-[10px] font-black text-red-500 tracking-widest animate-pulse border border-red-500/30 whitespace-nowrap">
                   LIDER BLOKOWANY: {blockedPlayer.username.toUpperCase()} 🚫
                 </motion.div>
              )}
              {currentLeader && (sessionShields[currentLeader] || 0) > 0 && (
                 <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="bg-cyan-600/20 px-4 py-1.5 rounded-full text-[10px] font-black text-cyan-400 tracking-widest border border-cyan-400/30 whitespace-nowrap">
                   LIDER MA TARCZĘ 🛡️ ({sessionShields[currentLeader]})
                 </motion.div>
              )}
            </div>

            <div className="flex flex-col items-end min-w-[150px]">
               <span className="text-[10px] font-black tracking-[0.2em] text-text-secondary uppercase opacity-50 mb-1 leading-none">ZDOBYTE LITERY:</span>
               <div className="flex items-baseline gap-2">
                 <span className={`text-4xl font-black font-mono transition-colors duration-500 leading-none ${completionRate >= 70 ? 'text-green-500' : 'text-accent-red'}`}>
                    {foundLettersInLevel}
                 </span>
                 <span className="text-text-secondary font-black text-xl opacity-30 leading-none">/</span>
                 <div className="flex flex-col">
                   <span className="text-text-secondary font-black text-xl opacity-50 leading-none">{targetLetters}</span>
                   <span className="text-[7px] font-black tracking-widest text-text-secondary uppercase opacity-30 mt-0.5 leading-none">CEL 70%</span>
                 </div>
               </div>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto -mr-2 pr-3 pt-2 overflow-x-hidden">
            <div 
              className={`grid ${isArenaMode ? 'gap-2' : isCompactLayout ? 'gap-2' : 'gap-4'} content-start transition-all duration-300 ${isDarknessActive ? 'blur-md grayscale opacity-20 pointer-events-none' : ''}`}
              style={{ 
                gridTemplateColumns: `repeat(${isArenaMode ? Math.max(4, wordCols) : wordCols}, minmax(0, 1fr))`,
                width: '100%'
              }}
            >
              {possibleAnswers.map((word) => {
                const foundData = foundWords.find(fw => fw.word === word);
                const revealedIndices = hints[word] || [];
                const specialType = gameMode === 'holiday' ? null : specialWords[word];
                const isFrozen = gameMode !== 'holiday' && frozenWords[word] && Date.now() < frozenWords[word];
                const solverTeam = (isArenaMode && foundData) 
                  ? (foundData.team || getPlayerTeam(foundData.user)) 
                  : null;
                const isAdrenaline = Boolean(gameMode === 'teams' && activeAdrenaline && activeAdrenaline.word === word && !foundData);
                const adrenalineTeam = isAdrenaline ? activeAdrenaline?.team : null;
                const activePresent = gameMode === 'holiday' && !foundData
                  ? activeHolidayPresents.find(p => p.word === word)
                  : undefined;
                const isHolidayCoal = gameMode === 'holiday' && !foundData && holidayCoalWord === word;
                const isHolidaySnowFrozen = gameMode === 'holiday' && !foundData && holidaySnowFrozenWords.includes(word);
                const activeSnowflake = gameMode === 'holiday' && !foundData && !isHolidaySnowFrozen
                  ? activeSnowflakes.find(sf => sf.word === word)
                  : undefined;
                const sfRatio = activeSnowflake
                  ? Math.max(0, Math.min(1, (activeSnowflake.expiresAt - holidayNow) / Math.max(1, activeSnowflake.expiresAt - activeSnowflake.spawnedAt)))
                  : 0;
                const isPresentLocked = Boolean(activePresent && holidayNow < activePresent.exclusiveUntil);
                const presentSecondsLeft = activePresent
                  ? Math.max(1, Math.ceil((activePresent.exclusiveUntil - holidayNow) / 1000))
                  : 0;
                
                return (
                  <motion.div
                    key={word}
                    initial={false}
                    animate={{ 
                      scale: foundData ? 1 : (isFrozen || isHolidaySnowFrozen) ? 0.96 : 0.98,
                      y: foundData ? 0 : 2
                    }}
                    className={`relative z-10 flex flex-col items-center justify-center rounded-xl border-2 transition-all duration-300 px-3
                      ${foundData 
                        ? gameMode === 'holiday'
                          ? foundData.isCoal
                            ? 'bg-stone-900 border-stone-500 text-stone-200 shadow-[0_0_16px_rgba(120,113,108,0.45)]'
                            : solverTeam === 'blue'
                            ? 'bg-gradient-to-br from-red-600 to-red-700 border-yellow-400 text-white shadow-[0_0_20px_rgba(239,68,68,0.45)]'
                            : solverTeam === 'red'
                            ? 'bg-gradient-to-br from-emerald-600 to-green-700 border-lime-400 text-white shadow-[0_0_20px_rgba(34,197,94,0.45)]'
                            : 'bg-accent-red border-accent-red text-white shadow-[0_0_20px_rgba(230,57,70,0.3)]'
                          : gameMode === 'teams'
                          ? solverTeam === 'blue'
                            ? 'bg-blue-600 border-blue-400 text-white shadow-[0_0_20px_rgba(37,99,235,0.45)]'
                            : solverTeam === 'red'
                            ? 'bg-red-600 border-red-400 text-white shadow-[0_0_20px_rgba(239,68,68,0.45)]'
                            : 'bg-accent-red border-accent-red text-white shadow-[0_0_20px_rgba(230,57,70,0.3)]'
                          : isHolidayActive
                            ? 'bg-gradient-to-br from-red-700 to-red-800 border-yellow-400/80 text-white shadow-[0_0_20px_rgba(250,204,21,0.3)]'
                            : 'bg-accent-red border-accent-red text-white shadow-[0_0_20px_rgba(230,57,70,0.3)]' 
                        : isHolidaySnowFrozen
                        ? 'bg-cyan-950/85 border-cyan-400 shadow-[0_0_22px_rgba(34,211,238,0.55)] ring-2 ring-cyan-300/60'
                        : activePresent
                        ? !isPresentLocked
                          ? 'bg-amber-950/65 border-yellow-300 shadow-[0_0_25px_rgba(250,204,21,0.7)] ring-2 ring-yellow-300 animate-pulse'
                          : activePresent.ownerTeam === 'children'
                            ? 'bg-red-950/75 border-yellow-400 shadow-[0_0_25px_rgba(239,68,68,0.8)] ring-2 ring-yellow-400 animate-pulse'
                            : 'bg-emerald-950/80 border-lime-400 shadow-[0_0_25px_rgba(34,197,94,0.8)] ring-2 ring-lime-400 animate-pulse'
                        : isHolidayCoal
                        ? 'bg-neutral-950/90 border-stone-500/85 shadow-[0_0_20px_rgba(120,113,108,0.45)] ring-1 ring-stone-400/50'
                        : isAdrenaline
                        ? adrenalineTeam === 'blue'
                          ? 'bg-blue-950/70 border-blue-400 shadow-[0_0_25px_rgba(59,130,246,0.85)] ring-2 ring-blue-400 animate-pulse'
                          : 'bg-red-950/70 border-red-400 shadow-[0_0_25px_rgba(239,68,68,0.85)] ring-2 ring-red-400 animate-pulse'
                        : isFrozen ? 'bg-blue-500/20 border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.5)]'
                        : activeSnowflake
                        ? 'bg-[#0B2930]/95 border-cyan-300/85 shadow-[0_0_20px_rgba(103,232,249,0.45)]'
                        : specialType === 'PARASITE' ? 'bg-purple-500/20 border-purple-500 shadow-[0_0_15px_rgba(168,85,247,0.5)]'
                        : specialType === 'FREEZE' ? 'bg-blue-900/20 border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.3)]'
                        : specialType === 'GOLD' ? 'bg-yellow-900/20 border-yellow-500/50 shadow-[0_0_15px_rgba(234,179,8,0.3)]'
                        : specialType === 'TIME' ? 'bg-green-900/20 border-green-500/50 shadow-[0_0_15px_rgba(34,197,94,0.3)]'
                        : specialType === 'SCANNER' ? 'bg-cyan-900/20 border-cyan-500/50 shadow-[0_0_15px_rgba(6,182,212,0.3)]'
                        : specialType === 'STORM' ? 'bg-orange-900/20 border-orange-500/50'
                        : specialType === 'DARKNESS' ? 'bg-purple-900/20 border-purple-500/50'
                        : specialType === 'TRAP' ? 'bg-neutral-900 border-red-900/50'
                        : specialType === 'MYSTERY' ? 'bg-white/10 border-white/30 skew-x-1'
                        : specialType === 'SHIELD' ? 'bg-indigo-900/20 border-indigo-400/50 shadow-[0_0_15px_rgba(129,140,248,0.3)]'
                        : specialType === 'LEADER_BLOCK' ? 'bg-red-900/20 border-red-500/50 shadow-[0_0_15px_rgba(239,68,68,0.3)]'
                        : specialType === 'SELF_STUN' ? 'bg-pink-900/20 border-pink-500/50 shadow-[0_0_15px_rgba(236,72,153,0.3)]'
                        : isHolidayActive
                          ? 'bg-[#0C2217]/95 border-emerald-600/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                          : 'bg-bg-card/50 border-border-color'
                      }
                      ${!foundData && specialType && !isAdrenaline ? 'animate-pulse' : ''}
                    `}
                    style={{ height: `${isArenaMode ? Math.min(wordHeight, 68) : wordHeight}px` }}
                  >
                    {/* Falling & melting snowflake simulation badge (top-left so it never overlaps Coal/Present on top-right) */}
                    {activeSnowflake && !foundData && !isHolidaySnowFrozen && (
                      <motion.div
                        key={`sf-${activeSnowflake.word}-${activeSnowflake.spawnedAt}`}
                        initial={{ y: -22, opacity: 0, scale: 0.4, rotate: -45 }}
                        animate={{
                          y: 0,
                          opacity: sfRatio < 0.25 ? [1, 0.35, 1] : 1,
                          scale: sfRatio < 0.2 ? 0.85 : 1,
                          rotate: [0, 10, -10, 0]
                        }}
                        transition={{ duration: 0.55 }}
                        className="absolute top-1 left-1 z-20 flex flex-col items-center gap-0.5 pointer-events-none"
                        title="Płatek śniegu! Odgadnij to słowo zanim stopnieje (4 płatki = ⚪ Śnieżka)"
                      >
                        <div className="px-1.5 py-0.5 rounded-full bg-cyan-950/90 border border-cyan-300/80 shadow-[0_0_12px_rgba(103,232,249,0.7)] flex items-center gap-1">
                          <Snowflake className="w-3 h-3 text-cyan-200" />
                          <span className="text-[8px] font-black text-cyan-100">+1</span>
                        </div>
                        <div className="w-8 h-0.5 bg-black/60 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-cyan-300 transition-all duration-300"
                            style={{ width: `${Math.round(sfRatio * 100)}%` }}
                          />
                        </div>
                      </motion.div>
                    )}
                    {isHolidayCoal && !foundData && (
                      <>
                        <div className="absolute top-1 right-1 z-20">
                          <div
                            className="w-6 h-6 rounded-full bg-stone-800 border border-stone-400 flex items-center justify-center shadow-lg text-xs"
                            title={`Węgiel! Odejmuje ${word.length} PKT z liny drużyny (jeśli lina ma 0, nic nie zabiera)`}
                          >
                            🪨
                          </div>
                        </div>
                        <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded flex items-center gap-1 mb-0.5 border bg-stone-800/90 text-stone-200 border-stone-500/60">
                          🪨 WĘGIEL (-{word.length} PKT)
                        </span>
                      </>
                    )}
                    {activePresent && !foundData && (
                      <>
                        <div className="absolute top-1 right-1 z-20 flex items-center gap-1">
                          <motion.div
                            animate={{ scale: [1, 1.2, 1] }}
                            transition={{ duration: 0.9, repeat: Infinity }}
                            className={`w-6 h-6 rounded-full flex items-center justify-center shadow-lg border border-white ${
                              !isPresentLocked
                                ? 'bg-yellow-500 shadow-[0_0_12px_#facc15]'
                                : activePresent.ownerTeam === 'children'
                                  ? 'bg-red-600 shadow-[0_0_12px_#ef4444]'
                                  : 'bg-emerald-600 shadow-[0_0_12px_#22c55e]'
                            }`}
                          >
                            {isPresentLocked ? <Lock className="w-3.5 h-3.5 text-white" /> : <Unlock className="w-3.5 h-3.5 text-black" />}
                          </motion.div>
                        </div>
                        <span className={`text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded flex items-center gap-1 mb-0.5 border ${
                          !isPresentLocked
                            ? 'bg-yellow-500/25 text-yellow-200 border-yellow-300/60'
                            : activePresent.ownerTeam === 'children'
                              ? 'bg-red-500/30 text-yellow-200 border-yellow-400/50'
                              : 'bg-emerald-500/30 text-lime-200 border-lime-400/50'
                        }`}>
                          {isPresentLocked
                            ? `🎁 ${activePresent.ownerTeam === 'children' ? 'TYLKO DZIECI' : 'TYLKO GRINCH'} • ${presentSecondsLeft}s`
                            : '🎁 WOLNY PREZENT!'}
                        </span>
                      </>
                    )}
                    {isAdrenaline && !foundData && (
                      <div className="absolute top-1 right-1 z-20 flex items-center gap-1">
                        <motion.div 
                          animate={{ scale: [1, 1.25, 1] }}
                          transition={{ duration: 0.8, repeat: Infinity }}
                          className={`w-7 h-7 rounded-full flex items-center justify-center shadow-lg border-2 border-white ${
                            adrenalineTeam === 'blue' ? 'bg-blue-600 shadow-[0_0_12px_#3b82f6]' : 'bg-red-600 shadow-[0_0_12px_#ef4444]'
                          }`}
                          title={`Pole Adrenaliny (+${activeAdrenaline?.bonusPull || 10} PKT) dla ${adrenalineTeam === 'blue' ? 'Niebieskich' : 'Czerwonych'}!`}
                        >
                          <Zap className="w-4 h-4 text-yellow-300 fill-yellow-300" />
                        </motion.div>
                      </div>
                    )}
                    {isAdrenaline && !foundData && (
                      <span className={`text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${
                        adrenalineTeam === 'blue' ? 'bg-blue-500/30 text-blue-200 border border-blue-400/50' : 'bg-red-500/30 text-red-200 border border-red-400/50'
                      } animate-pulse mb-0.5`}>
                        ⚡ ADRENALINA +{activeAdrenaline?.bonusPull || 10} ⚡
                      </span>
                    )}
                    {specialType && !foundData && !isFrozen && !isAdrenaline && (
                      <div className="absolute top-1 right-1 z-20">
                        {specialType === 'FREEZE' && <div className="w-7 h-7 bg-blue-500 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Timer className="w-4 h-4 text-white" /></div>}
                        {specialType === 'GOLD' && <div className="w-7 h-7 bg-yellow-500 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Trophy className="w-4 h-4 text-white" /></div>}
                        {specialType === 'TIME' && <div className="w-7 h-7 bg-green-500 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Clock className="w-4 h-4 text-white" /></div>}
                        {specialType === 'SCANNER' && <div className="w-7 h-7 bg-cyan-500 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Search className="w-4 h-4 text-white" /></div>}
                        {specialType === 'STORM' && <div className="w-7 h-7 bg-orange-500 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Wind className="w-4 h-4 text-white" /></div>}
                        {specialType === 'DARKNESS' && <div className="w-7 h-7 bg-purple-600 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Ghost className="w-4 h-4 text-white" /></div>}
                        {specialType === 'TRAP' && <div className="w-7 h-7 bg-neutral-700 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Skull className="w-4 h-4 text-white" /></div>}
                        {specialType === 'SHIELD' && <div className="w-7 h-7 bg-indigo-500 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><ShieldCheck className="w-4 h-4 text-white" /></div>}
                        {specialType === 'LEADER_BLOCK' && <div className="w-7 h-7 bg-red-600 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><UserMinus className="w-4 h-4 text-white" /></div>}
                        {specialType === 'SELF_STUN' && <div className="w-7 h-7 bg-pink-500 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><AlertCircle className="w-4 h-4 text-white" /></div>}
                        {specialType === 'FROST_BITE' && <div className="w-7 h-7 bg-blue-600 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Snowflake className="w-4 h-4 text-white" /></div>}
                        {specialType === 'PARASITE' && <div className="w-7 h-7 bg-purple-600 rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main"><Bug className="w-4 h-4 text-white" /></div>}
                        {specialType === 'MYSTERY' && <div className="w-8 h-8 bg-white rounded-full flex items-center justify-center shadow-lg border-2 border-bg-main animate-bounce"><HelpCircle className="w-5 h-5 text-bg-main" /></div>}
                      </div>
                    )}
                    {(isFrozen || isHolidaySnowFrozen) && (
                      <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-cyan-950/50 backdrop-blur-[1.5px] rounded-xl">
                         <motion.div
                           animate={{ rotate: 360 }}
                           transition={{ duration: 6, repeat: Infinity, ease: "linear" }}
                         >
                            <Snowflake className="w-8 h-8 text-cyan-300 opacity-85" />
                         </motion.div>
                         {isHolidaySnowFrozen && (
                           <span className="mt-0.5 px-1.5 py-0.5 rounded bg-cyan-900/90 border border-cyan-300/60 text-[8px] font-black uppercase tracking-wider text-cyan-100">
                             ❄️ ZAMROŻONE NA RUNDĘ
                           </span>
                         )}
                      </div>
                    )}
                    <div 
                      className={`font-black tracking-[0.1em] font-mono leading-none whitespace-nowrap text-center px-1 ${
                        foundData
                          ? 'text-white'
                          : (isFrozen || isHolidaySnowFrozen)
                            ? 'text-cyan-200 opacity-35'
                            : isHolidayActive
                              ? 'text-yellow-400 font-bold'
                              : 'text-accent-red font-bold'
                      }`}
                      style={{ 
                        fontSize: `calc(${word.length > 10 ? Math.max(0.7, 1.8 - (word.length - 10) * 0.1) : (word.length > 7 ? 1.6 : 2.25)}rem * ${wordScale})`,
                        maxWidth: '100%',
                        overflow: 'hidden'
                      }}
                    >
                      {foundData ? word : word.split('').map((char, i) => revealedIndices.includes(i) ? char : '_').join('')}
                      {revealedIndices.length > 0 && !foundData && <Sparkles className="inline-block w-6 h-6 ml-1 text-yellow-500 animate-pulse" />}
                    </div>
                    {foundData && (
                      <motion.div 
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className={`${isCompactLayout ? 'text-[9px]' : 'text-xs'} font-black mt-1 truncate max-w-[95%] opacity-100 px-2 py-0.5 rounded ${
                          gameMode === 'holiday'
                            ? solverTeam === 'blue'
                              ? 'bg-red-950/80 text-yellow-200 border-yellow-400/50'
                              : solverTeam === 'red'
                              ? 'bg-emerald-950/80 text-lime-200 border-lime-400/50'
                              : 'bg-black/60 text-white border-white/10'
                            : gameMode === 'teams'
                            ? solverTeam === 'blue'
                              ? 'bg-blue-950/80 text-blue-200 border-blue-400/40'
                              : solverTeam === 'red'
                              ? 'bg-red-950/80 text-red-200 border-red-400/40'
                              : 'bg-black/60 text-white border-white/10'
                            : 'bg-black/60 text-white border-white/10'
                        } uppercase tracking-tight flex items-center gap-1.5 shadow-sm border`}
                      >
                        {gameMode === 'teams' && solverTeam === 'blue' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-300 shadow-[0_0_4px_#60a5fa] shrink-0" />
                        )}
                        {gameMode === 'teams' && solverTeam === 'red' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-red-300 shadow-[0_0_4px_#f87171] shrink-0" />
                        )}
                        {gameMode === 'holiday' && solverTeam === 'blue' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-yellow-300 shadow-[0_0_4px_#facc15] shrink-0" />
                        )}
                        {gameMode === 'holiday' && solverTeam === 'red' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-lime-300 shadow-[0_0_4px_#84cc16] shrink-0" />
                        )}
                        {gameMode === 'holiday' && foundData.isCoal && (
                          <span className="shrink-0">🪨</span>
                        )}
                        <UserBadges username={foundData.user} size="w-3.5 h-3.5" />
                        <span className="truncate">{foundData.user}</span>
                      </motion.div>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Side Chat Panel */}
        <aside className={`relative z-20 w-96 hidden lg:flex flex-col border rounded-2xl overflow-hidden shadow-2xl ${
          isHolidayActive
            ? 'bg-[#091A12]/95 border-yellow-500/30'
            : 'bg-[#18181b] border-white/10'
        }`}>
          {/* Top Instruction & Feedback Area (MOVED FROM BOTTOM) */}
          <div className={`h-28 border-b flex flex-col items-center justify-center relative overflow-hidden shadow-lg shrink-0 ${
            isHolidayActive
              ? 'bg-[#0E261A] border-yellow-500/20'
              : 'bg-[#1f1f23] border-white/10'
          }`}>
            <div className="w-full h-full flex flex-col items-center justify-center px-4 text-center">
              {gameMode !== 'holiday' && (levelIndex + 1 >= 10 || levelIndex + 1 >= 16) ? (
                <div className="flex flex-col gap-2">
                  {levelIndex + 1 >= 10 && (
                    <motion.span 
                      key={`false-${masterWordFound}`}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className={`${masterWordFound ? 'text-green-400' : 'text-accent-red'} font-black animate-pulse tracking-[0.1em] text-sm uppercase drop-shadow-[0_0_8px_rgba(239,68,68,0.5)]`}
                    >
                      {masterWordFound 
                        ? decoyItems.length > 1
                          ? `✅ LITERY "${decoyItems.map(d => d.char).join(', ')}" BYŁY FAŁSZYWE!`
                          : `✅ LITERA "${decoyItems[0]?.char}" BYŁA FAŁSZYWA!` 
                        : levelIndex + 1 >= 45 
                          ? "⚠️ DWIE LITERY SĄ FAŁSZYWE!" 
                          : "⚠️ JEDNA LITERA JEST FAŁSZYWA!"}
                    </motion.span>
                  )}
                  {levelIndex + 1 >= 16 && (
                    <motion.span 
                      key={`hidden-${masterWordFound}`}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className={`${masterWordFound ? 'text-yellow-300' : 'text-yellow-400'} font-black animate-pulse tracking-[0.1em] text-sm uppercase drop-shadow-[0_0_8px_rgba(250,204,21,0.5)]`}
                    >
                      {masterWordFound 
                        ? hiddenItems.length > 1 
                          ? `✅ LITERY "${hiddenItems.map(h => h.char).join(', ')}" BYŁY UKRYTE!`
                          : `✅ LITERA "${hiddenItems[0]?.char}" BYŁA UKRYTA!` 
                        : levelIndex + 1 >= 30 
                          ? "❓ DWIE LITERY SĄ UKRYTE!" 
                          : "❓ JEDNA LITERA JEST UKRYTA!"}
                    </motion.span>
                  )}
                </div>
              ) : (
                <div className="text-[11px] font-black text-white tracking-[0.18em] uppercase flex flex-col items-center gap-1.5 px-4 text-center">
                  <span className="text-[#bf94ff] drop-shadow-md leading-tight">
                    {gameMode === 'holiday' ? '🎄 ZBIERAJCIE PREZENTY I ❄️ PŁATKI!' : 'WPISUJ HASŁA NA CZACIE TWITCH'}
                  </span>
                  {gameMode === 'holiday' && (
                    <span className="text-[9px] font-bold text-cyan-200/80 tracking-wider">
                      {teamRound === 1
                        ? '4 PŁATKI = ⚪ ŚNIEŻKA • MVP I !snow OD 2. RUNDY'
                        : '4 PŁATKI = ⚪ ŚNIEŻKA • MVP UŻYWA !snow'}
                    </span>
                  )}
                </div>
              )}
            </div>
            
            <AnimatePresence>
              {feedback.type && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className={`absolute inset-0 flex items-center justify-center gap-2 z-10 backdrop-blur-md px-4 text-center
                    ${feedback.type === 'success' ? 'bg-green-500/20 text-green-400' : 
                      feedback.type === 'freeze' ? 'bg-blue-500/20 text-blue-300' : 
                      feedback.type === 'hazard' ? 'bg-red-500/20 text-accent-red' : 'bg-accent-red/20 text-accent-red'}
                  `}
                >
                  {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : 
                   feedback.type === 'freeze' ? <Timer className="w-4 h-4 animate-spin-slow shrink-0" /> : 
                   feedback.type === 'hazard' ? <Skull className="w-4 h-4 animate-bounce shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                  <span className="font-black text-[11px] tracking-wider uppercase leading-tight whitespace-nowrap overflow-hidden text-ellipsis">{feedback.message}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Special Holiday Snowflake / !snow Notice Overlay inside Info Div above Chat */}
            <AnimatePresence>
              {gameMode === 'holiday' && holidaySnowNotice && (
                <motion.div
                  key={`${holidaySnowNotice.message}-${holidaySnowNotice.expiresAt}`}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className={`absolute inset-0 flex items-center justify-center gap-2.5 z-20 backdrop-blur-lg px-4 text-center border-y ${
                    holidaySnowNotice.tone === 'warning'
                      ? 'bg-amber-950/95 text-amber-200 border-amber-400/60 shadow-[inset_0_0_20px_rgba(245,158,11,0.3)]'
                      : holidaySnowNotice.tone === 'freeze'
                        ? 'bg-cyan-950/95 text-cyan-100 border-cyan-400/60 shadow-[inset_0_0_20px_rgba(34,211,238,0.3)]'
                        : 'bg-sky-950/95 text-sky-100 border-sky-400/50 shadow-[inset_0_0_16px_rgba(56,189,248,0.25)]'
                  }`}
                >
                  {holidaySnowNotice.tone === 'warning' ? (
                    <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 animate-bounce" />
                  ) : (
                    <Snowflake className="w-5 h-5 text-cyan-300 shrink-0 animate-pulse" />
                  )}
                  <span className="font-black text-[11px] tracking-wider uppercase leading-snug">
                    {holidaySnowNotice.message}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Consolidated Chat Header */}
          <div className={`p-4 border-b flex items-center justify-between ${
            isHolidayActive
              ? 'border-yellow-500/20 bg-[#091A12]'
              : 'border-white/10 bg-[#18181b]'
          }`}>
            <div className="flex items-center gap-2">
              <FaTwitch className={`w-4 h-4 ${isConnected ? 'text-[#9146ff]' : 'text-neutral-700'}`} />
              <span className="text-[10px] font-black tracking-widest text-white/50 uppercase">TWITCH CHAT</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-black text-[#9146ff] uppercase">{activeChannel}</span>
              <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500 shadow-[0_0_8px_#22c55e]' : 'bg-neutral-700'}`} />
            </div>
          </div>

          <div className="flex-1 p-4 overflow-y-auto space-y-2 custom-scrollbar flex flex-col">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-2 opacity-30">
                <FaTwitch className="w-8 h-8" />
                <span className="text-[10px] font-black tracking-tighter uppercase">CZEKAM NA WIADOMOŚCI...</span>
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <motion.div 
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    key={msg.id} 
                    className={`text-sm break-words border-b border-white/5 pb-2 last:border-0 transition-all ${
                      msg.isCorrect 
                        ? msg.team === 'blue'
                          ? 'bg-blue-600/20 border-blue-500/40 -mx-4 px-4 py-2.5 !border-y shadow-[0_0_15px_rgba(59,130,246,0.2)]'
                          : msg.team === 'red'
                            ? 'bg-red-600/20 border-red-500/40 -mx-4 px-4 py-2.5 !border-y shadow-[0_0_15px_rgba(239,68,68,0.2)]'
                            : msg.team === 'children'
                              ? 'bg-red-600/25 border-yellow-400/45 -mx-4 px-4 py-2.5 !border-y shadow-[0_0_15px_rgba(239,68,68,0.25)]'
                              : msg.team === 'grinch'
                                ? 'bg-emerald-600/25 border-lime-400/45 -mx-4 px-4 py-2.5 !border-y shadow-[0_0_15px_rgba(34,197,94,0.25)]'
                                : 'bg-green-500/20 border-green-500/40 -mx-4 px-4 py-2.5 !border-y shadow-[0_0_15px_rgba(34,197,94,0.1)]' 
                        : ''
                    }`}
                  >
                    <div className="inline-flex items-baseline flex-wrap gap-x-1.5">
                      {msg.team === 'blue' && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 border border-blue-500/40 text-[8px] font-black uppercase tracking-wider">
                          NIEBIESCY
                        </span>
                      )}
                      {msg.team === 'red' && (
                        <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/40 text-[8px] font-black uppercase tracking-wider">
                          CZERWONI
                        </span>
                      )}
                      {msg.team === 'children' && (
                        <span className="px-1.5 py-0.5 rounded bg-red-500/25 text-yellow-200 border border-yellow-400/45 text-[8px] font-black uppercase tracking-wider">
                          DZIECI
                        </span>
                      )}
                      {msg.team === 'grinch' && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-lime-200 border border-lime-400/45 text-[8px] font-black uppercase tracking-wider">
                          GRINCH
                        </span>
                      )}
                      {msg.team === 'spectator' && (
                        <span className="px-1.5 py-0.5 rounded bg-white/5 text-white/40 border border-white/10 text-[8px] font-black uppercase tracking-wider">
                          KIBIC
                        </span>
                      )}
                      <UserBadges username={msg.username} size="w-3.5 h-3.5" />
                      <span className="font-black text-sm" style={{ color: msg.color }}>{msg.username}:</span>
                      <span className={`${
                        msg.isCorrect 
                          ? msg.team === 'blue' 
                            ? 'text-blue-300 font-black tracking-tight scale-105 origin-left inline-block' 
                            : msg.team === 'red'
                              ? 'text-red-300 font-black tracking-tight scale-105 origin-left inline-block'
                              : msg.team === 'children'
                                ? 'text-yellow-300 font-black tracking-tight scale-105 origin-left inline-block'
                                : msg.team === 'grinch'
                                  ? 'text-lime-300 font-black tracking-tight scale-105 origin-left inline-block'
                                  : 'text-green-400 font-black tracking-tighter scale-110 origin-left inline-block' 
                          : 'text-text-secondary'
                      } font-medium`}>
                        {msg.message}
                      </span>
                      {msg.isCorrect && <Sparkles className="w-4 h-4 text-yellow-400 ml-1 animate-bounce" />}
                    </div>
                  </motion.div>
                ))}
                <div id="chat-bottom" />
              </>
            )}
          </div>
        </aside>
      </main>

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #2D2D35;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #E63946;
        }
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
      `}} />

      {renderGlobalOverlays()}
    </div>
  );
}
