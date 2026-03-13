'use client';

import Image from 'next/image';
import React, { useEffect, useRef, useState } from 'react';
import { Play, Settings, Trophy, RotateCcw, Home, Pause, Volume2, VolumeX, Gem, ShoppingCart, Check, Lock, Share2, LogIn, LogOut, User as UserIcon, Loader2 } from 'lucide-react';
import { auth, db, googleProvider, signInWithPopup, onAuthStateChanged, FirebaseUser, collection, query, orderBy, limit, onSnapshot, setDoc, doc, getDoc, Timestamp, handleFirestoreError, OperationType, serverTimestamp } from '../firebase';

// --- Audio System ---
let audioCtx: AudioContext | null = null;

const initAudio = () => {
  if (typeof window === 'undefined') return;
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
};

const playSound = (type: 'jump' | 'powerup' | 'break' | 'gameover' | 'coin' | 'enemy' | 'gem', enabled: boolean) => {
  if (!enabled || !audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);

  const now = audioCtx.currentTime;

  switch (type) {
    case 'jump':
      osc.type = 'square';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(300, now + 0.1);
      gainNode.gain.setValueAtTime(0.1, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.1);
      break;
    case 'powerup':
      osc.type = 'sine';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.linearRampToValueAtTime(800, now + 0.1);
      osc.frequency.linearRampToValueAtTime(1200, now + 0.2);
      gainNode.gain.setValueAtTime(0.1, now);
      gainNode.gain.linearRampToValueAtTime(0, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.2);
      break;
    case 'break':
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(100, now);
      osc.frequency.exponentialRampToValueAtTime(20, now + 0.15);
      gainNode.gain.setValueAtTime(0.1, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
      break;
    case 'gameover':
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(50, now + 0.5);
      gainNode.gain.setValueAtTime(0.2, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.5);
      osc.start(now);
      osc.stop(now + 0.5);
      break;
    case 'coin':
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1000, now);
      osc.frequency.setValueAtTime(1500, now + 0.05);
      gainNode.gain.setValueAtTime(0.1, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.1);
      break;
    case 'gem':
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1200, now);
      osc.frequency.linearRampToValueAtTime(1800, now + 0.1);
      osc.frequency.linearRampToValueAtTime(2400, now + 0.2);
      gainNode.gain.setValueAtTime(0.1, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.2);
      break;
    case 'enemy':
      osc.type = 'square';
      osc.frequency.setValueAtTime(100, now);
      osc.frequency.exponentialRampToValueAtTime(50, now + 0.1);
      gainNode.gain.setValueAtTime(0.1, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.1);
      break;
  }
};

// --- Game Constants ---
const CANVAS_WIDTH = 500;
const CANVAS_HEIGHT = 750;
const GRAVITY = 0.30;
const JUMP_FORCE = -10.5;
const SPRING_FORCE = -17.5;
const JETPACK_SPEED = -13.0;
const PLAYER_ACCEL = 1.45;
const PLAYER_FRICTION = 0.82;
const MAX_SPEED = 9.0;
const PLATFORM_WIDTH = 60;
const PLATFORM_HEIGHT = 15;
const PLAYER_SIZE = 30;

// --- Types ---
type GameState = 'MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER' | 'SHOP';

interface Platform {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  type: 'STATIC' | 'MOVING' | 'FRAGILE' | 'FAKE' | 'CRUMBLING' | 'BOUNCY';
  vx: number;
  broken: boolean;
  opacity: number;
  hitsLeft?: number;
  wobble?: number;
}

interface PowerUp {
  id: number;
  x: number;
  y: number;
  type: 'SPRING' | 'JETPACK' | 'SHIELD' | 'MAGNET' | 'COIN' | 'GEM';
  collected: boolean;
  scale?: number;
}

interface Enemy {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  dead: boolean;
  type: 'STATIC' | 'MOVING' | 'CHASING';
  vx: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  isWind?: boolean;
}

interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  hasShield: boolean;
  jetpackTimer: number;
  magnetTimer: number;
  squash: number;
  stretch: number;
}

const SHOP_COLORS = [
  { id: 'orange', color: '#FF9800', price: 0, name: 'Classic' },
  { id: 'blue', color: '#2196F3', price: 10, name: 'Sky Blue' },
  { id: 'green', color: '#4CAF50', price: 25, name: 'Slime' },
  { id: 'pink', color: '#E91E63', price: 50, name: 'Bubblegum' },
  { id: 'white', color: '#FFFFFF', price: 100, name: 'Ghost' },
  { id: 'gold', color: '#FFD700', price: 250, name: 'Golden' },
];

const SHOP_POWERUPS = [
  { id: 'jetpack', name: 'Jetpack', price: 50, type: 'JETPACK' as const, icon: '🚀', description: 'Blast upwards for 3 seconds' },
  { id: 'shield', name: 'Shield', price: 30, type: 'SHIELD' as const, icon: '🛡️', description: 'Protects from one enemy hit' },
  { id: 'magnet', name: 'Magnet', price: 20, type: 'MAGNET' as const, icon: '🧲', description: 'Attract coins for 5 seconds' },
  { id: 'spring', name: 'Spring', price: 15, type: 'SPRING' as const, icon: '👟', description: 'Massive bounce on next jump' },
];

type Inventory = {
  JETPACK: number;
  SHIELD: number;
  MAGNET: number;
  SPRING: number;
};

export default function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<GameState>('MENU');
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [coins, setCoins] = useState(0);
  const [gems, setGems] = useState(0);
  const [jumpCombo, setJumpCombo] = useState(0);
  const lastSaveTimeRef = useRef(0);
  const comboRef = useRef(0);
  const [level, setLevel] = useState(1);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [playerColor, setPlayerColor] = useState('#FF9800');
  const [unlockedColors, setUnlockedColors] = useState<string[]>(['orange']);
  const [inventory, setInventory] = useState<Inventory>({
    JETPACK: 0,
    SHIELD: 0,
    MAGNET: 0,
    SPRING: 0
  });
  const [shopTab, setShopTab] = useState<'SKINS' | 'POWERUPS'>('POWERUPS');
  const soundEnabledRef = useRef(true);

  // Firebase State
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [touchSide, setTouchSide] = useState<'left' | 'right' | null>(null);

  const syncPurchaseToFirebase = async (newGems: number, newColor: string, newUnlocked: string[], newInventory?: Inventory) => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'users', user.uid), {
        gems: newGems,
        playerColor: newColor,
        unlockedColors: newUnlocked,
        inventory: newInventory || inventory
      }, { merge: true });
    } catch (error) {
      console.error("Failed to sync purchase:", error);
    }
  };

  const syncCoinsAndGemsToFirebase = React.useCallback(async (newCoins: number, newGems: number) => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'users', user.uid), {
        coins: newCoins,
        gems: newGems
      }, { merge: true });
    } catch (error) {
      console.error("Failed to sync currency:", error);
    }
  }, [user]);

  const syncUserProfile = async (u: FirebaseUser) => {
    try {
      const userDoc = await getDoc(doc(db, 'users', u.uid));
      if (!userDoc.exists()) {
        await setDoc(doc(db, 'users', u.uid), {
          uid: u.uid,
          displayName: (u.displayName || 'Anonymous').substring(0, 49),
          photoURL: (u.photoURL || '').substring(0, 499),
          highScore: 0,
          gems: 0,
          coins: 0,
          playerColor: 'orange'
        });
      } else {
        const data = userDoc.data();
        
        // Always trust Firebase for currency and unlocks to prevent infinite money glitches
        if (data.highScore !== undefined) {
          const localHighScore = parseInt(localStorage.getItem('skyward_high_score') || '0', 10);
          const newHighScore = Math.max(data.highScore, localHighScore);
          setHighScore(newHighScore);
          highScoreRef.current = newHighScore;
          localStorage.setItem('skyward_high_score', newHighScore.toString());
        }
        
        if (data.gems !== undefined) {
          setGems(data.gems);
          localStorage.setItem('skyward_gems', data.gems.toString());
        }
        
        if (data.coins !== undefined) {
          setCoins(data.coins);
          localStorage.setItem('skyward_coins', data.coins.toString());
        }
        
        if (data.playerColor) {
          setPlayerColor(data.playerColor);
          localStorage.setItem('skyward_color', data.playerColor);
        }
        
        if (data.unlockedColors) {
          setUnlockedColors(data.unlockedColors);
          localStorage.setItem('skyward_unlocked_colors', JSON.stringify(data.unlockedColors));
        }

        if (data.inventory) {
          setInventory(data.inventory);
          localStorage.setItem('skyward_inventory', JSON.stringify(data.inventory));
        }
      }
    } catch (error) {
      console.error("User sync error:", error);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      userRef.current = u;
      setIsAuthLoading(false);
      if (u) {
        // Sync user data if needed
        syncUserProfile(u);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'leaderboard'), orderBy('score', 'desc'), limit(10));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const entries = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setLeaderboard(entries);
    }, (error) => {
      console.error("Leaderboard fetch error:", error);
    });
    return () => unsubscribe();
  }, []);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error("Login error:", error);
    }
  };

  const handleLogout = () => auth.signOut();

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const savedHighScore = localStorage.getItem('skyward_high_score');
    const savedCoins = localStorage.getItem('skyward_coins');
    const savedGems = localStorage.getItem('skyward_gems');
    const savedColor = localStorage.getItem('skyward_color');
    const savedUnlocked = localStorage.getItem('skyward_unlocked_colors');
    const savedInventory = localStorage.getItem('skyward_inventory');

    requestAnimationFrame(() => {
      if (savedHighScore) {
        const hs = parseInt(savedHighScore, 10);
        setHighScore(hs);
        highScoreRef.current = hs;
      }
      if (savedCoins) setCoins(parseInt(savedCoins, 10));
      if (savedGems) setGems(parseInt(savedGems, 10));
      if (savedColor) setPlayerColor(savedColor);
      if (savedUnlocked) setUnlockedColors(JSON.parse(savedUnlocked));
      if (savedInventory) setInventory(JSON.parse(savedInventory));
    });
  }, []);

  // Input state
  const keys = useRef<{ [key: string]: boolean }>({});
  const touchX = useRef<number | null>(null);

  // Game state refs (to avoid dependency issues in requestAnimationFrame)
  const playerRef = useRef<Player>({
    x: CANVAS_WIDTH / 2 - PLAYER_SIZE / 2,
    y: CANVAS_HEIGHT - 100,
    vx: 0,
    vy: 0,
    width: PLAYER_SIZE,
    height: PLAYER_SIZE,
    hasShield: false,
    jetpackTimer: 0,
    magnetTimer: 0,
    squash: 1,
    stretch: 1,
  });
  const platformsRef = useRef<Platform[]>([]);
  const powerUpsRef = useRef<PowerUp[]>([]);
  const enemiesRef = useRef<Enemy[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const cameraYRef = useRef(0);
  const scoreRef = useRef(0);
  const levelRef = useRef(1);
  const highScoreRef = useRef(0);
  const userRef = useRef<FirebaseUser | null>(null);
  const lastPlatformYRef = useRef(CANVAS_HEIGHT);
  const platformIdCounter = useRef(0);
  const lastPlatformIdRef = useRef<number | null>(null);
  const consecutiveRiskyRef = useRef(0);
  const animationFrameId = useRef<number>(0);
  const screenShakeRef = useRef({ timer: 0, intensity: 0 });
  const windForceRef = useRef(0);

  // --- Initialization ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { keys.current[e.code] = true; };
    const handleKeyUp = (e: KeyboardEvent) => { keys.current[e.code] = false; };
    
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      cancelAnimationFrame(animationFrameId.current);
    };
  }, []);

  const initGame = () => {
    initAudio();
    playerRef.current = {
      x: CANVAS_WIDTH / 2 - PLAYER_SIZE / 2,
      y: CANVAS_HEIGHT - 100,
      vx: 0,
      vy: 0,
      width: PLAYER_SIZE,
      height: PLAYER_SIZE,
      hasShield: false,
      jetpackTimer: 0,
      magnetTimer: 0,
      squash: 1,
      stretch: 1,
    };
    cameraYRef.current = 0;
    scoreRef.current = 0;
    levelRef.current = 1;
    setScore(0);
    setLevel(1);
    lastPlatformYRef.current = CANVAS_HEIGHT;
    platformsRef.current = [];
    powerUpsRef.current = [];
    enemiesRef.current = [];
    particlesRef.current = [];
    platformIdCounter.current = 0;
    lastPlatformIdRef.current = null;
    consecutiveRiskyRef.current = 0;
    screenShakeRef.current = { timer: 0, intensity: 0 };
    windForceRef.current = 0;

    // Initial platforms
    for (let i = 0; i < 15; i++) {
      generatePlatform(CANVAS_HEIGHT - i * 60);
    }
    // Ensure a safe platform exactly under the player
    platformsRef.current.push({
      id: platformIdCounter.current++,
      x: CANVAS_WIDTH / 2 - PLATFORM_WIDTH / 2,
      y: CANVAS_HEIGHT - 20,
      width: PLATFORM_WIDTH,
      height: PLATFORM_HEIGHT,
      type: 'STATIC',
      vx: 0,
      broken: false,
      opacity: 1,
    });

    setGameState('PLAYING');
  };

  const generatePlatform = (y: number, customWidth?: number, customType?: typeof PLATFORM_TYPES[number], customX?: number, forceSpawn: boolean = false): Platform | null => {
    const currentScore = scoreRef.current;
    let type: typeof PLATFORM_TYPES[number] = customType || 'STATIC';
    let vx = 0;

    if (!customType) {
      const rand = Math.random();
      
      const riskyLimit = currentScore > 8000 ? 1 : 2;
      const forceSolid = consecutiveRiskyRef.current >= riskyLimit;

      if (forceSolid) {
        type = Math.random() < 0.2 ? 'BOUNCY' : 'STATIC';
        consecutiveRiskyRef.current = 0;
      } else if (currentScore > 8000) {
        // High Score Balance: Reduce FAKE rate and prioritize STATIC/BOUNCY
        if (rand < 0.20) type = 'MOVING';
        else if (rand < 0.35) type = 'CRUMBLING';
        else if (rand < 0.45) type = 'FAKE'; // Reduced to 10%
        else if (rand < 0.55) type = 'FRAGILE';
        else if (rand < 0.75) type = 'BOUNCY';
        else type = 'STATIC'; // Increased base safety
      } else if (currentScore > 5000) {
        if (rand < 0.20) type = 'MOVING';
        else if (rand < 0.35) type = 'CRUMBLING';
        else if (rand < 0.45) type = 'FAKE';
        else if (rand < 0.55) type = 'FRAGILE';
        else if (rand < 0.70) type = 'BOUNCY';
      } else if (currentScore > 2500) {
        if (rand < 0.15) type = 'MOVING';
        else if (rand < 0.25) type = 'CRUMBLING';
        else if (rand < 0.35) type = 'BOUNCY';
      } else if (currentScore > 1000) {
        if (rand < 0.10) type = 'MOVING';
        else if (rand < 0.20) type = 'BOUNCY';
      }

      // Track risky platforms
      if (type === 'FAKE' || type === 'FRAGILE' || type === 'CRUMBLING') {
        consecutiveRiskyRef.current++;
      } else {
        consecutiveRiskyRef.current = 0;
      }
    }

    if (type === 'MOVING') {
      vx = (Math.random() * 2 + 1.5) * (Math.random() > 0.5 ? 1 : -1);
      if (currentScore > 2500) vx *= 1.2;
    }

    // Organic Width Scaling: Platforms get narrower as the score increases
    const minWidth = 65;
    const maxWidth = PLATFORM_WIDTH;
    const scoreFactor = Math.min(currentScore / 15000, 1);
    const targetWidth = maxWidth - (scoreFactor * (maxWidth - minWidth));
    
    const pWidth = customWidth || (targetWidth + (Math.random() * 20 - 10));
    let x = customX !== undefined ? customX : Math.random() * (CANVAS_WIDTH - pWidth);
    
    // UNIVERSAL COLLISION CHECK (Enforced for all generations)
    let finalX = x;
    let finalY = y;
    let success = false;

    // We allow a small "nudge" even for customX to prevent overlapping
    const maxNudge = customX !== undefined ? 30 : 200; 
    
    for (let attempt = 0; attempt < 20; attempt++) {
      const currentX = customX !== undefined ? 
        (customX + (attempt === 0 ? 0 : (attempt % 2 === 0 ? attempt * 2 : -attempt * 2))) : 
        Math.random() * (CANVAS_WIDTH - pWidth);
      
      // Keep within bounds
      const boundedX = Math.max(0, Math.min(CANVAS_WIDTH - pWidth, currentX));

      const hasOverlap = platformsRef.current.some(p => {
        const verticalDist = Math.abs(p.y - y);
        
        // [ANTI-CLUSTERING] Hard vertical exclusion: No two platforms within 45px vertically, regardless of X.
        if (verticalDist < 45) return true;

        // Vertical buffer: 60px standard, 120px above BOUNCY (with horizontal check)
        const verticalOverlap = verticalDist < (p.type === 'BOUNCY' && p.y > y ? 120 : 60);
        
        // Horizontal buffer: 25px
        const margin = 25;
        const horizontalOverlap = (boundedX < p.x + p.width + margin) && (boundedX + pWidth + margin > p.x);

        // Lane Clearance: MOVING platforms reserve their entire horizontal lane travel path
        if (type === 'MOVING' || p.type === 'MOVING') {
          return verticalDist < 50; 
        }
        
        return verticalOverlap && horizontalOverlap;
      });
      
      if (!hasOverlap) {
        finalX = boundedX;
        success = true;
        break;
      }
      
      // Attempt 15-20: Try shifting target Y slightly if stuck (Emergency Search)
      if (attempt >= 15 && forceSpawn) {
        y += (attempt % 2 === 0 ? 5 : -5);
      }

      if (customX !== undefined && attempt > 10) break; // Don't nudge too far from intended pattern spot
    }

    if (!success && customX === undefined && !forceSpawn) {
      // If we can't find a spot, just don't spawn (prevents clustering)
      return null; 
    }

    // Force spawn if necessary (for emergency save points)
    if (!success && forceSpawn) {
      finalX = customX !== undefined ? Math.max(0, Math.min(CANVAS_WIDTH - pWidth, customX)) : (CANVAS_WIDTH - pWidth) / 2;
    }

    const platform: Platform = {
      id: platformIdCounter.current++,
      x: finalX,
      y: finalY,
      width: pWidth,
      height: PLATFORM_HEIGHT,
      type,
      vx,
      broken: false,
      opacity: 1,
      hitsLeft: type === 'CRUMBLING' ? 3 : undefined,
    };

    platformsRef.current.push(platform);
    lastPlatformYRef.current = Math.min(lastPlatformYRef.current, y);

    // Power-up generation logic
    const powerChance = type === 'STATIC' ? 0.15 : (type === 'BOUNCY' ? 0.05 : 0);
    if (Math.random() < powerChance) {
      const pTypeRand = Math.random();
      let pType: PowerUp['type'] = 'COIN';
      if (pTypeRand < 0.08) pType = 'GEM';
      else if (pTypeRand < 0.18) pType = 'JETPACK';
      else if (pTypeRand < 0.38) pType = 'SHIELD';
      else if (pTypeRand < 0.58) pType = 'MAGNET';
      else if (pTypeRand < 0.78) pType = 'SPRING';

      powerUpsRef.current.push({
        id: platformIdCounter.current++,
        x: platform.x + platform.width / 2 - 10,
        y: platform.y - 25,
        type: pType,
        collected: false,
      });
    }

    return platform;
  };

  const lastSpawnedTypeRef = useRef<typeof PLATFORM_TYPES[number]>('STATIC');

  const spawnPattern = (baseY: number) => {
    const currentScore = scoreRef.current;
    const rand = Math.random();
    const intensity = Math.min(currentScore / 12000, 1);
    
    const getSafeGap = (min: number, max: number) => {
      const cap = 142;
      return min + (Math.random() * (Math.min(max, cap) - min));
    };

    const spawnedInPattern: number[] = [];
    const spawnAndTrack = (y: number, w: number, t: typeof PLATFORM_TYPES[number], x?: number) => {
      const p = generatePlatform(y, w, t, x);
      if (p) spawnedInPattern.push(p.id);
      return p;
    };

    const spawnItemAt = (x: number, y: number, type: PowerUp['type']) => {
      powerUpsRef.current.push({
        id: platformIdCounter.current++,
        x,
        y,
        type,
        collected: false,
      });
    };

    const rollbackPattern = () => {
      platformsRef.current = platformsRef.current.filter(p => !spawnedInPattern.includes(p.id));
    };

    // GAUNTLET ARCHETYPES
    if (rand < 0.12 * intensity && currentScore > 2000) {
      // THE WINDMILL
      const midY = baseY - 110;
      const p1 = spawnAndTrack(midY, 45, 'STATIC', CANVAS_WIDTH/2 - 22.5);
      const p2 = spawnAndTrack(midY - 50, 65, 'MOVING', 30);
      const p3 = spawnAndTrack(midY - 130, 65, 'MOVING', CANVAS_WIDTH - 95);
      
      if (!p1 || !p2 || !p3) {
        rollbackPattern();
      } else {
        lastSpawnedTypeRef.current = 'MOVING';
        return 180;
      }
    } 
    
    if (rand < 0.20 * intensity && currentScore > 4000) {
      // GEM ISLAND
      const xStart = 50 + Math.random() * (CANVAS_WIDTH - 200);
      const p1 = spawnAndTrack(baseY, 40, 'STATIC', xStart);
      const p2 = spawnAndTrack(baseY - 75, 40, 'BOUNCY', xStart + 60);
      const p3 = spawnAndTrack(baseY - 145, 40, 'STATIC', xStart + 120);
      
      if (!p1 || !p2 || !p3) {
        rollbackPattern();
      } else {
        powerUpsRef.current.push({
          id: platformIdCounter.current++,
          x: xStart + 60 + 10,
          y: baseY - 75 - 30,
          type: 'GEM',
          collected: false,
        });
        lastSpawnedTypeRef.current = 'STATIC';
        return 190;
      }
    }

    if (rand < 0.18 && currentScore > 600) {
      // STAIRS
      const steps = 3 + Math.floor(Math.random() * 2);
      const dir = Math.random() > 0.5 ? 1 : -1;
      const xStart = dir === 1 ? 40 : CANVAS_WIDTH - 100;
      let allSpawned = true;
      for (let i = 0; i < steps; i++) {
        const type = (i === steps - 1) ? 'STATIC' : (Math.random() < 0.25 ? 'FRAGILE' : 'STATIC');
        if (!spawnAndTrack(baseY - i * 85, 45, type, xStart + i * 50 * dir)) {
          allSpawned = false;
          break;
        }
      }
      if (!allSpawned) {
        rollbackPattern();
      } else {
        lastSpawnedTypeRef.current = 'STATIC';
        return steps * 85;
      }
    } 

    if (rand < 0.3 && currentScore > 1200) {
      // DUAL CLUSTER (Refactored for vertical separation)
      const gapY = getSafeGap(110, 140);
      const xOffset = 180 + Math.random() * 50;
      const xStart = Math.random() * (CANVAS_WIDTH - xOffset - 50);
      const p1 = spawnAndTrack(baseY, 50, 'STATIC', xStart);
      const p2 = spawnAndTrack(baseY - 60, 50, 'STATIC', xStart + xOffset); // 60px vertical gap
      if (!p1 || !p2) {
        rollbackPattern();
      } else {
        lastSpawnedTypeRef.current = 'STATIC';
        return gapY;
      }
    }

    // NEW MASTERCLASS ARCHETYPES
    if (rand < 0.15 * intensity && currentScore > 6000) {
      // THE VORTEX: Circular formation
      const centerX = CANVAS_WIDTH / 2;
      const centerY = baseY - 120;
      const radius = 80;
      let allOk = true;
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        const px = centerX + Math.cos(angle) * radius - 20;
        const py = centerY + Math.sin(angle) * radius;
        if (!spawnAndTrack(py, 40, 'STATIC', px)) {
          allOk = false;
          break;
        }
      }
      if (!allOk) {
        rollbackPattern();
      } else {
        spawnItemAt(centerX - 10, centerY - 10, 'GEM');
        lastSpawnedTypeRef.current = 'STATIC';
        return 240;
      }
    }

    if (rand < 0.12 * intensity && currentScore > 3000) {
      // THE SNAKE: Winding horizontal chain
      const steps = 6;
      let curX = 50 + Math.random() * (CANVAS_WIDTH - 150);
      let allOk = true;
      for (let i = 0; i < steps; i++) {
        const type = i % 2 === 0 ? 'FRAGILE' : 'CRUMBLING';
        if (!spawnAndTrack(baseY - i * 70, 45, type, curX)) {
          allOk = false;
          break;
        }
        curX += (Math.random() > 0.5 ? 60 : -60);
        curX = Math.max(20, Math.min(CANVAS_WIDTH - 70, curX));
      }
      if (!allOk) {
        rollbackPattern();
      } else {
        lastSpawnedTypeRef.current = 'CRUMBLING';
        return steps * 70;
      }
    }

    if (rand < 0.10 * intensity && currentScore > 5000) {
      // THE GAUNTLET: Sequential narrow movers
      const count = 3;
      let allOk = true;
      for (let i = 0; i < count; i++) {
        if (!spawnAndTrack(baseY - i * 110, 50, 'MOVING', i % 2 === 0 ? 20 : CANVAS_WIDTH - 70)) {
          allOk = false;
          break;
        }
      }
      if (!allOk) {
        rollbackPattern();
      } else {
        lastSpawnedTypeRef.current = 'MOVING';
        return count * 110;
      }
    }

    if (rand < 0.08 * intensity && currentScore > 7000) {
      // THE SKY BRIDGE: Dense horizontal rewards
      const xStart = 40;
      const count = 4;
      let allOk = true;
      for (let i = 0; i < count; i++) {
        const p = spawnAndTrack(baseY, 45, 'STATIC', xStart + i * 100);
        if (!p) {
          allOk = false;
          break;
        }
        if (Math.random() < 0.7) spawnItemAt(p.x + 15, p.y - 25, 'COIN');
      }
      if (!allOk) {
        rollbackPattern();
      } else {
        lastSpawnedTypeRef.current = 'STATIC';
        return 160;
      }
    }

    // EMERGENCY FALLBACK / DEFAULT
    const gap = getSafeGap(75 + (intensity * 40), 100 + (intensity * 60));
    const finalP = generatePlatform(baseY - gap, undefined, undefined, undefined, true); // Force spawn fallback
    lastSpawnedTypeRef.current = finalP?.type || 'STATIC';
    return gap;
  };

  const PLATFORM_TYPES = ['STATIC', 'MOVING', 'FRAGILE', 'FAKE', 'CRUMBLING', 'BOUNCY'] as const;

  // --- Main Game Loop ---
  useEffect(() => {
    if (gameState !== 'PLAYING') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let lastTime = performance.now();

    const update = (time: number) => {
      // Clamp dt to 0.1s max to prevent physics explosions if tab is inactive
      const dt = Math.min((time - lastTime) / 1000, 0.1);
      lastTime = time;

      const player = playerRef.current;

      // Animation recovery
      player.squash += (1 - player.squash) * 0.15;
      player.stretch += (1 - player.stretch) * 0.15;

      // Helper for particles
      const spawnParticles = (x: number, y: number, color: string, count: number, speed: number = 2) => {
        for (let i = 0; i < count; i++) {
          particlesRef.current.push({
            x,
            y,
            vx: (Math.random() - 0.5) * speed * 2,
            vy: (Math.random() - 0.5) * speed * 2 - (speed * 0.5),
            life: 1,
            maxLife: 1,
            color,
            size: Math.random() * 4 + 2,
          });
        }
      };

      // Input handling
      let moveDir = 0;
      if (keys.current['ArrowLeft'] || keys.current['KeyA']) {
        moveDir = -1;
      } else if (keys.current['ArrowRight'] || keys.current['KeyD']) {
        moveDir = 1;
      } else if (touchX.current !== null) {
        // Deadzone in the middle (20px)
        const deadzone = 20;
        const centerX = CANVAS_WIDTH / 2;
        if (touchX.current < centerX - deadzone) {
          moveDir = -1;
        } else if (touchX.current > centerX + deadzone) {
          moveDir = 1;
        }
      }

      if (moveDir !== 0) {
        player.vx += moveDir * PLAYER_ACCEL;
      } else {
        // Apply stronger friction when no input is given for a "snappier" stop
        player.vx *= 0.75; 
      }
      
      player.vx *= PLAYER_FRICTION;

      // Clamp speed
      if (Math.abs(player.vx) > MAX_SPEED) {
        player.vx = Math.sign(player.vx) * MAX_SPEED;
      }
      
      // Stop completely if very slow
      if (Math.abs(player.vx) < 0.1) player.vx = 0;

      // Update wind force (active from level 3, 2500+ points)
      if (levelRef.current >= 3) {
        // Softened wind force (up to 0.8 at high scores)
        const windIntensity = 0.3 + (Math.min(scoreRef.current / 20000, 0.5));
        windForceRef.current = Math.sin(performance.now() / 3000) * windIntensity;
        player.vx += windForceRef.current;
        
        // Spawn wind particles more sparsely
        if (Math.abs(windForceRef.current) > 0.15 && Math.random() < 0.15) {
          const isLeftToRight = windForceRef.current > 0;
          particlesRef.current.push({
            x: isLeftToRight ? -20 : CANVAS_WIDTH + 20,
            y: cameraYRef.current + Math.random() * CANVAS_HEIGHT,
            vx: windForceRef.current * 8 + (Math.random() * 2 - 1),
            vy: (Math.random() - 0.5) * 1,
            life: 2.5, // Long life to cross screen
            maxLife: 2.5,
            color: 'rgba(255, 255, 255, 0.4)',
            size: Math.random() * 3 + 2,
            isWind: true,
          });
        }
      } else {
        windForceRef.current = 0;
      }

      // Physics
      player.x += player.vx;
      
      if (player.jetpackTimer > 0) {
        player.vy = JETPACK_SPEED;
        player.jetpackTimer -= dt;
        
        // Spawn exhaust particles
        if (Math.random() < 0.8) {
          const isLeft = Math.random() > 0.5;
          const px = isLeft ? player.x - 3 : player.x + player.width + 3;
          const py = player.y + 30;
          particlesRef.current.push({
            x: px + (Math.random() - 0.5) * 4,
            y: py,
            vx: (Math.random() - 0.5) * 2,
            vy: Math.random() * 6 + 4, // Shoot downwards
            life: 0.4 + Math.random() * 0.4,
            maxLife: 0.8,
            color: Math.random() > 0.4 ? '#FF5722' : '#FFEB3B',
            size: Math.random() * 5 + 3,
          });
          
          // Occasional smoke particles
          if (Math.random() < 0.3) {
            particlesRef.current.push({
              x: px + (Math.random() - 0.5) * 6,
              y: py + 10,
              vx: (Math.random() - 0.5) * 3,
              vy: Math.random() * 3 + 2,
              life: 0.6 + Math.random() * 0.4,
              maxLife: 1,
              color: 'rgba(150, 150, 150, 0.5)',
              size: Math.random() * 6 + 4,
            });
          }
        }
      } else {
        player.vy += GRAVITY;
      }
      
      player.y += player.vy;

      // Trail particles
      if (Math.abs(player.vy) > 5 || Math.abs(player.vx) > 5) {
        if (Math.random() < 0.3) {
          particlesRef.current.push({
            x: player.x + (Math.random() - 0.5) * 10,
            y: player.y + (Math.random() - 0.5) * 10,
            vx: 0,
            vy: 0,
            life: 0.3,
            maxLife: 0.3,
            color: playerColor + '44',
            size: player.width,
          });
        }
      }

      if (player.magnetTimer > 0) {
        player.magnetTimer -= dt;
      }

      if (screenShakeRef.current.timer > 0) {
        screenShakeRef.current.timer -= dt;
      }

      // Screen wrap with visual effects
      if (player.x > CANVAS_WIDTH) {
        player.x = -player.width;
        spawnParticles(0, player.y + player.height/2, playerColor, 10, 3);
        spawnParticles(CANVAS_WIDTH, player.y + player.height/2, playerColor, 10, 3);
      }
      if (player.x + player.width < 0) {
        player.x = CANVAS_WIDTH;
        spawnParticles(CANVAS_WIDTH, player.y + player.height/2, playerColor, 10, 3);
        spawnParticles(0, player.y + player.height/2, playerColor, 10, 3);
      }

      // Camera follow
      if (player.y < cameraYRef.current + CANVAS_HEIGHT / 2) {
        const diff = (cameraYRef.current + CANVAS_HEIGHT / 2) - player.y;
        cameraYRef.current -= diff;
        scoreRef.current = Math.max(scoreRef.current, Math.floor(-cameraYRef.current));
        setScore(scoreRef.current);

        // Update level
        if (scoreRef.current > 8000 && levelRef.current !== 5) { levelRef.current = 5; setLevel(5); }
        else if (scoreRef.current > 5000 && scoreRef.current <= 8000 && levelRef.current !== 4) { levelRef.current = 4; setLevel(4); }
        else if (scoreRef.current > 2500 && scoreRef.current <= 5000 && levelRef.current !== 3) { levelRef.current = 3; setLevel(3); }
        else if (scoreRef.current > 1000 && scoreRef.current <= 2500 && levelRef.current !== 2) { levelRef.current = 2; setLevel(2); }
      }

      // Generate new platforms
      while (lastPlatformYRef.current > cameraYRef.current - 100) {
        spawnPattern(lastPlatformYRef.current);
      }

      // Cleanup offscreen objects
      platformsRef.current = platformsRef.current.filter(p => p.y < cameraYRef.current + CANVAS_HEIGHT + 50 && !p.broken);
      powerUpsRef.current = powerUpsRef.current.filter(p => p.y < cameraYRef.current + CANVAS_HEIGHT + 50 && !p.collected);
      enemiesRef.current = enemiesRef.current.filter(e => e.y < cameraYRef.current + CANVAS_HEIGHT + 50 && !e.dead);

      // Update particles
      particlesRef.current.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        if (!p.isWind) p.vy += GRAVITY * 0.5;
        p.life -= dt * (p.isWind ? 1 : 2);
      });
      particlesRef.current = particlesRef.current.filter(p => p.life > 0);

      // Update power-ups scale
      powerUpsRef.current.forEach(p => {
        p.scale = 1 + Math.sin(performance.now() / 200) * 0.1;
      });

      // Platform updates & collisions
      platformsRef.current.forEach(p => {
        if (p.type === 'MOVING') {
          p.x += p.vx;
          if (p.x < 0 || p.x + p.width > CANVAS_WIDTH) p.vx *= -1;
        }
        p.wobble = (p.wobble || 0) * 0.85;
        if (p.type === 'FAKE') {
          // Fake platforms fade out when player is near
          if (Math.abs(player.y - p.y) < 200) {
            // Slower fading at higher scores (>= 6000) for better balance
            const fadeSpeed = scoreRef.current >= 6000 ? 0.005 : 0.01;
            p.opacity -= fadeSpeed;
            if (p.opacity <= 0) p.broken = true;
          }
        }

        // Collision (only falling down)
        if (player.vy > 0 && player.jetpackTimer <= 0) {
          const prevBottom = player.y + player.height - player.vy;
          if (
            player.x + player.width > p.x &&
            player.x < p.x + p.width &&
            player.y + player.height >= p.y &&
            prevBottom <= p.y + 10 // Added tolerance
          ) {
            // Same-platform check: reset combo if player lands on the same block they left
            if (lastPlatformIdRef.current === p.id) {
              comboRef.current = 0;
            } else {
              comboRef.current++;
            }
            
            setJumpCombo(comboRef.current);
            lastPlatformIdRef.current = p.id;

            // Visual feedback for high combo
            if (comboRef.current >= 5) {
              spawnParticles(player.x + player.width/2, player.y + player.height, '#FFD700', 8, 4);
              if (comboRef.current % 5 === 0) {
                screenShakeRef.current = { timer: 0.2, intensity: 8 };
              }
            }

            if (p.type === 'FRAGILE') {
              p.broken = true;
              player.vy = JUMP_FORCE * 0.85; // Increased from 0.65
              player.stretch = 1.3;
              player.squash = 0.8;
              playSound('break', soundEnabledRef.current);
              spawnParticles(p.x + p.width / 2, p.y + p.height / 2, '#795548', 15, 3);
              screenShakeRef.current = { timer: 0.15, intensity: 6 };
            } else if (p.type === 'CRUMBLING') {
              if (p.hitsLeft !== undefined) {
                p.hitsLeft -= 1;
                if (p.hitsLeft <= 0) {
                  p.broken = true;
                  player.vy = JUMP_FORCE * 0.95; // Increased from 0.8
                  player.stretch = 1.4;
                  player.squash = 0.7;
                  playSound('break', soundEnabledRef.current);
                  spawnParticles(p.x + p.width / 2, p.y + p.height / 2, '#9E9E9E', 20, 4);
                  screenShakeRef.current = { timer: 0.15, intensity: 6 };
                } else {
                  player.vy = JUMP_FORCE;
                  player.y = p.y - player.height;
                  player.stretch = 1.5;
                  player.squash = 0.6;
                  playSound('jump', soundEnabledRef.current);
                  spawnParticles(player.x + player.width / 2, player.y + player.height, '#9E9E9E', 8, 1.5);
                  screenShakeRef.current = { timer: 0.1, intensity: 3 };
                }
              }
            } else if (p.type === 'BOUNCY') {
              player.vy = SPRING_FORCE * 0.8;
              player.y = p.y - player.height;
              player.stretch = 1.8;
              player.squash = 0.5;
              p.wobble = 10;
              playSound('jump', soundEnabledRef.current);
              spawnParticles(player.x + player.width / 2, player.y + player.height, '#CDDC39', 12, 2);
              screenShakeRef.current = { timer: 0.15, intensity: 5 };
            } else if (p.type !== 'FAKE' || p.opacity > 0.5) {
              player.vy = JUMP_FORCE;
              player.y = p.y - player.height;
              player.stretch = 1.5;
              player.squash = 0.6;
              p.wobble = 5;
              playSound('jump', soundEnabledRef.current);
              spawnParticles(player.x + player.width / 2, player.y + player.height, 'rgba(255,255,255,0.6)', 8, 1.5);
              screenShakeRef.current = { timer: 0.1, intensity: 3 };
            }
          }
        }
      });

      // Power-up collisions
      powerUpsRef.current.forEach(p => {
        // Magnet effect
        if (player.magnetTimer > 0 && (p.type === 'COIN' || p.type === 'GEM')) {
          const dx = player.x + player.width / 2 - (p.x + 10);
          const dy = player.y + player.height / 2 - (p.y + 10);
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 150) {
            p.x += dx * 0.05;
            p.y += dy * 0.05;
          }
        }

        if (
          player.x < p.x + 20 &&
          player.x + player.width > p.x &&
          player.y < p.y + 20 &&
          player.y + player.height > p.y
        ) {
          p.collected = true;
          let pColor = '#FFF';
          if (p.type === 'SPRING') {
            player.vy = SPRING_FORCE;
            player.stretch = 2.0;
            player.squash = 0.4;
            playSound('powerup', soundEnabledRef.current);
            pColor = '#FFEB3B';
            spawnParticles(player.x + player.width / 2, player.y + player.height, pColor, 15, 3);
            screenShakeRef.current = { timer: 0.2, intensity: 8 };
          }
          if (p.type === 'JETPACK') {
            player.jetpackTimer = 3;
            playSound('powerup', soundEnabledRef.current);
            pColor = '#FF5722';
          }
          if (p.type === 'SHIELD') {
            player.hasShield = true;
            playSound('powerup', soundEnabledRef.current);
            pColor = '#00BCD4';
          }
          if (p.type === 'MAGNET') {
            player.magnetTimer = 5;
            playSound('powerup', soundEnabledRef.current);
            pColor = '#9C27B0';
          }
          if (p.type === 'COIN') {
            playSound('coin', soundEnabledRef.current);
            pColor = '#FFD700';
            setCoins(c => {
              // Bonus based on combo
              const bonus = Math.floor(comboRef.current / 10);
              const newCoins = c + 1 + bonus;
              localStorage.setItem('skyward_coins', newCoins.toString());
              return newCoins;
            });
          }
          if (p.type === 'GEM') {
            playSound('gem', soundEnabledRef.current);
            pColor = '#E040FB';
            setGems(g => {
              const newGems = g + 1;
              localStorage.setItem('skyward_gems', newGems.toString());
              return newGems;
            });
            spawnParticles(p.x + 10, p.y + 10, pColor, 30, 5);
            spawnParticles(p.x + 10, p.y + 10, '#FFFFFF', 15, 6);
          } else {
            spawnParticles(p.x + 10, p.y + 10, pColor, 12, 2);
          }
        }
      });

      // Enemy updates & collisions
      enemiesRef.current.forEach(e => {
        // Enemy movement
        if (e.type === 'MOVING') {
          e.x += e.vx;
          if (e.x < 0 || e.x + e.width > CANVAS_WIDTH) e.vx *= -1;
        } else if (e.type === 'CHASING') {
          if (e.x + e.width / 2 < player.x + player.width / 2) e.x += 0.5;
          else e.x -= 0.5;
        }

        if (
          player.x < e.x + e.width &&
          player.x + player.width > e.x &&
          player.y < e.y + e.height &&
          player.y + player.height > e.y
        ) {
          // Hit from top
          if (player.vy > 0 && player.y + player.height < e.y + e.height / 2) {
            e.dead = true;
            player.vy = JUMP_FORCE;
            playSound('enemy', soundEnabledRef.current);
            spawnParticles(e.x + e.width / 2, e.y + e.height / 2, '#F44336', 20, 4);
            spawnParticles(player.x + player.width / 2, player.y + player.height, 'rgba(255,255,255,0.6)', 8, 1.5);
          } else {
            // Hit from side/bottom
            if (player.hasShield) {
              player.hasShield = false;
              e.dead = true;
              playSound('break', soundEnabledRef.current);
              spawnParticles(e.x + e.width / 2, e.y + e.height / 2, '#F44336', 20, 4);
              spawnParticles(player.x + player.width / 2, player.y + player.height / 2, '#00BCD4', 15, 3);
            } else if (player.jetpackTimer <= 0) {
              handleGameOver();
            }
          }
        }
      });

      // Game Over condition with Savior Mechanic
      if (player.y > cameraYRef.current + CANVAS_HEIGHT) {
        // Savior Mechanic: If falling, spawn a bounce platform once per 45s
        const canSave = (performance.now() - lastSaveTimeRef.current) > 45000;
        if (canSave && player.vy > 0 && gameState === 'PLAYING') {
          lastSaveTimeRef.current = performance.now();
          const saviorX = Math.max(0, Math.min(CANVAS_WIDTH - 100, player.x - 30));
          generatePlatform(cameraYRef.current + CANVAS_HEIGHT - 20, 100, 'BOUNCY', saviorX);
          playSound('powerup', soundEnabledRef.current);
          screenShakeRef.current = { timer: 0.3, intensity: 10 };
          spawnParticles(player.x + player.width/2, cameraYRef.current + CANVAS_HEIGHT, '#00BCD4', 30, 8);
        } else {
          handleGameOver();
        }
      }

      draw(ctx);
      animationFrameId.current = requestAnimationFrame(update);
    };

    function handleGameOver() {
      setGameState('GAME_OVER');
      playSound('gameover', soundEnabledRef.current);
      comboRef.current = 0;
      setJumpCombo(0);
      lastPlatformIdRef.current = null;
      
      const currentScore = scoreRef.current;
      
      if (currentScore > highScoreRef.current) {
        setHighScore(currentScore);
        highScoreRef.current = currentScore;
        localStorage.setItem('skyward_high_score', currentScore.toString());
        
        // Save to Firebase if logged in
        if (userRef.current) {
          saveHighScore(userRef.current, currentScore).catch(e => console.error("Score save error:", e));
        }
      }

      // Sync currency to Firebase
      if (userRef.current) {
        const currentCoins = parseInt(localStorage.getItem('skyward_coins') || '0', 10);
        const currentGems = parseInt(localStorage.getItem('skyward_gems') || '0', 10);
        syncCoinsAndGemsToFirebase(currentCoins, currentGems);
      }
    }

    const saveHighScore = async (u: FirebaseUser, s: number) => {
      try {
        // Update user profile
        await setDoc(doc(db, 'users', u.uid), {
          highScore: s
        }, { merge: true });

        // Update leaderboard
        await setDoc(doc(db, 'leaderboard', u.uid), {
          uid: u.uid,
          displayName: (u.displayName || 'Anonymous').substring(0, 49),
          score: s,
          timestamp: serverTimestamp()
        }, { merge: true });
      } catch (error) {
        // If rejected by anti-cheat rules, we just log it
        console.warn("Score submission rejected by security rules (Anti-cheat).");
        handleFirestoreError(error, OperationType.WRITE, 'leaderboard');
      }
    };

    function draw(ctx: CanvasRenderingContext2D) {
      // RESET TRANSFORM AND CLEAR (Safety measure against scaling/smearing)
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      
      // Background based on level and score
      const bgGradient = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
      const currentLevel = levelRef.current;
      
      // Dynamic color shifting based on score within the level
      const scoreProgress = (scoreRef.current % 1000) / 1000; 
      
      if (currentLevel === 1) {
        bgGradient.addColorStop(0, '#4facfe');
        // Shift bottom color slightly based on score
        bgGradient.addColorStop(1, `rgba(0, ${242 - scoreProgress * 50}, 254, 1)`);
      } else if (currentLevel === 2) {
        bgGradient.addColorStop(0, '#fa709a');
        bgGradient.addColorStop(1, `rgba(254, ${225 - scoreProgress * 50}, 64, 1)`);
      } else if (currentLevel === 3) {
        bgGradient.addColorStop(0, '#0B0B2A');
        bgGradient.addColorStop(1, `rgba(26, 26, ${75 + scoreProgress * 30}, 1)`);
      } else if (currentLevel === 4) {
        bgGradient.addColorStop(0, '#4A148C');
        bgGradient.addColorStop(1, `rgba(136, 14, ${79 + scoreProgress * 40}, 1)`);
      } else {
        bgGradient.addColorStop(0, '#000000');
        bgGradient.addColorStop(1, `rgba(15, 12, ${41 + scoreProgress * 20}, 1)`);
      }
      ctx.fillStyle = bgGradient;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      // Draw dynamic celestial body (Sun/Moon/Planet) that rises with score
      const celestialY = CANVAS_HEIGHT - (scoreProgress * CANVAS_HEIGHT * 1.5) + 100;
      if (currentLevel === 1) {
        // Sun
        ctx.fillStyle = 'rgba(255, 235, 59, 0.8)';
        ctx.beginPath();
        ctx.arc(CANVAS_WIDTH * 0.8, celestialY, 40, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 30;
        ctx.shadowColor = '#FFEB3B';
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (currentLevel === 3) {
        // Moon
        ctx.fillStyle = 'rgba(224, 224, 224, 0.9)';
        ctx.beginPath();
        ctx.arc(CANVAS_WIDTH * 0.2, celestialY, 35, 0, Math.PI * 2);
        ctx.fill();
        // Moon craters
        ctx.fillStyle = 'rgba(158, 158, 158, 0.4)';
        ctx.beginPath();
        ctx.arc(CANVAS_WIDTH * 0.2 - 10, celestialY - 10, 8, 0, Math.PI * 2);
        ctx.arc(CANVAS_WIDTH * 0.2 + 15, celestialY + 5, 12, 0, Math.PI * 2);
        ctx.arc(CANVAS_WIDTH * 0.2 - 5, celestialY + 15, 6, 0, Math.PI * 2);
        ctx.fill();
      } else if (currentLevel === 5) {
        // Distant Planet
        ctx.fillStyle = 'rgba(0, 188, 212, 0.6)';
        ctx.beginPath();
        ctx.arc(CANVAS_WIDTH * 0.7, celestialY, 60, 0, Math.PI * 2);
        ctx.fill();
        // Planet Rings
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.ellipse(CANVAS_WIDTH * 0.7, celestialY, 90, 20, Math.PI / 8, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw parallax elements (Clouds/Mountains)
      if (currentLevel <= 2) {
        // Draw distant mountains
        ctx.fillStyle = currentLevel === 1 ? 'rgba(255, 255, 255, 0.15)' : 'rgba(255, 150, 150, 0.1)';
        const mountainSpeed = 0.05 + (scoreProgress * 0.02); // Slightly faster as score increases
        for (let i = 0; i < 3; i++) {
          const sy = (cameraYRef.current * mountainSpeed + i * (CANVAS_HEIGHT / 3)) % CANVAS_HEIGHT;
          const actualSy = sy < 0 ? sy + CANVAS_HEIGHT : sy;
          
          ctx.beginPath();
          ctx.moveTo(0, actualSy + 100);
          ctx.lineTo(CANVAS_WIDTH / 2, actualSy - 50);
          ctx.lineTo(CANVAS_WIDTH, actualSy + 100);
          ctx.fill();
        }

        // Draw 3 layers of clouds for deep parallax
        for (let layer = 0; layer < 3; layer++) {
          ctx.fillStyle = currentLevel === 1 
            ? `rgba(255, 255, 255, ${0.3 + layer * 0.25})` 
            : `rgba(255, 200, 200, ${0.2 + layer * 0.2})`;
          
          const numClouds = layer === 0 ? 5 : layer === 1 ? 3 : 2;
          // Base speed increases slightly with score
          const baseSpeed = (layer === 0 ? 0.15 : layer === 1 ? 0.35 : 0.6) + (scoreProgress * 0.1);
          
          for(let i=0; i<numClouds; i++) {
            const speed = baseSpeed + (i * 0.02);
            const sy = (cameraYRef.current * speed + i * (CANVAS_HEIGHT / numClouds)) % CANVAS_HEIGHT;
            const actualSy = sy < 0 ? sy + CANVAS_HEIGHT : sy;
            // Horizontal movement also speeds up slightly with score
            const sx = (i * 150 + layer * 100 + performance.now() * (0.005 + scoreProgress * 0.002) * speed) % (CANVAS_WIDTH + 150) - 75;
            
            const scale = layer === 0 ? 0.5 : layer === 1 ? 0.8 : 1.2;
            
            ctx.beginPath();
            ctx.arc(sx, actualSy, (20 + i * 2) * scale, 0, Math.PI * 2);
            ctx.arc(sx + 25 * scale, actualSy - 10 * scale, (25 + i * 2) * scale, 0, Math.PI * 2);
            ctx.arc(sx + 50 * scale, actualSy, (20 + i * 2) * scale, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Draw Wind Effect Overlay (Level 3+)
      if (currentLevel >= 3) {
        const windForce = windForceRef.current;
        const absWind = Math.abs(windForce);
        if (absWind > 0.05) {
          ctx.save();
          const direction = Math.sign(windForce);
          ctx.strokeStyle = `rgba(255, 255, 255, ${absWind * 0.4})`;
          ctx.lineWidth = 1.2;
          const time = performance.now() * 0.0012; // Slower animation
          
          for (let i = 0; i < 18; i++) {
            const windY = (i * 42 + time * 8) % CANVAS_HEIGHT;
            const xOffset = (time * CANVAS_WIDTH * direction * 0.8 + i * 120) % (CANVAS_WIDTH + 200);
            const windX = (xOffset < 0 ? xOffset + CANVAS_WIDTH + 200 : xOffset) - 100;
            
            ctx.beginPath();
            ctx.setLineDash([20, 40]);
            ctx.moveTo(windX, windY);
            ctx.lineTo(windX + 60 * direction, windY);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      // Draw stars for night and space
      if (currentLevel >= 3) {
        // Draw deep space nebula effect for level 5
        if (currentLevel === 5) {
          const nebulaSpeed = 0.02 + (scoreProgress * 0.01);
          const sy = (cameraYRef.current * nebulaSpeed) % CANVAS_HEIGHT;
          const actualSy = sy < 0 ? sy + CANVAS_HEIGHT : sy;
          
          const gradient = ctx.createRadialGradient(
            CANVAS_WIDTH / 2, actualSy, 10,
            CANVAS_WIDTH / 2, actualSy, 200
          );
          gradient.addColorStop(0, 'rgba(156, 39, 176, 0.15)');
          gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = gradient;
          ctx.fillRect(0, actualSy - 200, CANVAS_WIDTH, 400);
          
          // Wrap around for nebula
          const actualSyWrap = (sy - CANVAS_HEIGHT) < 0 ? (sy - CANVAS_HEIGHT) + CANVAS_HEIGHT : (sy - CANVAS_HEIGHT);
          ctx.fillRect(0, actualSyWrap - 200, CANVAS_WIDTH, 400);
        }

        for (let layer = 0; layer < 3; layer++) {
          ctx.fillStyle = `rgba(255, 255, 255, ${0.3 + layer * 0.3})`;
          const numStars = layer === 0 ? 50 : layer === 1 ? 25 : 12;
          // Star speed increases with score
          const speed = (layer === 0 ? 0.05 : layer === 1 ? 0.2 : 0.45) * (currentLevel === 5 ? 1.5 : 1) + (scoreProgress * 0.1);
          
          for(let i=0; i<numStars; i++) {
            const sy = (cameraYRef.current * speed + i * (CANVAS_HEIGHT / numStars)) % CANVAS_HEIGHT;
            const actualSy = sy < 0 ? sy + CANVAS_HEIGHT : sy;
            const sx = (i * 73 + layer * 13) % CANVAS_WIDTH;
            
            const size = layer === 0 ? 1 : layer === 1 ? 2 : 3;
            
            // Twinkle effect speeds up with score
            const twinkle = Math.sin(performance.now() * (0.002 + scoreProgress * 0.002) + i) > 0.8 ? 0.5 : 1;
            ctx.globalAlpha = twinkle;
            
            ctx.fillRect(sx, actualSy, size, size);
            ctx.globalAlpha = 1;
          }
        }
        
        // Occasional shooting star in level 4 and 5
        if (currentLevel >= 4 && Math.sin(performance.now() * 0.001) > 0.95) {
          const sx = (performance.now() * 0.5) % (CANVAS_WIDTH * 2) - CANVAS_WIDTH;
          const sy = (performance.now() * 0.5) % CANVAS_HEIGHT;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - 30, sy - 30);
          ctx.stroke();
        }
      }

      ctx.save();
      
      if (screenShakeRef.current.timer > 0) {
        const dx = (Math.random() - 0.5) * screenShakeRef.current.intensity;
        const dy = (Math.random() - 0.5) * screenShakeRef.current.intensity;
        ctx.translate(dx, dy);
      }
      
      ctx.translate(0, -cameraYRef.current);

      // Draw Platforms
      platformsRef.current.forEach(p => {
        let drawX = p.x;
        let drawY = p.y;
        
        if (p.type === 'STATIC') {
          // Subtle swaying for static platforms + landing wobble
          drawY += Math.sin(performance.now() / 500 + p.id) * 2 + (p.wobble || 0);
        } else {
          drawY += (p.wobble || 0);
        }

        ctx.globalAlpha = p.opacity;
        if (p.type === 'STATIC') ctx.fillStyle = '#4CAF50';
        else if (p.type === 'MOVING') ctx.fillStyle = '#2196F3';
        else if (p.type === 'FRAGILE') ctx.fillStyle = '#795548';
        else if (p.type === 'FAKE') ctx.fillStyle = '#E0E0E0';
        else if (p.type === 'BOUNCY') ctx.fillStyle = '#CDDC39';
        else if (p.type === 'CRUMBLING') {
          if (p.hitsLeft === 3) ctx.fillStyle = '#9E9E9E';
          else if (p.hitsLeft === 2) ctx.fillStyle = '#757575';
          else ctx.fillStyle = '#424242';
        }
        
        // Platform body
        ctx.fillRect(drawX, drawY, p.width, p.height);
        // Platform top highlight
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(drawX, drawY, p.width, 4);

        // Draw cracks for crumbling platforms
        if (p.type === 'CRUMBLING' && p.hitsLeft !== undefined && p.hitsLeft < 3) {
          ctx.strokeStyle = '#212121';
          ctx.lineWidth = 2;
          ctx.beginPath();
          if (p.hitsLeft <= 2) {
            ctx.moveTo(drawX + 10, drawY);
            ctx.lineTo(drawX + 20, drawY + 8);
            ctx.lineTo(drawX + 15, drawY + p.height);
          }
          if (p.hitsLeft <= 1) {
            ctx.moveTo(drawX + p.width - 10, drawY);
            ctx.lineTo(drawX + p.width - 20, drawY + 8);
            ctx.lineTo(drawX + p.width - 15, drawY + p.height);
          }
          ctx.stroke();
        }

        ctx.globalAlpha = 1;
      });

      // Draw PowerUps
      powerUpsRef.current.forEach(p => {
        let pColor = '#FFF';
        if (p.type === 'SPRING') pColor = '#FFEB3B';
        else if (p.type === 'JETPACK') pColor = '#FF5722';
        else if (p.type === 'SHIELD') pColor = '#00BCD4';
        else if (p.type === 'MAGNET') pColor = '#9C27B0';
        else if (p.type === 'COIN') pColor = '#FFD700';
        else if (p.type === 'GEM') pColor = '#E040FB';

        const scale = (p.scale || 1);
        const bobbing = Math.sin(performance.now() / 300 + p.id) * 3;
        
        ctx.save();
        ctx.translate(p.x + 10, p.y + 10 + bobbing);
        ctx.scale(scale, scale);
        ctx.translate(-(p.x + 10), -(p.y + 10));

        ctx.shadowBlur = 10 + Math.sin(performance.now() / 150) * 5;
        ctx.shadowColor = pColor;

        if (p.type === 'GEM') {
          // Draw Faceted Diamond
          ctx.fillStyle = pColor;
          ctx.beginPath();
          ctx.moveTo(p.x + 10, p.y);
          ctx.lineTo(p.x + 20, p.y + 10);
          ctx.lineTo(p.x + 10, p.y + 20);
          ctx.lineTo(p.x, p.y + 10);
          ctx.fill();
          
          // Facet lines
          ctx.strokeStyle = 'rgba(255,255,255,0.4)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.x + 10, p.y); ctx.lineTo(p.x + 10, p.y + 20);
          ctx.moveTo(p.x, p.y + 10); ctx.lineTo(p.x + 20, p.y + 10);
          ctx.stroke();

          // Top highlight
          ctx.fillStyle = '#F3E5F5';
          ctx.beginPath();
          ctx.moveTo(p.x + 10, p.y + 3);
          ctx.lineTo(p.x + 14, p.y + 10);
          ctx.lineTo(p.x + 10, p.y + 13);
          ctx.lineTo(p.x + 6, p.y + 10);
          ctx.fill();
        } else if (p.type === 'COIN') {
          // Shiny Coin
          ctx.beginPath();
          ctx.arc(p.x + 10, p.y + 10, 10, 0, Math.PI * 2);
          ctx.fillStyle = '#FFD700';
          ctx.fill();
          ctx.strokeStyle = '#B8860B';
          ctx.lineWidth = 2;
          ctx.stroke();
          
          // Inner detail
          ctx.font = 'bold 12px Arial';
          ctx.fillStyle = '#B8860B';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('$', p.x + 10, p.y + 10);
          
          // Shine
          ctx.fillStyle = 'rgba(255,255,255,0.6)';
          ctx.beginPath();
          ctx.ellipse(p.x + 7, p.y + 7, 3, 1.5, -Math.PI/4, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.type === 'SPRING') {
          // Coiled Spring
          ctx.strokeStyle = '#9E9E9E';
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x + 4, p.y + 18);
          ctx.lineTo(p.x + 16, p.y + 14);
          ctx.lineTo(p.x + 4, p.y + 10);
          ctx.lineTo(p.x + 16, p.y + 6);
          ctx.lineTo(p.x + 4, p.y + 2);
          ctx.stroke();
          // Top plate
          ctx.fillStyle = '#757575';
          ctx.fillRect(p.x + 2, p.y, 16, 4);
        } else if (p.type === 'MAGNET') {
          // U-Magnet
          ctx.lineWidth = 6;
          ctx.lineCap = 'butt';
          // Red side
          ctx.strokeStyle = '#F44336';
          ctx.beginPath();
          ctx.moveTo(p.x + 4, p.y + 5);
          ctx.lineTo(p.x + 4, p.y + 12);
          ctx.arc(p.x + 10, p.y + 12, 6, Math.PI, Math.PI * 0.5, true);
          ctx.stroke();
          // Blue side
          ctx.strokeStyle = '#2196F3';
          ctx.beginPath();
          ctx.moveTo(p.x + 16, p.y + 5);
          ctx.lineTo(p.x + 16, p.y + 12);
          ctx.arc(p.x + 10, p.y + 12, 6, 0, Math.PI * 0.5, false);
          ctx.stroke();
          // Tips
          ctx.fillStyle = '#E0E0E0';
          ctx.fillRect(p.x + 1, p.y + 2, 6, 3);
          ctx.fillRect(p.x + 13, p.y + 2, 6, 3);
        } else if (p.type === 'SHIELD') {
          // Shield Icon
          ctx.fillStyle = '#00BCD4';
          ctx.beginPath();
          ctx.moveTo(p.x + 10, p.y);
          ctx.lineTo(p.x + 18, p.y + 4);
          ctx.lineTo(p.x + 18, p.y + 12);
          ctx.quadraticCurveTo(p.x + 18, p.y + 20, p.x + 10, p.y + 22);
          ctx.quadraticCurveTo(p.x + 2, p.y + 20, p.x + 2, p.y + 12);
          ctx.lineTo(p.x + 2, p.y + 4);
          ctx.fill();
          // Border
          ctx.strokeStyle = '#00838F';
          ctx.lineWidth = 2;
          ctx.stroke();
          // Glow center
          ctx.fillStyle = '#B2EBF2';
          ctx.beginPath();
          ctx.arc(p.x + 10, p.y + 10, 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.type === 'JETPACK') {
          // Rocket Pack
          ctx.fillStyle = '#616161';
          // Two cylinders
          ctx.fillRect(p.x + 2, p.y + 4, 6, 14);
          ctx.fillRect(p.x + 12, p.y + 4, 6, 14);
          // Connector
          ctx.fillRect(p.x + 8, p.y + 8, 4, 6);
          // Rocket cones
          ctx.fillStyle = '#FF5722';
          ctx.beginPath();
          ctx.moveTo(p.x + 2, p.y + 4); ctx.lineTo(p.x + 5, p.y); ctx.lineTo(p.x + 8, p.y + 4); ctx.fill();
          ctx.beginPath();
          ctx.moveTo(p.x + 12, p.y + 4); ctx.lineTo(p.x + 15, p.y); ctx.lineTo(p.x + 18, p.y + 4); ctx.fill();
          // Little nozzle sparks
          ctx.fillStyle = '#FFC107';
          ctx.fillRect(p.x + 3, p.y + 18, 4, 2);
          ctx.fillRect(p.x + 13, p.y + 18, 4, 2);
        }

        ctx.shadowBlur = 0;
        ctx.restore();
      });

      // Draw Enemies
      enemiesRef.current.forEach(e => {
        ctx.fillStyle = '#F44336';
        ctx.fillRect(e.x, e.y, e.width, e.height);
        // Eyes
        ctx.fillStyle = '#FFF';
        ctx.fillRect(e.x + 5, e.y + 5, 5, 5);
        ctx.fillRect(e.x + 20, e.y + 5, 5, 5);
        // Pupils (looking at player if chasing)
        ctx.fillStyle = '#000';
        if (e.type === 'CHASING') {
          const lookX = playerRef.current.x > e.x ? 2 : 0;
          ctx.fillRect(e.x + 5 + lookX, e.y + 7, 3, 3);
          ctx.fillRect(e.x + 20 + lookX, e.y + 7, 3, 3);
        } else {
          ctx.fillRect(e.x + 6, e.y + 6, 3, 3);
          ctx.fillRect(e.x + 21, e.y + 6, 3, 3);
        }

        // Warning indicator if enemy is just above screen
        if (e.y < cameraYRef.current && e.y > cameraYRef.current - 400) {
          ctx.fillStyle = 'rgba(244, 67, 54, 0.8)';
          ctx.beginPath();
          ctx.moveTo(e.x + e.width / 2, cameraYRef.current + 10);
          ctx.lineTo(e.x + e.width / 2 - 10, cameraYRef.current + 25);
          ctx.lineTo(e.x + e.width / 2 + 10, cameraYRef.current + 25);
          ctx.fill();
          
          // Exclamation mark
          ctx.fillStyle = '#FFF';
          ctx.font = 'bold 12px Arial';
          ctx.textAlign = 'center';
          ctx.fillText('!', e.x + e.width / 2, cameraYRef.current + 22);
        }
      });

      // Draw Particles
      particlesRef.current.forEach(p => {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      });
      ctx.globalAlpha = 1;

      // Draw Player
      const player = playerRef.current;
      const drawWidth = player.width * player.squash;
      const drawHeight = player.height * player.stretch;
      const drawX = player.x + (player.width - drawWidth) / 2;
      const drawY = player.y + (player.height - drawHeight) / 2;

      ctx.fillStyle = playerColor;
      ctx.fillRect(drawX, drawY, drawWidth, drawHeight);
      
      // Player details
      ctx.fillStyle = '#333';
      // Eyes
      const eyeOffsetX = (player.vx > 0 ? 5 : player.vx < 0 ? -5 : 0) * player.squash;
      const eyeY = drawY + 5 * player.stretch;
      const eyeSize = 5 * Math.min(player.squash, player.stretch);
      
      ctx.fillRect(drawX + 5 * player.squash + eyeOffsetX, eyeY, eyeSize, eyeSize);
      ctx.fillRect(drawX + 20 * player.squash + eyeOffsetX, eyeY, eyeSize, eyeSize);

      if (player.hasShield) {
        ctx.beginPath();
        ctx.arc(player.x + player.width/2, player.y + player.height/2, player.width, 0, Math.PI * 2);
        ctx.strokeStyle = '#00BCD4';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(0, 188, 212, 0.2)';
        ctx.fill();
        ctx.closePath();
      }

      if (player.jetpackTimer > 0) {
        // Jetpack backpacks (dark grey base)
        ctx.fillStyle = '#333';
        ctx.fillRect(player.x - 7, player.y + 10, 7, 20);
        ctx.fillRect(player.x + player.width, player.y + 10, 7, 20);
        
        // Jetpack color accent
        ctx.fillStyle = '#FF5722';
        ctx.fillRect(player.x - 6, player.y + 11, 5, 18);
        ctx.fillRect(player.x + player.width + 1, player.y + 11, 5, 18);

        // Dynamic Flames
        const drawFlame = (x: number, y: number) => {
          const flameHeight = 15 + Math.random() * 20;
          
          // Outer flame (Red/Orange)
          ctx.fillStyle = '#FF3D00';
          ctx.beginPath();
          ctx.moveTo(x - 4, y);
          ctx.lineTo(x + 4, y);
          ctx.lineTo(x, y + flameHeight);
          ctx.fill();
          
          // Inner flame (Yellow)
          ctx.fillStyle = '#FFEA00';
          ctx.beginPath();
          ctx.moveTo(x - 2, y);
          ctx.lineTo(x + 2, y);
          ctx.lineTo(x, y + flameHeight * 0.6);
          ctx.fill();
        };

        drawFlame(player.x - 3.5, player.y + 30);
        drawFlame(player.x + player.width + 3.5, player.y + 30);
        
        // Glow effect
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#FF5722';
        ctx.fillStyle = 'rgba(255, 87, 34, 0.3)';
        ctx.beginPath();
        ctx.arc(player.x - 3, player.y + 35, 15, 0, Math.PI * 2);
        ctx.arc(player.x + player.width + 3, player.y + 35, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      if (player.magnetTimer > 0) {
        ctx.strokeStyle = 'rgba(156, 39, 176, 0.5)';
        ctx.beginPath();
        ctx.arc(player.x + player.width/2, player.y + player.height/2, 50 + Math.sin(performance.now()/100)*10, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    draw(ctx);
    animationFrameId.current = requestAnimationFrame(update);

    return () => cancelAnimationFrame(animationFrameId.current);
  }, [gameState, playerColor, syncCoinsAndGemsToFirebase]);

  // --- Touch Controls ---
  const getTouchX = (e: React.TouchEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect) {
      const scaleX = CANVAS_WIDTH / rect.width;
      return (e.touches[0].clientX - rect.left) * scaleX;
    }
    return null;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (gameState !== 'PLAYING') return;
    const x = getTouchX(e);
    touchX.current = x;
    if (x !== null) {
      const deadzone = 20;
      const centerX = CANVAS_WIDTH / 2;
      if (x < centerX - deadzone) setTouchSide('left');
      else if (x > centerX + deadzone) setTouchSide('right');
      else setTouchSide(null);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (gameState !== 'PLAYING') return;
    const x = getTouchX(e);
    touchX.current = x;
    if (x !== null) {
      const deadzone = 20;
      const centerX = CANVAS_WIDTH / 2;
      if (x < centerX - deadzone) setTouchSide('left');
      else if (x > centerX + deadzone) setTouchSide('right');
      else setTouchSide(null);
    }
  };

  const handleTouchEnd = () => {
    touchX.current = null;
    setTouchSide(null);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (gameState !== 'PLAYING') return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect) {
      const scaleX = CANVAS_WIDTH / rect.width;
      const x = (e.clientX - rect.left) * scaleX;
      touchX.current = x;
      const deadzone = 20;
      const centerX = CANVAS_WIDTH / 2;
      if (x < centerX - deadzone) setTouchSide('left');
      else if (x > centerX + deadzone) setTouchSide('right');
      else setTouchSide(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (gameState !== 'PLAYING' || touchX.current === null) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect) {
      const scaleX = CANVAS_WIDTH / rect.width;
      const x = (e.clientX - rect.left) * scaleX;
      touchX.current = x;
      const deadzone = 20;
      const centerX = CANVAS_WIDTH / 2;
      if (x < centerX - deadzone) setTouchSide('left');
      else if (x > centerX + deadzone) setTouchSide('right');
      else setTouchSide(null);
    }
  };

  const handleMouseUp = () => {
    touchX.current = null;
    setTouchSide(null);
  };

  const shareScore = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background
    ctx.fillStyle = '#0B0B2A';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Stars
    ctx.fillStyle = '#FFF';
    for (let i = 0; i < 50; i++) {
      ctx.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 2, 2);
    }

    // Title
    ctx.font = 'bold 48px Arial';
    ctx.textAlign = 'center';
    
    // Gradient text
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);
    gradient.addColorStop(0, '#f97316');
    gradient.addColorStop(1, '#dc2626');
    ctx.fillStyle = gradient;
    ctx.fillText('SKYWARD BOUNCER', canvas.width / 2, 80);

    // Score
    ctx.fillStyle = '#FFF';
    ctx.font = 'bold 64px Arial';
    ctx.fillText(`${scoreRef.current}m`, canvas.width / 2, 200);

    // High Score
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 32px Arial';
    ctx.fillText(`High Score: ${highScore}m`, canvas.width / 2, 260);

    // Footer
    ctx.fillStyle = '#94a3b8';
    ctx.font = '24px Arial';
    ctx.fillText('Can you beat my score?', canvas.width / 2, 340);

    try {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (blob && navigator.share) {
        const file = new File([blob], 'skyward-score.png', { type: 'image/png' });
        await navigator.share({
          title: 'Skyward Bouncer Score',
          text: `I scored ${scoreRef.current}m in Skyward Bouncer! Can you beat it?`,
          files: [file]
        });
      } else {
        // Fallback download
        const dataUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = 'skyward-score.png';
        a.click();
      }
    } catch (error) {
      console.error('Error sharing:', error);
      // Fallback download on error
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = 'skyward-score.png';
      a.click();
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-900 text-slate-100 font-sans select-none p-4">
      <div className="relative w-[500px] h-[750px] bg-sky-400 rounded-xl overflow-hidden shadow-2xl shadow-indigo-500/20 ring-1 ring-white/10">
        
        {/* Game Canvas */}
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="block w-full h-full cursor-crosshair"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        />

        {/* Touch Control Indicators */}
        {gameState === 'PLAYING' && touchSide !== null && (
          <div className="absolute inset-0 pointer-events-none">
            <div className={`absolute inset-y-0 left-0 w-1/2 bg-white/5 transition-opacity duration-200 ${touchSide === 'left' ? 'opacity-100' : 'opacity-0'}`} />
            <div className={`absolute inset-y-0 right-0 w-1/2 bg-white/5 transition-opacity duration-200 ${touchSide === 'right' ? 'opacity-100' : 'opacity-0'}`} />
          </div>
        )}

        {/* HUD */}
        {gameState === 'PLAYING' && (
          <div className="absolute top-0 left-0 w-full p-4 flex justify-between items-start pointer-events-none">
            <div className="flex flex-col">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-white drop-shadow-md">{score}m</span>
                {jumpCombo > 0 && (
                  <span className="text-xl font-black italic text-yellow-400 animate-bounce drop-shadow-[0_0_8px_rgba(250,204,21,0.6)]">
                    {jumpCombo}x!
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs font-bold uppercase tracking-wider text-white/80 drop-shadow">Lvl {level}</span>
                <div className="w-20 h-2 bg-black/30 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-white transition-all duration-300" 
                    style={{ width: `${Math.min(100, ((score % 1000) / 1000) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1 text-fuchsia-400 font-bold drop-shadow">
                <Gem size={16} className="text-fuchsia-400 fill-fuchsia-400/50" />
                {gems}
              </div>
              <div className="flex items-center gap-1 text-yellow-400 font-bold drop-shadow">
                <div className="w-4 h-4 rounded-full bg-yellow-400 border border-yellow-600" />
                {coins}
              </div>
              <button 
                onClick={() => setGameState('PAUSED')}
                className="pointer-events-auto p-2 bg-black/40 hover:bg-black/60 rounded-full transition-colors"
              >
                <Pause size={20} className="text-white" />
              </button>
            </div>
          </div>
        )}

        {/* In-Game Action Bar - Solid background for stability */}
        {gameState === 'PLAYING' && (
          <div className="absolute right-4 bottom-6 flex flex-col gap-2 pointer-events-auto bg-slate-900/80 p-2 rounded-2xl border border-white/10 shadow-2xl z-20">
            {SHOP_POWERUPS.map((item) => {
              const count = inventory[item.type];
              const isActive = (item.type === 'SHIELD' && playerRef.current.hasShield) || 
                                (item.type === 'JETPACK' && playerRef.current.jetpackTimer > 0) ||
                                (item.type === 'MAGNET' && playerRef.current.magnetTimer > 0);

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (count > 0 && !isActive) {
                      const newInventory = { ...inventory, [item.type]: count - 1 };
                      setInventory(newInventory);
                      localStorage.setItem('skyward_inventory', JSON.stringify(newInventory));
                      if (user) syncPurchaseToFirebase(gems, playerColor, unlockedColors, newInventory);
                      
                      // Apply Effect
                      const player = playerRef.current;
                      if (item.type === 'JETPACK') player.jetpackTimer = 3;
                      else if (item.type === 'SHIELD') player.hasShield = true;
                      else if (item.type === 'MAGNET') player.magnetTimer = 5;
                      else if (item.type === 'SPRING') player.vy = SPRING_FORCE;

                      playSound('powerup', soundEnabledRef.current);
                      
                      // Activation Particles
                      for (let i = 0; i < 20; i++) {
                        particlesRef.current.push({
                          x: player.x + player.width/2,
                          y: player.y + player.height/2,
                          vx: (Math.random() - 0.5) * 10,
                          vy: (Math.random() - 0.5) * 10,
                          life: 0.5 + Math.random() * 0.5,
                          maxLife: 1,
                          color: item.type === 'JETPACK' ? '#FF5722' : item.type === 'SHIELD' ? '#00BCD4' : item.type === 'MAGNET' ? '#9C27B0' : '#FFEB3B',
                          size: Math.random() * 5 + 2,
                        });
                      }
                    }
                  }}
                  className={`relative w-9 h-9 rounded-xl flex items-center justify-center text-lg transition-all ${
                    count > 0 
                      ? isActive 
                        ? 'bg-white text-black scale-90 ring-2 ring-white/50' 
                        : 'bg-white/10 hover:bg-white/20 active:scale-90 border border-white/20'
                      : 'bg-black/40 opacity-30 cursor-not-allowed grayscale'
                  }`}
                >
                  {item.icon}
                  {count > 0 && (
                    <span className="absolute -top-1 -left-1 bg-yellow-400 text-black text-[8px] font-black min-w-[16px] h-[16px] rounded-full flex items-center justify-center border-2 border-slate-900 shadow-lg px-0.5">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Main Menu */}
        {gameState === 'MENU' && (
          <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center p-6">
            <div className="mb-12 text-center transform -skew-x-6">
              <h1 className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-br from-orange-400 to-red-600 uppercase tracking-tighter">
                Skyward
              </h1>
              <h1 className="text-5xl font-black text-white uppercase tracking-tighter -mt-2">
                Bouncer
              </h1>
            </div>

            <button 
              onClick={initGame}
              className="group relative flex items-center justify-center gap-2 w-64 py-4 bg-white text-black font-bold text-xl rounded-full hover:scale-105 active:scale-95 transition-all mb-4"
            >
              <Play className="fill-black" />
              PLAY NOW
            </button>

            <div className="flex gap-4">
              <div className="flex flex-col items-center justify-center w-20 h-20 bg-white/5 rounded-2xl border border-white/10">
                <Trophy size={20} className="text-yellow-400 mb-1" />
                <span className="text-[10px] text-white/50 uppercase font-bold">Best</span>
                <span className="text-base font-bold">{highScore}m</span>
              </div>
              <div className="flex flex-col items-center justify-center w-20 h-20 bg-white/5 rounded-2xl border border-white/10">
                <div className="w-5 h-5 rounded-full bg-yellow-400 border-2 border-yellow-600 mb-1" />
                <span className="text-[10px] text-white/50 uppercase font-bold">Coins</span>
                <span className="text-base font-bold">{coins}</span>
              </div>
              <div className="flex flex-col items-center justify-center w-20 h-20 bg-white/5 rounded-2xl border border-white/10">
                <Gem size={20} className="text-fuchsia-400 fill-fuchsia-400/50 mb-1" />
                <span className="text-[10px] text-white/50 uppercase font-bold">Gems</span>
                <span className="text-base font-bold">{gems}</span>
              </div>
            </div>

            <div className="flex gap-4 mt-6">
              <button
                onClick={() => setGameState('SHOP')}
                className="flex items-center justify-center gap-2 px-6 py-3 bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold rounded-full transition-colors"
              >
                <ShoppingCart size={20} />
                SHOP
              </button>
              <button
                onClick={() => setShowLeaderboard(true)}
                className="flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-full transition-colors"
              >
                <Trophy size={20} />
                RANK
              </button>
            </div>

            {/* Auth Section */}
            <div className="mt-8 flex flex-col items-center">
              {isAuthLoading ? (
                <Loader2 className="animate-spin text-white/20" />
              ) : user ? (
                <div className="flex items-center gap-3 bg-white/5 px-4 py-2 rounded-full border border-white/10">
                  {user.photoURL ? (
                    <div className="relative w-6 h-6 rounded-full overflow-hidden">
                      <Image 
                        src={user.photoURL} 
                        alt={user.displayName || ''} 
                        fill
                        className="object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  ) : (
                    <UserIcon size={16} className="text-white/50" />
                  )}
                  <span className="text-xs font-bold text-white/80">{user.displayName}</span>
                  <button onClick={handleLogout} className="text-white/30 hover:text-red-400 transition-colors">
                    <LogOut size={14} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleLogin}
                  className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white/70 text-xs font-bold rounded-full border border-white/10 transition-all"
                >
                  <LogIn size={14} />
                  SIGN IN TO SAVE SCORE
                </button>
              )}
            </div>

            <div className="absolute bottom-6 text-xs text-white/40 uppercase tracking-widest font-bold">
              Tap sides to move
            </div>
            
            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="absolute top-6 right-6 p-3 bg-white/10 hover:bg-white/20 rounded-full transition-colors"
            >
              {soundEnabled ? <Volume2 size={24} className="text-white" /> : <VolumeX size={24} className="text-white/50" />}
            </button>
          </div>
        )}

        {gameState === 'SHOP' && (
          <div className="absolute inset-0 bg-slate-900 flex flex-col items-center p-6 overflow-hidden">
            <div className="w-full flex justify-between items-center mb-6 mt-4">
              <button 
                onClick={() => setGameState('MENU')}
                className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors"
              >
                <Home size={24} className="text-white" />
              </button>
              <div className="flex gap-2">
                <div className="flex items-center gap-2 text-yellow-400 font-bold bg-yellow-900/30 px-3 py-1.5 rounded-full border border-yellow-500/30">
                  <div className="w-4 h-4 rounded-full bg-yellow-400 border border-yellow-600" />
                  {coins}
                </div>
                <div className="flex items-center gap-2 text-fuchsia-400 font-bold bg-fuchsia-900/30 px-3 py-1.5 rounded-full border border-fuchsia-500/30">
                  <Gem size={18} className="fill-fuchsia-400/50" />
                  {gems}
                </div>
              </div>
            </div>

            {/* Shop Tabs */}
            <div className="flex w-full mb-6 bg-white/5 p-1 rounded-xl border border-white/10">
              <button 
                onClick={() => setShopTab('POWERUPS')}
                className={`flex-1 py-3 font-bold rounded-lg transition-all ${shopTab === 'POWERUPS' ? 'bg-white text-black' : 'text-white/50 hover:text-white'}`}
              >
                POWER-UPS
              </button>
              <button 
                onClick={() => setShopTab('SKINS')}
                className={`flex-1 py-3 font-bold rounded-lg transition-all ${shopTab === 'SKINS' ? 'bg-white text-black' : 'text-white/50 hover:text-white'}`}
              >
                SKINS
              </button>
            </div>

            <div className="w-full flex-1 overflow-y-auto pr-2 custom-scrollbar pb-8">
              {shopTab === 'SKINS' ? (
                <div className="grid grid-cols-2 gap-4 w-full">
                  {SHOP_COLORS.map((item) => {
                    const isUnlocked = unlockedColors.includes(item.id);
                    const isEquipped = playerColor === item.color;

                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          if (isUnlocked) {
                            setPlayerColor(item.color);
                            localStorage.setItem('skyward_color', item.color);
                            if (user) syncPurchaseToFirebase(gems, item.color, unlockedColors);
                          } else if (gems >= item.price) {
                            const newGems = gems - item.price;
                            const newUnlocked = [...unlockedColors, item.id];
                            setGems(newGems);
                            setUnlockedColors(newUnlocked);
                            setPlayerColor(item.color);
                            localStorage.setItem('skyward_gems', newGems.toString());
                            localStorage.setItem('skyward_unlocked_colors', JSON.stringify(newUnlocked));
                            localStorage.setItem('skyward_color', item.color);
                            if (user) syncPurchaseToFirebase(newGems, item.color, newUnlocked);
                          }
                        }}
                        disabled={!isUnlocked && gems < item.price}
                        className={`relative flex flex-col items-center p-4 rounded-2xl border-2 transition-all ${
                          isEquipped 
                            ? 'border-white bg-white/10' 
                            : isUnlocked 
                              ? 'border-white/20 bg-white/5 hover:border-white/50' 
                              : gems >= item.price
                                ? 'border-fuchsia-500/50 bg-fuchsia-900/20 hover:border-fuchsia-400'
                                : 'border-white/5 bg-black/50 opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <div 
                          className="w-12 h-12 rounded-lg mb-3 shadow-inner"
                          style={{ backgroundColor: item.color }}
                        >
                          <div className="flex gap-2 justify-center mt-2">
                            <div className="w-2 h-2 bg-slate-800" />
                            <div className="w-2 h-2 bg-slate-800" />
                          </div>
                        </div>
                        
                        <span className="font-bold text-sm mb-1">{item.name}</span>
                        
                        {isEquipped ? (
                          <span className="text-xs font-bold text-green-400 flex items-center gap-1">
                            <Check size={12} /> EQUIPPED
                          </span>
                        ) : isUnlocked ? (
                          <span className="text-xs font-bold text-white/70">EQUIP</span>
                        ) : (
                          <span className={`text-xs font-bold flex items-center gap-1 ${gems >= item.price ? 'text-fuchsia-400' : 'text-red-400'}`}>
                            {gems < item.price && <Lock size={10} />}
                            <Gem size={10} className="fill-current" /> {item.price}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col gap-4 w-full">
                  {SHOP_POWERUPS.map((item) => {
                    const count = inventory[item.type];
                    const canAfford = coins >= item.price;

                    return (
                      <div 
                        key={item.id}
                        className="flex items-center gap-4 bg-white/5 p-4 rounded-2xl border border-white/10"
                      >
                        <div className="w-16 h-16 bg-white/10 rounded-xl flex items-center justify-center text-3xl shadow-lg border border-white/5">
                          {item.icon}
                        </div>
                        <div className="flex-1">
                          <div className="flex justify-between items-start">
                            <h3 className="font-bold text-lg text-white">{item.name}</h3>
                            <span className="bg-yellow-400/10 text-yellow-400 text-[10px] font-black px-2 py-0.5 rounded border border-yellow-400/20 uppercase">
                              In Stock: {count}
                            </span>
                          </div>
                          <p className="text-xs text-white/50 mb-3">{item.description}</p>
                          <button
                            onClick={() => {
                              if (coins >= item.price) {
                                const newCoins = coins - item.price;
                                const newInventory = { ...inventory, [item.type]: count + 1 };
                                setCoins(newCoins);
                                setInventory(newInventory);
                                localStorage.setItem('skyward_coins', newCoins.toString());
                                localStorage.setItem('skyward_inventory', JSON.stringify(newInventory));
                                if (user) syncPurchaseToFirebase(gems, playerColor, unlockedColors, newInventory);
                                playSound('coin', soundEnabledRef.current);
                              }
                            }}
                            disabled={!canAfford}
                            className={`flex items-center justify-center gap-2 w-full py-2.5 rounded-xl font-bold transition-all ${
                              canAfford 
                                ? 'bg-yellow-400 text-black hover:scale-[1.02] active:scale-[0.98]' 
                                : 'bg-white/5 text-white/20 cursor-not-allowed'
                            }`}
                          >
                            BUY FOR {item.price} COINS
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Leaderboard Overlay */}
        {showLeaderboard && (
          <div className="absolute inset-0 bg-slate-900 flex flex-col p-6 z-50">
            <div className="flex justify-between items-center mb-8">
              <h2 className="text-2xl font-black text-white uppercase tracking-widest flex items-center gap-2">
                <Trophy className="text-yellow-400" />
                Top Bouncers
              </h2>
              <button 
                onClick={() => setShowLeaderboard(false)}
                className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors"
              >
                <Home size={20} className="text-white" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
              {leaderboard.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-white/20">
                  <Trophy size={48} className="mb-4 opacity-10" />
                  <p className="font-bold uppercase tracking-widest text-sm">No scores yet</p>
                </div>
              ) : (
                leaderboard.map((entry, index) => (
                  <div 
                    key={entry.id} 
                    className={`flex items-center justify-between p-3 rounded-xl border ${
                      user?.uid === entry.uid 
                        ? 'bg-indigo-500/20 border-indigo-500/50' 
                        : 'bg-white/5 border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className={`w-6 text-center font-black ${
                        index === 0 ? 'text-yellow-400' : 
                        index === 1 ? 'text-slate-300' : 
                        index === 2 ? 'text-amber-600' : 'text-white/30'
                      }`}>
                        {index + 1}
                      </span>
                      <span className="font-bold text-white truncate max-w-[150px]">
                        {entry.displayName}
                        {user?.uid === entry.uid && <span className="ml-2 text-[10px] bg-indigo-500 px-1 rounded uppercase">You</span>}
                      </span>
                    </div>
                    <span className="font-black text-white">{entry.score}m</span>
                  </div>
                ))
              )}
            </div>

            {!user && (
              <div className="mt-6 p-4 bg-yellow-400/10 border border-yellow-400/20 rounded-2xl text-center">
                <p className="text-xs font-bold text-yellow-400 uppercase tracking-wider mb-2">Sign in to compete!</p>
                <button
                  onClick={handleLogin}
                  className="w-full py-2 bg-yellow-400 text-black font-bold text-xs rounded-full hover:bg-yellow-300 transition-colors"
                >
                  SIGN IN WITH GOOGLE
                </button>
              </div>
            )}
          </div>
        )}

        {/* Paused */}
        {gameState === 'PAUSED' && (
          <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center p-6">
            <h2 className="text-4xl font-black text-white uppercase tracking-widest mb-8">Paused</h2>
            <button 
              onClick={() => setGameState('PLAYING')}
              className="flex items-center justify-center gap-2 w-64 py-4 bg-white text-black font-bold text-xl rounded-full hover:scale-105 active:scale-95 transition-all mb-4"
            >
              <Play className="fill-black" />
              RESUME
            </button>
            <button 
              onClick={() => setGameState('MENU')}
              className="flex items-center justify-center gap-2 w-64 py-4 bg-white/10 text-white font-bold text-xl rounded-full hover:bg-white/20 active:scale-95 transition-all"
            >
              <Home />
              QUIT
            </button>
          </div>
        )}

        {/* Game Over */}
        {gameState === 'GAME_OVER' && (
          <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center p-6">
            <h2 className="text-5xl font-black text-red-500 uppercase tracking-tighter mb-2">Game Over</h2>
            
            <div className="flex flex-col items-center mb-8">
              <span className="text-white/50 uppercase font-bold text-sm tracking-widest mb-1">Score</span>
              <span className="text-6xl font-black text-white">{score}m</span>
            </div>

            {score >= highScore && score > 0 && (
              <div className="px-4 py-1 bg-yellow-400/20 text-yellow-400 border border-yellow-400/50 rounded-full text-sm font-bold uppercase tracking-wider mb-8 animate-pulse">
                New High Score!
              </div>
            )}

            <div className="flex gap-4 mb-4">
              <button 
                onClick={initGame}
                className="flex items-center justify-center gap-2 w-48 py-4 bg-white text-black font-bold text-xl rounded-full hover:scale-105 active:scale-95 transition-all"
              >
                <RotateCcw />
                PLAY
              </button>
              <button 
                onClick={shareScore}
                className="flex items-center justify-center w-16 py-4 bg-blue-500 text-white font-bold text-xl rounded-full hover:bg-blue-400 active:scale-95 transition-all"
                title="Share Score"
              >
                <Share2 />
              </button>
            </div>
            
            <button 
              onClick={() => setGameState('MENU')}
              className="flex items-center justify-center gap-2 w-64 py-4 bg-white/10 text-white font-bold text-xl rounded-full hover:bg-white/20 active:scale-95 transition-all"
            >
              <Home />
              MAIN MENU
            </button>
          </div>
        )}

      </div>
      <p className="mt-6 text-slate-500 text-sm max-w-[400px] text-center">
        Use <kbd className="px-2 py-1 bg-slate-800 rounded text-slate-300">Left</kbd> and <kbd className="px-2 py-1 bg-slate-800 rounded text-slate-300">Right</kbd> arrows or tap the sides of the screen to move.
      </p>
    </div>
  );
}
