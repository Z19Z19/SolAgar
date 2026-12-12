import { Server, Socket } from 'socket.io';
import {
  BuildingType,
  CONQUEST_LOBBIES,
  ConquestLobbyId,
  ConquestLobbyStats,
  JoinConquestPayload,
  NukeType,
} from '@shared/conquestTypes';
import { escrowService } from '../solana/escrowService';
import { getClientIp, SocketEventThrottle } from '../security/rateLimiter';
import { claimDailyFreeTicket } from '../security/freeTicketService';
import { ConquestRoom } from './ConquestRoom';

export class ConquestManager {
  private io: Server;
  private rooms = new Map<ConquestLobbyId, ConquestRoom>();
  private socketRoom = new Map<string, ConquestLobbyId>();

  constructor(io: Server) {
    this.io = io;
    for (const cfg of Object.values(CONQUEST_LOBBIES)) {
      const room = new ConquestRoom(cfg, io);
      room.start();
      this.rooms.set(cfg.id, room);
    }
  }

  public stopAll(): void {
    for (const room of this.rooms.values()) {
      room.stop();
    }
  }

  public getActiveFreePlayerCount(lobbyId: ConquestLobbyId = 'front-micro'): number {
    return this.rooms.get(lobbyId)?.getActiveFreePlayerCount() ?? 0;
  }

  public getLobbyStats(): ConquestLobbyStats[] {
    return Object.values(CONQUEST_LOBBIES).map((cfg) => {
      const room = this.rooms.get(cfg.id)!;
      return {
        id: cfg.id,
        name: cfg.name,
        buyInSol: cfg.buyInSol,
        isPractice: cfg.isPractice,
        humanCount: room.getHumanCount(),
        nationCount: room.getAliveNationCount(),
        totalPotSol: room.getTotalPotLamports() / 1_000_000_000,
      };
    });
  }

  public registerSocket(socket: Socket): void {
    const throttle = new SocketEventThrottle(80);

    const checkThrottle = (): boolean => {
      const res = throttle.allow();
      if (res.shouldDisconnect) {
        socket.emit('conquest:error', { message: 'Disconnected: event rate limit exceeded.' });
        socket.disconnect(true);
        return false;
      }
      return res.ok;
    };

    socket.on('conquest:join', async (payload: JoinConquestPayload) => {
      if (!checkThrottle()) return;
      try {
        if (!payload || typeof payload !== 'object') {
          socket.emit('conquest:error', { message: 'Invalid join payload.' });
          return;
        }
        if (this.socketRoom.has(socket.id)) {
          socket.emit('conquest:error', { message: 'Already in an active Conquest match.' });
          return;
        }

        const { lobbyId, nationName, walletAddress, txSignature, color, isFreeEntry, spawnX, spawnY } =
          payload;
        const room = this.rooms.get(lobbyId);
        if (!room) {
          socket.emit('conquest:error', { message: 'Invalid Conquest lobby tier.' });
          return;
        }

        const cleanName =
          String(nationName || 'SolRepublic')
            .replace(/[^\w\s\-_.]/g, '')
            .trim()
            .slice(0, 18) || 'SolRepublic';

        let netLamports = 0;
        let effectiveWallet = walletAddress || 'CONQUEST_GUEST';
        let spawnedAsFreeTicket = false;

        if (room.config.isPractice) {
          netLamports = 100_000_000; // Virtual 0.10 vSOL starting bounty
          effectiveWallet =
            typeof walletAddress === 'string' && walletAddress.length >= 32
              ? walletAddress
              : `PRACTICE_${socket.id.slice(0, 8)}`;
        } else if (isFreeEntry && lobbyId === 'front-micro') {
          if (typeof walletAddress !== 'string' || walletAddress.length < 32) {
            socket.emit('conquest:error', {
              message: 'Connect a Solana wallet to claim your Daily Free Conquest Ticket.',
            });
            return;
          }

          await claimDailyFreeTicket({
            wallet: walletAddress,
            ip: getClientIp(socket),
            activeFreePlayers: room.getActiveFreePlayerCount(),
            scope: 'conquest',
          });

          netLamports = 0;
          effectiveWallet = walletAddress;
          spawnedAsFreeTicket = true;
        } else {
          if (
            typeof txSignature !== 'string' ||
            txSignature.length < 32 ||
            typeof walletAddress !== 'string' ||
            walletAddress.length < 32
          ) {
            socket.emit('conquest:error', {
              message: 'Valid Solana wallet address and deposit tx signature required.',
            });
            return;
          }

          const verified = await escrowService.verifyAndRecordDeposit({
            walletAddress,
            lobbyId,
            txSignature,
          });
          netLamports = verified.netLamports;
        }

        const { mapInit } = room.spawnHuman({
          socketId: socket.id,
          walletAddress: effectiveWallet,
          nationName: cleanName,
          color,
          netLamports,
          isFreeTicket: spawnedAsFreeTicket,
          spawnX,
          spawnY,
        });

        this.socketRoom.set(socket.id, lobbyId);
        socket.join(`conquest:${lobbyId}`);
        socket.emit('conquest:joined', mapInit);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to join Conquest match';
        socket.emit('conquest:error', { message });
      }
    });

    socket.on('conquest:set_troop_ratio', (data: { ratio: number }) => {
      if (!checkThrottle()) return;
      if (!data || typeof data.ratio !== 'number') return;
      const lobbyId = this.socketRoom.get(socket.id);
      if (!lobbyId) return;
      this.rooms.get(lobbyId)?.handleSetTroopRatio(socket.id, data.ratio);
    });

    socket.on('conquest:attack', (data: { x: number; y: number; ratio: number }) => {
      if (!checkThrottle()) return;
      if (!data || typeof data.x !== 'number' || typeof data.y !== 'number') return;
      const lobbyId = this.socketRoom.get(socket.id);
      if (!lobbyId) return;
      this.rooms.get(lobbyId)?.handleAttack(socket.id, data.x, data.y, data.ratio);
    });

    socket.on('conquest:build', (data: { type: BuildingType; x: number; y: number }) => {
      if (!checkThrottle()) return;
      if (!data || typeof data.x !== 'number' || typeof data.y !== 'number') return;
      const lobbyId = this.socketRoom.get(socket.id);
      if (!lobbyId) return;
      this.rooms.get(lobbyId)?.handleBuild(socket.id, data.type, data.x, data.y);
    });

    socket.on('conquest:nuke', (data: { type: NukeType; x: number; y: number }) => {
      if (!checkThrottle()) return;
      if (!data || typeof data.x !== 'number' || typeof data.y !== 'number') return;
      const lobbyId = this.socketRoom.get(socket.id);
      if (!lobbyId) return;
      this.rooms.get(lobbyId)?.handleLaunchNuke(socket.id, data.type, data.x, data.y);
    });

    socket.on('conquest:alliance:propose', (data: { targetNationIndex: number }) => {
      if (!checkThrottle()) return;
      if (!data || typeof data.targetNationIndex !== 'number') return;
      const lobbyId = this.socketRoom.get(socket.id);
      if (!lobbyId) return;
      this.rooms.get(lobbyId)?.handleProposeAlliance(socket.id, data.targetNationIndex);
    });

    socket.on('conquest:alliance:betray', (data: { targetNationIndex: number }) => {
      if (!checkThrottle()) return;
      if (!data || typeof data.targetNationIndex !== 'number') return;
      const lobbyId = this.socketRoom.get(socket.id);
      if (!lobbyId) return;
      this.rooms.get(lobbyId)?.handleBetrayAlliance(socket.id, data.targetNationIndex);
    });

    socket.on(
      'conquest:donate',
      (data: { targetNationIndex: number; kind: 'troops' | 'gold' }) => {
        if (!checkThrottle()) return;
        if (!data || typeof data.targetNationIndex !== 'number') return;
        const lobbyId = this.socketRoom.get(socket.id);
        if (!lobbyId) return;
        this.rooms.get(lobbyId)?.handleDonate(socket.id, data.targetNationIndex, data.kind);
      }
    );

    socket.on('conquest:cashout', async () => {
      if (!checkThrottle()) return;
      const lobbyId = this.socketRoom.get(socket.id);
      if (!lobbyId) return;
      await this.rooms.get(lobbyId)?.handleCashOut(socket.id);
      this.socketRoom.delete(socket.id);
      socket.leave(`conquest:${lobbyId}`);
    });

    socket.on('disconnect', () => {
      const lobbyId = this.socketRoom.get(socket.id);
      if (lobbyId) {
        this.rooms.get(lobbyId)?.handleDisconnect(socket.id);
        this.socketRoom.delete(socket.id);
      }
    });
  }
}
