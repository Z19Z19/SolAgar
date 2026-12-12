import { Server } from 'socket.io';
import { CashOutResult } from '@shared/types';
import {
  BUILDING_CONFIGS,
  BuildingType,
  ConquestEventToast,
  ConquestLobbyConfig,
  ConquestMapInit,
  ConquestStateSnapshot,
  NetExplosion,
  NetMovingUnit,
  NetNation,
  NetStructure,
  NUKE_CONFIGS,
  NukeType,
  TERRAIN_HIGHLANDS,
  TERRAIN_MOUNTAINS,
  TERRAIN_WATER,
} from '@shared/conquestTypes';
import { prisma } from '../db/prisma';
import { escrowService } from '../solana/escrowService';
import { generateConquestMap, isCoastalTile } from './mapGenerator';

interface NationEntity {
  index: number; // 1..N (0 is unclaimed)
  id: string;
  socketId: string | null;
  walletAddress: string;
  name: string;
  color: string;
  isBot: boolean;
  isFreeTicket: boolean;
  troops: number;
  maxTroops: number;
  gold: number;
  lamports: number;
  tileCount: number;
  centroidX: number;
  centroidY: number;
  allies: Set<number>;
  incomingAllianceRequests: Set<number>;
  traitorUntil: number;
  underAttackUntil: number;
  alive: boolean;
  cashoutProcessing: boolean;
  botDecisionAt: number;
  botBuildAt: number;
}

interface StructureEntity extends NetStructure {
  lastSpawnAt: number;
}

interface AttackWave {
  id: string;
  attackerIndex: number;
  targetOwnerIndex: number; // 0 = unclaimed land, >0 = specific enemy nation
  troopsRemaining: number;
  focusX: number;
  focusY: number;
}

interface MovingUnitEntity extends NetMovingUnit {
  speed: number; // tiles per second
  troops?: number; // for naval_invasion
  targetOwnerIndex?: number; // for naval_invasion or trade_ship
  goldReward?: number; // for trade_ship or train
  nukeType?: NukeType;
}

const NATION_COLORS = [
  '#10b981',
  '#06b6d4',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#ef4444',
  '#3b82f6',
  '#84cc16',
  '#f97316',
  '#14b8a6',
  '#e879f9',
  '#eab308',
];

const BOT_NATION_NAMES = [
  'Solana Empire',
  'Nordic Union',
  'Aether Republic',
  'Iron Duchy',
  'Obsidian Pact',
  'Helios Dominion',
  'Crimson Reach',
  'Valhalla State',
  'Cyberia',
  'Vanguardia',
  'Nova Byzantium',
  'Atlas Federation',
];

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function randomId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

export class ConquestRoom {
  public readonly config: ConquestLobbyConfig;
  private io: Server;
  private width: number;
  private height: number;
  private terrain: number[];
  private owners: number[];
  private nations = new Map<number, NationEntity>(); // nationIndex -> NationEntity
  private socketToNation = new Map<string, number>(); // socketId -> nationIndex
  private structures = new Map<string, StructureEntity>();
  private attacks: AttackWave[] = [];
  private units: MovingUnitEntity[] = [];
  private explosions: NetExplosion[] = [];

  private nextNationIndex = 1;
  private tickCount = 0;
  private lastTickAt = Date.now();
  private intervalId: NodeJS.Timeout | null = null;

  constructor(lobbyConfig: ConquestLobbyConfig, io: Server) {
    this.config = lobbyConfig;
    this.io = io;
    this.width = lobbyConfig.mapWidth;
    this.height = lobbyConfig.mapHeight;

    const seed =
      lobbyConfig.id === 'front-practice'
        ? 1337
        : lobbyConfig.id === 'front-micro'
        ? 4242
        : 9001;
    this.terrain = generateConquestMap(this.width, this.height, seed);
    this.owners = new Array<number>(this.width * this.height).fill(0);

    this.ensureBotPopulation();
  }

  public start(): void {
    if (this.intervalId) return;
    this.lastTickAt = Date.now();
    // 12Hz authoritative simulation tick
    this.intervalId = setInterval(() => this.tick(), 83);
    console.log(
      `[Conquest:${this.config.id}] Started at 12Hz (${this.width}x${this.height} map)`
    );
  }

  public stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  public getHumanCount(): number {
    return this.socketToNation.size;
  }

  public getAliveNationCount(): number {
    let c = 0;
    for (const n of this.nations.values()) {
      if (n.alive) c++;
    }
    return c;
  }

  public getActiveFreePlayerCount(): number {
    let c = 0;
    for (const n of this.nations.values()) {
      if (n.alive && !n.isBot && n.isFreeTicket) c++;
    }
    return c;
  }

  public getTotalPotLamports(): number {
    let sum = 0;
    for (const n of this.nations.values()) {
      if (n.alive) sum += n.lamports;
    }
    return sum;
  }

  private emitToast(message: string, tone: ConquestEventToast['tone'] = 'info'): void {
    const toast: ConquestEventToast = {
      id: randomId('ct'),
      message,
      tone,
      timestamp: Date.now(),
    };
    this.io.to(`conquest:${this.config.id}`).emit('conquest:toast', toast);
  }

  private resetMapIfFull(): void {
    let unclaimedLand = 0;
    for (let i = 0; i < this.terrain.length; i++) {
      if (this.terrain[i] !== TERRAIN_WATER && this.owners[i] === 0) {
        unclaimedLand++;
      }
    }
    if (unclaimedLand < 40 && this.socketToNation.size === 0) {
      this.owners.fill(0);
      this.nations.clear();
      this.structures.clear();
      this.attacks = [];
      this.units = [];
      this.explosions = [];
      this.nextNationIndex = 1;
      this.ensureBotPopulation();
    }
  }

  private findBestSpawnTile(preferredX?: number, preferredY?: number): { x: number; y: number } {
    const isValid = (x: number, y: number) => {
      if (x < 3 || y < 3 || x >= this.width - 3 || y >= this.height - 3) return false;
      const idx = y * this.width + x;
      return this.terrain[idx] !== TERRAIN_WATER && this.owners[idx] === 0;
    };

    if (
      typeof preferredX === 'number' &&
      typeof preferredY === 'number' &&
      isValid(Math.floor(preferredX), Math.floor(preferredY))
    ) {
      return { x: Math.floor(preferredX), y: Math.floor(preferredY) };
    }

    // Score random unclaimed land tiles by distance from existing nations
    let best = { x: Math.floor(this.width / 2), y: Math.floor(this.height / 2), score: -1 };
    for (let attempt = 0; attempt < 180; attempt++) {
      const x = 3 + Math.floor(Math.random() * (this.width - 6));
      const y = 3 + Math.floor(Math.random() * (this.height - 6));
      if (!isValid(x, y)) continue;

      let minDist = 999;
      for (const n of this.nations.values()) {
        if (!n.alive) continue;
        const d = Math.hypot(x - n.centroidX, y - n.centroidY);
        if (d < minDist) minDist = d;
      }

      // Bonus for coastal plains so player can build a Port early
      const coastalBonus = isCoastalTile(this.terrain, this.width, this.height, x, y) ? 6 : 0;
      const score = minDist + coastalBonus;
      if (score > best.score) {
        best = { x, y, score };
      }
    }

    if (best.score >= 0) return { x: best.x, y: best.y };

    // Fallback: take any land tile if map is very crowded
    for (let y = 3; y < this.height - 3; y++) {
      for (let x = 3; x < this.width - 3; x++) {
        if (this.terrain[y * this.width + x] !== TERRAIN_WATER) {
          return { x, y };
        }
      }
    }
    return { x: 10, y: 10 };
  }

  private claimInitialCluster(nationIndex: number, cx: number, cy: number): void {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x <= 1 || y <= 1 || x >= this.width - 2 || y >= this.height - 2) continue;
        const idx = y * this.width + x;
        if (this.terrain[idx] !== TERRAIN_WATER && this.owners[idx] === 0) {
          this.owners[idx] = nationIndex;
        }
      }
    }
    // Guarantee at least center tile
    this.owners[cy * this.width + cx] = nationIndex;
  }

  private ensureBotPopulation(): void {
    let aliveBots = 0;
    for (const n of this.nations.values()) {
      if (n.alive && n.isBot) aliveBots++;
    }

    while (aliveBots < this.config.maxBots) {
      const spot = this.findBestSpawnTile();
      const idx = this.nextNationIndex++;
      const color = NATION_COLORS[(idx - 1) % NATION_COLORS.length];
      const name = BOT_NATION_NAMES[(idx - 1) % BOT_NATION_NAMES.length];

      const bot: NationEntity = {
        index: idx,
        id: randomId('bot_nat'),
        socketId: null,
        walletAddress: 'AI_BOT',
        name: `[AI] ${name}`,
        color,
        isBot: true,
        isFreeTicket: false,
        troops: 6000,
        maxTroops: 25000,
        gold: 180,
        lamports: this.config.isPractice ? 50_000_000 : 0, // Virtual 0.05 SOL in practice, 0 SOL in real lobbies
        tileCount: 0,
        centroidX: spot.x,
        centroidY: spot.y,
        allies: new Set(),
        incomingAllianceRequests: new Set(),
        traitorUntil: 0,
        underAttackUntil: 0,
        alive: true,
        cashoutProcessing: false,
        botDecisionAt: Date.now() + 800 + Math.random() * 1200,
        botBuildAt: Date.now() + 4000 + Math.random() * 4000,
      };

      this.nations.set(idx, bot);
      this.claimInitialCluster(idx, spot.x, spot.y);
      this.recomputeNationStats();
      aliveBots++;
    }
  }

  public spawnHuman(params: {
    socketId: string;
    walletAddress: string;
    nationName: string;
    color?: string;
    netLamports: number;
    isFreeTicket?: boolean;
    spawnX?: number;
    spawnY?: number;
  }): { nation: NationEntity; mapInit: ConquestMapInit } {
    this.resetMapIfFull();

    const spot = this.findBestSpawnTile(params.spawnX, params.spawnY);
    const idx = this.nextNationIndex++;
    const color =
      params.color && /^#[0-9a-fA-F]{6}$/.test(params.color)
        ? params.color
        : NATION_COLORS[(idx - 1) % NATION_COLORS.length];

    const nation: NationEntity = {
      index: idx,
      id: randomId('nat'),
      socketId: params.socketId,
      walletAddress: params.walletAddress,
      name: params.nationName,
      color,
      isBot: false,
      isFreeTicket: Boolean(params.isFreeTicket),
      troops: 8500,
      maxTroops: 28000,
      gold: 250,
      lamports: params.netLamports,
      tileCount: 0,
      centroidX: spot.x,
      centroidY: spot.y,
      allies: new Set(),
      incomingAllianceRequests: new Set(),
      traitorUntil: 0,
      underAttackUntil: 0,
      alive: true,
      cashoutProcessing: false,
      botDecisionAt: 0,
      botBuildAt: 0,
    };

    this.nations.set(idx, nation);
    this.socketToNation.set(params.socketId, idx);
    this.claimInitialCluster(idx, spot.x, spot.y);
    this.recomputeNationStats();

    this.emitToast(`${nation.name} entered the world map!`, 'info');

    const mapInit: ConquestMapInit = {
      lobbyId: this.config.id,
      width: this.width,
      height: this.height,
      terrain: this.terrain,
      myNationIndex: idx,
      isPractice: Boolean(this.config.isPractice),
    };

    return { nation, mapInit };
  }

  private getNationBySocket(socketId: string): NationEntity | null {
    const idx = this.socketToNation.get(socketId);
    if (!idx) return null;
    const n = this.nations.get(idx);
    if (!n || !n.alive) return null;
    return n;
  }

  public handleAttack(socketId: string, targetX: number, targetY: number, ratio: number): void {
    const attacker = this.getNationBySocket(socketId);
    if (!attacker) return;
    this.launchAttack(attacker, targetX, targetY, ratio);
  }

  private launchAttack(
    attacker: NationEntity,
    rawX: number,
    rawY: number,
    rawRatio: number
  ): void {
    const tx = Math.floor(rawX);
    const ty = Math.floor(rawY);
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return;

    const tileIdx = ty * this.width + tx;
    if (this.terrain[tileIdx] === TERRAIN_WATER) return;

    const targetOwner = this.owners[tileIdx];
    if (targetOwner === attacker.index) return;
    if (targetOwner > 0 && attacker.allies.has(targetOwner)) {
      if (attacker.socketId) {
        this.io.to(attacker.socketId).emit('conquest:error', {
          message: 'Cannot attack an Ally! Betray alliance first to attack.',
        });
      }
      return;
    }

    const ratio = Math.max(0.1, Math.min(0.95, Number.isFinite(rawRatio) ? rawRatio : 0.5));
    const sendTroops = Math.floor(attacker.troops * ratio);
    if (sendTroops < 150) return;

    // Check if attacker borders targetOwner directly on land
    const hasBorder = this.hasSharedBorder(attacker.index, targetOwner);
    if (hasBorder) {
      attacker.troops -= sendTroops;
      this.attacks.push({
        id: randomId('atk'),
        attackerIndex: attacker.index,
        targetOwnerIndex: targetOwner,
        troopsRemaining: sendTroops,
        focusX: tx,
        focusY: ty,
      });
      if (targetOwner > 0) {
        const defender = this.nations.get(targetOwner);
        if (defender) defender.underAttackUntil = Date.now() + 5000;
      }
      return;
    }

    // Otherwise check if attacker owns a Port to launch a Naval Transport Boat invasion!
    const myPorts = Array.from(this.structures.values()).filter(
      (s) => s.ownerIndex === attacker.index && s.type === 'port'
    );
    if (myPorts.length === 0) {
      if (attacker.socketId) {
        this.io.to(attacker.socketId).emit('conquest:error', {
          message: 'Not adjacent! Build a Port on a coast to launch Naval Invasions across water.',
        });
      }
      return;
    }

    // Pick closest Port to target
    let bestPort = myPorts[0];
    let bestDist = Infinity;
    for (const p of myPorts) {
      const d = Math.hypot(p.x - tx, p.y - ty);
      if (d < bestDist) {
        bestDist = d;
        bestPort = p;
      }
    }

    attacker.troops -= sendTroops;
    this.units.push({
      id: randomId('boat'),
      kind: 'naval_invasion',
      ownerIndex: attacker.index,
      x: bestPort.x,
      y: bestPort.y,
      targetX: tx,
      targetY: ty,
      color: attacker.color,
      speed: 9.5,
      troops: sendTroops,
      targetOwnerIndex: targetOwner,
    });
  }

  public handleBuild(socketId: string, type: BuildingType, rawX: number, rawY: number): void {
    const nation = this.getNationBySocket(socketId);
    if (!nation) return;
    this.buildStructure(nation, type, rawX, rawY);
  }

  private buildStructure(
    nation: NationEntity,
    type: BuildingType,
    rawX: number,
    rawY: number
  ): boolean {
    const cfg = BUILDING_CONFIGS[type];
    if (!cfg) return false;

    const x = Math.floor(rawX);
    const y = Math.floor(rawY);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;

    const tileIdx = y * this.width + x;
    if (this.owners[tileIdx] !== nation.index) {
      if (nation.socketId) {
        this.io.to(nation.socketId).emit('conquest:error', {
          message: 'You can only build structures inside your own territory.',
        });
      }
      return false;
    }

    if (cfg.requiresCoast && !isCoastalTile(this.terrain, this.width, this.height, x, y)) {
      if (nation.socketId) {
        this.io.to(nation.socketId).emit('conquest:error', {
          message: 'Ports must be built on a coastal land tile next to water.',
        });
      }
      return false;
    }

    if (nation.gold < cfg.cost) {
      if (nation.socketId) {
        this.io.to(nation.socketId).emit('conquest:error', {
          message: `Need ${cfg.cost} Gold to build ${cfg.label} (you have ${Math.floor(nation.gold)}).`,
        });
      }
      return false;
    }

    // Prevent exact same-tile duplicate building
    for (const s of this.structures.values()) {
      if (s.x === x && s.y === y) {
        if (nation.socketId) {
          this.io.to(nation.socketId).emit('conquest:error', {
            message: 'A structure already exists on this tile.',
          });
        }
        return false;
      }
    }

    nation.gold -= cfg.cost;
    const id = randomId('str');
    this.structures.set(id, {
      id,
      ownerIndex: nation.index,
      type,
      x,
      y,
      lastSpawnAt: Date.now(),
    });
    this.recomputeNationStats();
    return true;
  }

  public handleLaunchNuke(
    socketId: string,
    nukeType: NukeType,
    rawX: number,
    rawY: number
  ): void {
    const nation = this.getNationBySocket(socketId);
    if (!nation) return;

    const cfg = NUKE_CONFIGS[nukeType];
    if (!cfg) return;

    const tx = Math.floor(rawX);
    const ty = Math.floor(rawY);
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return;

    const mySilos = Array.from(this.structures.values()).filter(
      (s) => s.ownerIndex === nation.index && s.type === 'silo'
    );
    if (mySilos.length === 0) {
      this.io.to(socketId).emit('conquest:error', {
        message: 'Build a Missile Silo first to launch nuclear strikes!',
      });
      return;
    }

    if (nation.gold < cfg.cost) {
      this.io.to(socketId).emit('conquest:error', {
        message: `Need ${cfg.cost} Gold to launch ${cfg.label}.`,
      });
      return;
    }

    const silo = mySilos[0];
    nation.gold -= cfg.cost;

    // Mark target nation as under attack immediately (combat-log prevention)
    const targetOwner = this.owners[ty * this.width + tx];
    if (targetOwner > 0 && targetOwner !== nation.index) {
      const targetNation = this.nations.get(targetOwner);
      if (targetNation) targetNation.underAttackUntil = Date.now() + 8000;
    }

    this.units.push({
      id: randomId('nuke'),
      kind: nukeType === 'hydrogen' ? 'hydrogen_bomb' : 'atom_bomb',
      ownerIndex: nation.index,
      x: silo.x,
      y: silo.y,
      targetX: tx,
      targetY: ty,
      color: nukeType === 'hydrogen' ? '#f43f5e' : '#fbbf24',
      speed: cfg.speedTilesPerSec,
      nukeType,
    });

    this.emitToast(`☢️ ${nation.name} launched a ${cfg.label}!`, 'nuke');
  }

  public handleProposeAlliance(socketId: string, targetNationIndex: number): void {
    const me = this.getNationBySocket(socketId);
    const target = this.nations.get(targetNationIndex);
    if (!me || !target || !target.alive || me.index === target.index) return;
    if (me.allies.has(target.index)) return;

    // If target already proposed to me (or is a Bot that accepts), form alliance immediately
    if (me.incomingAllianceRequests.has(target.index) || target.isBot) {
      me.incomingAllianceRequests.delete(target.index);
      target.incomingAllianceRequests.delete(me.index);
      me.allies.add(target.index);
      target.allies.add(me.index);
      this.emitToast(`🤝 ${me.name} and ${target.name} formed an Alliance!`, 'diplomacy');
      return;
    }

    target.incomingAllianceRequests.add(me.index);
    if (target.socketId) {
      this.io.to(target.socketId).emit('conquest:toast', {
        id: randomId('ct'),
        message: `🤝 ${me.name} proposed an Alliance! Click their land to Accept.`,
        tone: 'diplomacy',
        timestamp: Date.now(),
      } satisfies ConquestEventToast);
    }
  }

  public handleBetrayAlliance(socketId: string, targetNationIndex: number): void {
    const me = this.getNationBySocket(socketId);
    const target = this.nations.get(targetNationIndex);
    if (!me || !target || !me.allies.has(target.index)) return;

    me.allies.delete(target.index);
    target.allies.delete(me.index);
    me.traitorUntil = Date.now() + 30_000; // 30-second traitor defense debuff
    this.emitToast(
      `🗡️ ${me.name} BETRAYED ${target.name}! (-40% defense debuff for 30s)`,
      'diplomacy'
    );
  }

  public handleDonate(
    socketId: string,
    targetNationIndex: number,
    kind: 'troops' | 'gold'
  ): void {
    const me = this.getNationBySocket(socketId);
    const target = this.nations.get(targetNationIndex);
    if (!me || !target || !target.alive || !me.allies.has(target.index)) return;

    if (kind === 'troops') {
      const amount = Math.floor(me.troops * 0.2);
      if (amount < 200) return;
      me.troops -= amount;
      target.troops = Math.min(target.maxTroops, target.troops + amount);
    } else {
      const amount = Math.min(100, Math.floor(me.gold * 0.25));
      if (amount < 20) return;
      me.gold -= amount;
      target.gold += amount;
    }
  }

  /**
   * Anytime Cash-Out with Seamless AI Bot Replacement:
   * - Blocked during 5s combat/nuke grace window to prevent combat-logging.
   * - Detaches human socket and hands exact territory, troops, gold, structures to AI Bot Controller.
   * - Settles player's live SOL bounty directly to their connected wallet via EscrowService.
   */
  public async handleCashOut(socketId: string): Promise<void> {
    const nation = this.getNationBySocket(socketId);
    if (!nation || nation.cashoutProcessing) return;

    const now = Date.now();
    if (!this.config.isPractice && now < nation.underAttackUntil) {
      const waitSec = ((nation.underAttackUntil - now) / 1000).toFixed(1);
      this.io.to(socketId).emit('conquest:error', {
        message: `Under attack! Wait ${waitSec}s before cashing out.`,
      });
      return;
    }

    if (!this.config.isPractice && nation.lamports <= 0) {
      this.io.to(socketId).emit('conquest:error', {
        message: 'Annex a paying nation to earn SOL before cashing out!',
      });
      return;
    }

    nation.cashoutProcessing = true;
    const payoutLamports = nation.lamports;
    const walletAddress = nation.walletAddress;

    // Seamless AI Bot Takeover: nation stays alive with exact territory, troops, gold & structures!
    this.socketToNation.delete(socketId);
    nation.socketId = null;
    nation.isBot = true;
    nation.isFreeTicket = false;
    nation.name = `[BOT] ${nation.name.replace(/^\[BOT\]\s*/, '')}`;
    nation.lamports = 0; // Human withdrew their SOL from vault; bot keeps territory/troops/gold
    nation.botDecisionAt = now + 500;
    nation.botBuildAt = now + 2000;
    nation.cashoutProcessing = false;

    this.emitToast(
      `💸 ${nation.name.replace('[BOT] ', '')} cashed out! AI Bot took over their empire.`,
      'info'
    );

    if (this.config.isPractice) {
      const vSol = payoutLamports / 1_000_000_000;
      const result: CashOutResult = {
        txSignature: 'PRACTICE_MODE',
        grossSol: vSol,
        rakeSol: 0,
        netSol: vSol,
        explorerUrl: '',
        isPractice: true,
      };
      this.io.to(socketId).emit('conquest:cashout:success', result);
      return;
    }

    try {
      const result = await escrowService.executeCashOut({
        walletAddress,
        lobbyId: this.config.id,
        grossLamports: payoutLamports,
      });
      this.io.to(socketId).emit('conquest:cashout:success', result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cash-out payout failed';
      this.io.to(socketId).emit('conquest:cashout:error', { message });
    }
  }

  public handleDisconnect(socketId: string): void {
    const idx = this.socketToNation.get(socketId);
    if (!idx) return;
    this.socketToNation.delete(socketId);
    const nation = this.nations.get(idx);
    if (!nation || !nation.alive) return;

    // If a player disconnects WITHOUT cashing out, AI Bot takes over AND retains their SOL bounty
    // so remaining players can annex the empire and claim the SOL!
    nation.socketId = null;
    nation.isBot = true;
    nation.name = `[BOT] ${nation.name.replace(/^\[BOT\]\s*/, '')}`;
    nation.botDecisionAt = Date.now() + 500;
    this.emitToast(
      `🤖 ${nation.name} disconnected — AI Bot took control (SOL bounty remains live!).`,
      'info'
    );
  }

  private hasSharedBorder(attackerIdx: number, targetOwnerIdx: number): boolean {
    for (let y = 1; y < this.height - 1; y++) {
      const row = y * this.width;
      for (let x = 1; x < this.width - 1; x++) {
        if (this.owners[row + x] !== attackerIdx) continue;
        for (const [dx, dy] of DIRS) {
          const nIdx = (y + dy) * this.width + (x + dx);
          if (this.terrain[nIdx] !== TERRAIN_WATER && this.owners[nIdx] === targetOwnerIdx) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private getTileDefenseMultiplier(x: number, y: number, defender: NationEntity | null, now: number): number {
    const t = this.terrain[y * this.width + x];
    let mult = 1.0;
    if (t === TERRAIN_HIGHLANDS) mult = 1.45;
    else if (t === TERRAIN_MOUNTAINS) mult = 2.1;

    if (defender) {
      // Defense Post fortification bonus (+60% in radius 5)
      for (const s of this.structures.values()) {
        if (s.ownerIndex === defender.index && s.type === 'defense') {
          if (Math.hypot(s.x - x, s.y - y) <= 5.2) {
            mult *= 1.6;
            break;
          }
        }
      }
      // Traitor defense debuff (-40% for 30s)
      if (now < defender.traitorUntil) {
        mult *= 0.6;
      }
    }
    return mult;
  }

  private tick(): void {
    const now = Date.now();
    const dt = Math.min(0.2, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    // Sleep room when zero human players are connected
    if (this.socketToNation.size === 0) return;

    this.tickCount++;

    // 1. Population & Passive Gold regeneration
    for (const n of this.nations.values()) {
      if (!n.alive) continue;
      // Logistic growth peaking near ~42% capacity
      const ratio = n.maxTroops > 0 ? Math.min(1, n.troops / n.maxTroops) : 0;
      const peakCurve = Math.max(0.15, 1 - Math.pow((ratio - 0.42) / 0.62, 2));
      const growthPerSec = (180 + n.maxTroops * 0.045) * peakCurve;
      n.troops = Math.min(n.maxTroops, n.troops + growthPerSec * dt);

      // Passive gold from territory
      n.gold += (2.5 + n.tileCount * 0.14) * dt;
    }

    // 2. Structure Spawners (Ports -> Trade Ships, Factories -> Supply Trains)
    for (const s of this.structures.values()) {
      const owner = this.nations.get(s.ownerIndex);
      if (!owner || !owner.alive) continue;

      if (s.type === 'port' && now - s.lastSpawnAt >= 7500) {
        // Find another Port to trade with
        const otherPorts = Array.from(this.structures.values()).filter(
          (p) => p.type === 'port' && p.id !== s.id
        );
        if (otherPorts.length > 0 && this.units.length < 48) {
          const dest = otherPorts[Math.floor(Math.random() * otherPorts.length)];
          s.lastSpawnAt = now;
          this.units.push({
            id: randomId('ship'),
            kind: 'trade_ship',
            ownerIndex: owner.index,
            x: s.x,
            y: s.y,
            targetX: dest.x,
            targetY: dest.y,
            color: '#fbbf24',
            speed: 7.5,
            targetOwnerIndex: dest.ownerIndex,
            goldReward: 55,
          });
        }
      } else if (s.type === 'factory' && now - s.lastSpawnAt >= 6500) {
        const myCities = Array.from(this.structures.values()).filter(
          (c) => c.type === 'city' && c.ownerIndex === owner.index
        );
        if (myCities.length > 0 && this.units.length < 48) {
          const dest = myCities[Math.floor(Math.random() * myCities.length)];
          s.lastSpawnAt = now;
          this.units.push({
            id: randomId('trn'),
            kind: 'train',
            ownerIndex: owner.index,
            x: s.x,
            y: s.y,
            targetX: dest.x,
            targetY: dest.y,
            color: '#34d399',
            speed: 10,
            goldReward: 65,
          });
        }
      }
    }

    // 3. Process Active Frontier Attack Waves
    this.processAttacks(now);

    // 4. Move Units (Trade Ships, Trains, Naval Invasions, Atom/Hydrogen Bombs)
    this.processUnits(dt, now);

    // 5. Recompute nation tile counts, centroids, maxTroops, and check Annexations!
    this.recomputeNationStats();

    // 6. Prune expired explosions
    this.explosions = this.explosions.filter((e) => now - e.createdAt < 1800);

    // 7. Run AI Bot state-machine controller
    this.updateBots(now);

    // 8. Broadcast state snapshot at 6Hz (every 2nd 12Hz tick) — crisp & lightweight
    if (this.tickCount % 2 === 0) {
      this.broadcastState(now);
    }
  }

  private processAttacks(now: number): void {
    const remaining: AttackWave[] = [];

    for (const atk of this.attacks) {
      const attacker = this.nations.get(atk.attackerIndex);
      if (!attacker || !attacker.alive || atk.troopsRemaining <= 0) continue;

      const defender =
        atk.targetOwnerIndex > 0 ? this.nations.get(atk.targetOwnerIndex) ?? null : null;
      if (defender && (!defender.alive || attacker.allies.has(defender.index))) continue;

      // Gather frontier candidate tiles belonging to targetOwnerIndex adjacent to attacker
      const candidates: { x: number; y: number; dist: number }[] = [];
      for (let y = 1; y < this.height - 1; y++) {
        const row = y * this.width;
        for (let x = 1; x < this.width - 1; x++) {
          const idx = row + x;
          if (this.terrain[idx] === TERRAIN_WATER || this.owners[idx] !== atk.targetOwnerIndex) {
            continue;
          }
          // Check if adjacent to attacker
          let touchesAttacker = false;
          for (const [dx, dy] of DIRS) {
            if (this.owners[(y + dy) * this.width + (x + dx)] === attacker.index) {
              touchesAttacker = true;
              break;
            }
          }
          if (touchesAttacker) {
            candidates.push({ x, y, dist: Math.hypot(x - atk.focusX, y - atk.focusY) });
          }
        }
      }

      if (candidates.length === 0) continue;

      // Sort closest to click focus so borders expand naturally toward target
      candidates.sort((a, b) => a.dist - b.dist);

      // Capture up to 10 frontier tiles per tick for smooth real-time border animation
      const maxCaptures = Math.min(10, candidates.length);
      for (let i = 0; i < maxCaptures; i++) {
        const tile = candidates[i];
        const mult = this.getTileDefenseMultiplier(tile.x, tile.y, defender, now);
        const defenderDensity = defender
          ? Math.max(40, defender.troops / Math.max(1, defender.tileCount))
          : 55;
        const captureCost = Math.ceil(defenderDensity * mult);

        if (atk.troopsRemaining < captureCost) {
          // Skirmish attrition if attacking an enemy nation
          if (defender && atk.troopsRemaining > 0) {
            defender.troops = Math.max(0, defender.troops - atk.troopsRemaining * 0.65);
          }
          atk.troopsRemaining = 0;
          break;
        }

        atk.troopsRemaining -= captureCost;
        if (defender) {
          defender.troops = Math.max(0, defender.troops - defenderDensity * 0.85);
          defender.underAttackUntil = now + 5000;
        }

        this.owners[tile.y * this.width + tile.x] = attacker.index;

        // Transfer any structure on the captured tile
        for (const s of this.structures.values()) {
          if (s.x === tile.x && s.y === tile.y) {
            s.ownerIndex = attacker.index;
          }
        }
      }

      // Check full annexation immediately
      if (defender) {
        let defTiles = 0;
        for (let i = 0; i < this.owners.length; i++) {
          if (this.owners[i] === defender.index) {
            defTiles++;
            break;
          }
        }
        if (defTiles === 0) {
          this.handleAnnexation(attacker, defender);
          // Return remaining wave troops to attacker
          attacker.troops = Math.min(attacker.maxTroops, attacker.troops + atk.troopsRemaining);
          continue;
        }
      }

      if (atk.troopsRemaining >= 60) {
        remaining.push(atk);
      } else if (atk.troopsRemaining > 0) {
        attacker.troops = Math.min(attacker.maxTroops, attacker.troops + atk.troopsRemaining);
      }
    }

    this.attacks = remaining;
  }

  private processUnits(dt: number, now: number): void {
    const aliveUnits: MovingUnitEntity[] = [];

    for (const u of this.units) {
      const dx = u.targetX - u.x;
      const dy = u.targetY - u.y;
      const dist = Math.hypot(dx, dy);
      const step = u.speed * dt;

      // SAM Launcher air-defense check for incoming nukes
      if (u.kind === 'atom_bomb' || u.kind === 'hydrogen_bomb') {
        let intercepted = false;
        for (const s of this.structures.values()) {
          if (s.type !== 'sam' || s.ownerIndex === u.ownerIndex) continue;
          const samOwner = this.nations.get(s.ownerIndex);
          if (!samOwner || !samOwner.alive || samOwner.allies.has(u.ownerIndex)) continue;
          if (Math.hypot(s.x - u.x, s.y - u.y) <= 9.0) {
            intercepted = true;
            this.explosions.push({
              id: randomId('exp'),
              x: u.x,
              y: u.y,
              radius: 3,
              kind: 'intercept',
              createdAt: now,
            });
            this.emitToast(`🛡️ ${samOwner.name}'s SAM Launcher intercepted an incoming nuke!`, 'nuke');
            break;
          }
        }
        if (intercepted) continue;
      }

      if (dist <= step + 0.5) {
        // Unit reached destination!
        this.onUnitArrived(u, now);
        continue;
      }

      u.x += (dx / dist) * step;
      u.y += (dy / dist) * step;
      aliveUnits.push(u);
    }

    this.units = aliveUnits;
  }

  private onUnitArrived(u: MovingUnitEntity, now: number): void {
    const owner = this.nations.get(u.ownerIndex);
    if (!owner || !owner.alive) return;

    if (u.kind === 'trade_ship') {
      const reward = u.goldReward ?? 55;
      owner.gold += reward;
      if (u.targetOwnerIndex && u.targetOwnerIndex !== owner.index) {
        const partner = this.nations.get(u.targetOwnerIndex);
        if (partner && partner.alive) partner.gold += reward;
      }
      return;
    }

    if (u.kind === 'train') {
      owner.gold += u.goldReward ?? 65;
      return;
    }

    if (u.kind === 'naval_invasion') {
      const tx = Math.floor(u.targetX);
      const ty = Math.floor(u.targetY);
      const tileIdx = ty * this.width + tx;
      if (this.terrain[tileIdx] === TERRAIN_WATER) return;
      const targetOwner = this.owners[tileIdx];
      if (targetOwner > 0 && owner.allies.has(targetOwner)) return;

      // Establish a beachhead tile and start a frontier attack wave!
      this.owners[tileIdx] = owner.index;
      this.attacks.push({
        id: randomId('nav_atk'),
        attackerIndex: owner.index,
        targetOwnerIndex: targetOwner,
        troopsRemaining: u.troops ?? 1500,
        focusX: tx,
        focusY: ty,
      });
      if (targetOwner > 0) {
        const defender = this.nations.get(targetOwner);
        if (defender) defender.underAttackUntil = now + 5000;
      }
      return;
    }

    if (u.kind === 'atom_bomb' || u.kind === 'hydrogen_bomb') {
      const nukeType: NukeType = u.nukeType ?? 'atom';
      const radius = NUKE_CONFIGS[nukeType].radius;
      const cx = Math.floor(u.targetX);
      const cy = Math.floor(u.targetY);

      this.explosions.push({
        id: randomId('exp'),
        x: cx,
        y: cy,
        radius,
        kind: nukeType,
        createdAt: now,
      });

      const affectedNations = new Set<number>();

      // Wipe enemy tiles & structures inside blast radius
      for (let y = Math.max(1, cy - radius); y <= Math.min(this.height - 2, cy + radius); y++) {
        for (let x = Math.max(1, cx - radius); x <= Math.min(this.width - 2, cx + radius); x++) {
          if (Math.hypot(x - cx, y - cy) > radius) continue;
          const idx = y * this.width + x;
          if (this.terrain[idx] === TERRAIN_WATER) continue;
          const prevOwner = this.owners[idx];
          if (prevOwner > 0 && prevOwner !== owner.index) {
            affectedNations.add(prevOwner);
            this.owners[idx] = 0; // Scorched back to unclaimed land
          }
        }
      }

      for (const [sid, s] of this.structures.entries()) {
        if (Math.hypot(s.x - cx, s.y - cy) <= radius) {
          this.structures.delete(sid);
        }
      }

      // Heavy troop casualties & check for nuclear annexation
      for (const victimIdx of affectedNations) {
        const victim = this.nations.get(victimIdx);
        if (!victim || !victim.alive) continue;
        victim.troops = Math.floor(victim.troops * (nukeType === 'hydrogen' ? 0.25 : 0.55));
        victim.underAttackUntil = now + 6000;

        let tilesLeft = 0;
        for (let i = 0; i < this.owners.length; i++) {
          if (this.owners[i] === victim.index) {
            tilesLeft++;
            break;
          }
        }
        if (tilesLeft === 0) {
          this.handleAnnexation(owner, victim);
        }
      }
    }
  }

  private handleAnnexation(conqueror: NationEntity, victim: NationEntity): void {
    if (!victim.alive) return;
    victim.alive = false;

    const bountyLamports = victim.lamports;
    const isFreeBoostTarget = victim.isFreeTicket && bountyLamports === 0;
    victim.lamports = 0;
    conqueror.lamports += bountyLamports;
    conqueror.gold += Math.floor(victim.gold * 0.5) + (isFreeBoostTarget ? 400 : 120);

    if (isFreeBoostTarget) {
      conqueror.troops = Math.min(conqueror.maxTroops, conqueror.troops + 15000);
    }

    // Clear alliances
    for (const other of this.nations.values()) {
      other.allies.delete(victim.index);
      other.incomingAllianceRequests.delete(victim.index);
    }

    const bountySol = bountyLamports / 1_000_000_000;
    if (isFreeBoostTarget) {
      this.emitToast(
        `⚡ ${conqueror.name} annexed ${victim.name} (+400 Gold & +15k Troop Surge!)`,
        'kill'
      );
    } else if (bountySol > 0) {
      this.emitToast(
        `🏴 ${conqueror.name} annexed ${victim.name} (+${bountySol.toFixed(3)} ${
          this.config.isPractice ? 'vSOL' : 'SOL'
        }!)`,
        'kill'
      );
    } else {
      this.emitToast(`🏴 ${conqueror.name} annexed ${victim.name}!`, 'kill');
    }

    // Log real-SOL annexations to Prisma KillEvent (shows up in Hall of Fame!)
    if (!this.config.isPractice && bountyLamports > 0 && !conqueror.isBot) {
      prisma.killEvent
        .create({
          data: {
            lobbyTier: this.config.id,
            killerWallet: conqueror.walletAddress,
            killerName: conqueror.name,
            victimWallet: victim.walletAddress,
            victimName: victim.name,
            bountyLamports: BigInt(bountyLamports),
          },
        })
        .catch((err) => console.error('[DB] Conquest KillEvent error:', err));
    }

    if (victim.socketId) {
      this.io.to(victim.socketId).emit('conquest:eliminated', {
        killerName: conqueror.name,
        bountySol,
      });
      this.socketToNation.delete(victim.socketId);
      victim.socketId = null;
    }

    // Keep bot population lively
    this.ensureBotPopulation();
  }

  private recomputeNationStats(): void {
    const sums = new Map<number, { count: number; sx: number; sy: number; cities: number }>();
    for (const n of this.nations.values()) {
      if (n.alive) {
        sums.set(n.index, { count: 0, sx: 0, sy: 0, cities: 0 });
      }
    }

    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        const owner = this.owners[row + x];
        if (owner === 0) continue;
        const entry = sums.get(owner);
        if (entry) {
          entry.count++;
          entry.sx += x;
          entry.sy += y;
        }
      }
    }

    for (const s of this.structures.values()) {
      if (s.type === 'city') {
        const entry = sums.get(s.ownerIndex);
        if (entry) entry.cities++;
      }
    }

    for (const [idx, stats] of sums.entries()) {
      const n = this.nations.get(idx);
      if (!n) continue;
      n.tileCount = stats.count;
      if (stats.count > 0) {
        n.centroidX = stats.sx / stats.count;
        n.centroidY = stats.sy / stats.count;
      }
      n.maxTroops = 18000 + stats.count * 380 + stats.cities * 12000;
      if (n.troops > n.maxTroops) n.troops = n.maxTroops;
    }
  }

  private updateBots(now: number): void {
    for (const bot of this.nations.values()) {
      if (!bot.alive || !bot.isBot) continue;

      // Build Cities / Defense Posts / Ports periodically
      if (now >= bot.botBuildAt && bot.gold >= 180) {
        bot.botBuildAt = now + 6000 + Math.random() * 5000;
        const myTiles: { x: number; y: number }[] = [];
        for (let y = 2; y < this.height - 2; y++) {
          for (let x = 2; x < this.width - 2; x++) {
            if (this.owners[y * this.width + x] === bot.index) {
              myTiles.push({ x, y });
            }
          }
        }
        if (myTiles.length > 0) {
          const pick = myTiles[Math.floor(Math.random() * myTiles.length)];
          const roll = Math.random();
          if (roll < 0.45) {
            this.buildStructure(bot, 'city', pick.x, pick.y);
          } else if (roll < 0.78) {
            this.buildStructure(bot, 'defense', pick.x, pick.y);
          } else if (isCoastalTile(this.terrain, this.width, this.height, pick.x, pick.y)) {
            this.buildStructure(bot, 'port', pick.x, pick.y);
          } else {
            this.buildStructure(bot, 'factory', pick.x, pick.y);
          }
        }
      }

      if (now < bot.botDecisionAt) continue;
      bot.botDecisionAt = now + 1100 + Math.random() * 1400;

      // Smart population management: wait until >= 38% of max capacity before expanding
      if (bot.troops < bot.maxTroops * 0.38) continue;

      // Scan border for unclaimed land first, then weaker non-allied neighbor
      let unclaimedTarget: { x: number; y: number } | null = null;
      let weakEnemyTarget: { x: number; y: number; troops: number } | null = null;

      for (let y = 1; y < this.height - 1; y++) {
        const row = y * this.width;
        for (let x = 1; x < this.width - 1; x++) {
          if (this.owners[row + x] !== bot.index) continue;
          for (const [dx, dy] of DIRS) {
            const nx = x + dx;
            const ny = y + dy;
            const nIdx = ny * this.width + nx;
            if (this.terrain[nIdx] === TERRAIN_WATER) continue;
            const neighborOwner = this.owners[nIdx];
            if (neighborOwner === bot.index) continue;

            if (neighborOwner === 0 && !unclaimedTarget) {
              unclaimedTarget = { x: nx, y: ny };
            } else if (neighborOwner > 0 && !bot.allies.has(neighborOwner)) {
              const enemy = this.nations.get(neighborOwner);
              if (
                enemy &&
                enemy.alive &&
                enemy.troops < bot.troops * 0.85 &&
                (!weakEnemyTarget || enemy.troops < weakEnemyTarget.troops)
              ) {
                weakEnemyTarget = { x: nx, y: ny, troops: enemy.troops };
              }
            }
          }
        }
      }

      if (unclaimedTarget) {
        this.launchAttack(bot, unclaimedTarget.x, unclaimedTarget.y, 0.35);
      } else if (weakEnemyTarget) {
        this.launchAttack(bot, weakEnemyTarget.x, weakEnemyTarget.y, 0.45);
      }
    }
  }

  private broadcastState(now: number): void {
    const netNations: NetNation[] = [];
    for (const n of this.nations.values()) {
      if (!n.alive) continue;
      netNations.push({
        index: n.index,
        id: n.id,
        name: n.name,
        color: n.color,
        isBot: n.isBot,
        isFreeTicket: n.isFreeTicket,
        troops: Math.floor(n.troops),
        maxTroops: Math.floor(n.maxTroops),
        gold: Math.floor(n.gold),
        lamports: n.lamports,
        tileCount: n.tileCount,
        centroidX: Math.round(n.centroidX * 10) / 10,
        centroidY: Math.round(n.centroidY * 10) / 10,
        allies: Array.from(n.allies),
        incomingAllianceRequests: Array.from(n.incomingAllianceRequests),
        traitorUntil: n.traitorUntil,
        underAttackUntil: n.underAttackUntil,
        alive: n.alive,
      });
    }

    const netStructures: NetStructure[] = Array.from(this.structures.values()).map((s) => ({
      id: s.id,
      ownerIndex: s.ownerIndex,
      type: s.type,
      x: s.x,
      y: s.y,
    }));

    const netUnits: NetMovingUnit[] = this.units.map((u) => ({
      id: u.id,
      kind: u.kind,
      ownerIndex: u.ownerIndex,
      x: Math.round(u.x * 10) / 10,
      y: Math.round(u.y * 10) / 10,
      targetX: u.targetX,
      targetY: u.targetY,
      color: u.color,
    }));

    for (const [socketId, myNationIndex] of this.socketToNation.entries()) {
      const snapshot: ConquestStateSnapshot = {
        tick: this.tickCount,
        lobbyId: this.config.id,
        width: this.width,
        height: this.height,
        isPractice: Boolean(this.config.isPractice),
        owners: this.owners,
        nations: netNations,
        structures: netStructures,
        units: netUnits,
        explosions: this.explosions,
        myNationIndex,
        serverTime: now,
      };
      this.io.to(socketId).emit('conquest:state', snapshot);
    }
  }
}
