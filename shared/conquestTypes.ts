export type ConquestLobbyId = 'front-practice' | 'front-micro' | 'front-standard';

export interface ConquestLobbyConfig {
  id: ConquestLobbyId;
  name: string;
  buyInSol: number;
  buyInLamports: number;
  mapWidth: number;
  mapHeight: number;
  maxBots: number;
  accentColor: string;
  isPractice?: boolean;
}

export const CONQUEST_LOBBIES: Record<ConquestLobbyId, ConquestLobbyConfig> = {
  'front-practice': {
    id: 'front-practice',
    name: 'Practice Conquest',
    buyInSol: 0,
    buyInLamports: 0,
    mapWidth: 240,
    mapHeight: 120,
    maxBots: 18,
    accentColor: '#38bdf8',
    isPractice: true,
  },
  'front-micro': {
    id: 'front-micro',
    name: 'Micro Conquest',
    buyInSol: 0.05,
    buyInLamports: 50_000_000,
    mapWidth: 240,
    mapHeight: 120,
    maxBots: 14,
    accentColor: '#10b981',
  },
  'front-standard': {
    id: 'front-standard',
    name: 'Standard Conquest',
    buyInSol: 0.25,
    buyInLamports: 250_000_000,
    mapWidth: 240,
    mapHeight: 120,
    maxBots: 12,
    accentColor: '#a855f7',
  },
};

// Terrain codes
export const TERRAIN_WATER = 0;
export const TERRAIN_PLAINS = 1;
export const TERRAIN_HIGHLANDS = 2;
export const TERRAIN_MOUNTAINS = 3;

export type BuildingType = 'city' | 'port' | 'factory' | 'defense' | 'silo' | 'sam';

export interface BuildingCostConfig {
  type: BuildingType;
  label: string;
  baseCost: number;
  description: string;
  requiresCoast?: boolean;
}

export const BUILDING_CONFIGS: Record<BuildingType, BuildingCostConfig> = {
  city: {
    type: 'city',
    label: 'City',
    baseCost: 150,
    description: '+25k max pop & train hub',
  },
  port: {
    type: 'port',
    label: 'Port',
    baseCost: 200,
    description: 'Trade ships & naval invasions',
    requiresCoast: true,
  },
  factory: {
    type: 'factory',
    label: 'Factory',
    baseCost: 220,
    description: 'Automated gold trains to Cities',
  },
  defense: {
    type: 'defense',
    label: 'Defense Post',
    baseCost: 180,
    description: '+65% defense in radius 9',
  },
  silo: {
    type: 'silo',
    label: 'Missile Silo',
    baseCost: 450,
    description: 'Launch Atom & H-Bombs',
  },
  sam: {
    type: 'sam',
    label: 'SAM Launcher',
    baseCost: 300,
    description: 'Intercepts nukes in radius 16',
  },
};

export function getEscalatedBuildingCost(type: BuildingType, ownedCount: number): number {
  const base = BUILDING_CONFIGS[type].baseCost;
  return Math.round(base * Math.pow(1.22, Math.min(ownedCount, 10)));
}

export type NukeType = 'atom' | 'hydrogen';

export const NUKE_CONFIGS: Record<
  NukeType,
  { type: NukeType; label: string; cost: number; radius: number; speedTilesPerSec: number }
> = {
  atom: {
    type: 'atom',
    label: 'Atom Bomb',
    cost: 350,
    radius: 7,
    speedTilesPerSec: 28,
  },
  hydrogen: {
    type: 'hydrogen',
    label: 'Hydrogen Bomb',
    cost: 900,
    radius: 15,
    speedTilesPerSec: 20,
  },
};

export interface NetStructure {
  id: string;
  ownerIndex: number;
  type: BuildingType;
  x: number;
  y: number;
}

export interface NetMovingUnit {
  id: string;
  kind: 'trade_ship' | 'train' | 'naval_invasion' | 'atom_bomb' | 'hydrogen_bomb';
  ownerIndex: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  color: string;
}

export interface NetExplosion {
  id: string;
  x: number;
  y: number;
  radius: number;
  kind: 'atom' | 'hydrogen' | 'intercept';
  createdAt: number;
}

export interface NetNation {
  index: number;
  id: string;
  name: string;
  color: string;
  isBot: boolean;
  isFreeTicket: boolean;
  troops: number;
  workers: number;
  maxPop: number;
  troopRatio: number; // 0.1 .. 0.95 (rest are workers generating gold)
  gold: number;
  lamports: number;
  tileCount: number;
  centroidX: number;
  centroidY: number;
  allies: number[];
  incomingAllianceRequests: number[];
  traitorUntil: number;
  underAttackUntil: number;
  alive: boolean;
}

export interface ConquestMapInit {
  lobbyId: ConquestLobbyId;
  width: number;
  height: number;
  totalLandTiles: number;
  terrain: number[]; // flat array length = width * height
  owners: number[]; // initial full ownership snapshot
  myNationIndex: number;
  isPractice: boolean;
}

export interface ConquestStateSnapshot {
  tick: number;
  lobbyId: ConquestLobbyId;
  width: number;
  height: number;
  isPractice: boolean;
  // Delta-compressed tile ownership changes: [tileIdx, newOwner, tileIdx, newOwner, ...]
  ownerDeltas: number[];
  nations: NetNation[];
  structures: NetStructure[];
  units: NetMovingUnit[];
  explosions: NetExplosion[];
  myNationIndex: number;
  serverTime: number;
}

export interface ConquestEventToast {
  id: string;
  message: string;
  tone: 'kill' | 'nuke' | 'diplomacy' | 'info';
  timestamp: number;
}

export interface ConquestLobbyStats {
  id: ConquestLobbyId;
  name: string;
  buyInSol: number;
  isPractice?: boolean;
  humanCount: number;
  nationCount: number;
  totalPotSol: number;
}

export interface JoinConquestPayload {
  lobbyId: ConquestLobbyId;
  nationName: string;
  walletAddress?: string;
  txSignature?: string;
  color?: string;
  isFreeEntry?: boolean;
  spawnX?: number;
  spawnY?: number;
}
