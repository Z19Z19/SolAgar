'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import {
  CashOutResult,
  FreeTicketStatus,
  GameStateSnapshot,
  KillFeedEvent,
  LOBBY_TIERS,
  LobbyStats,
  LobbyTierId,
  PLAYER_SKINS,
} from '@shared/types';
import {
  CONQUEST_LOBBIES,
  ConquestEventToast,
  ConquestLobbyId,
  ConquestLobbyStats,
  ConquestMapInit,
  ConquestStateSnapshot,
} from '@shared/conquestTypes';
import { getSocket } from '@/lib/socket';
import { getServerUrl } from '@/lib/serverUrl';
import {
  EscrowPublicInfo,
  fetchEscrowInfo,
  sendBuyInTransaction,
} from '@/lib/solanaDeposit';
import { LobbyScreen } from '@/components/LobbyScreen';
import { GameCanvas } from '@/components/GameCanvas';
import { GameHUD } from '@/components/GameHUD';
import { CashOutModal } from '@/components/CashOutModal';
import { ConquestGame } from '@/components/conquest/ConquestGame';

export default function HomePage() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();

  // SolAgar state
  const [lobbies, setLobbies] = useState<LobbyStats[]>([]);
  const [escrowInfo, setEscrowInfo] = useState<EscrowPublicInfo | null>(null);
  const [freeTicketStatus, setFreeTicketStatus] = useState<FreeTicketStatus | null>(null);
  const [selectedLobby, setSelectedLobby] = useState<LobbyTierId>('micro');
  const [username, setUsername] = useState('SolShark');
  const [skinId, setSkinId] = useState(PLAYER_SKINS[0].id);

  // SolFront Conquest addon state
  const [conquestLobbies, setConquestLobbies] = useState<ConquestLobbyStats[]>([]);
  const [conquestFreeTicketStatus, setConquestFreeTicketStatus] =
    useState<FreeTicketStatus | null>(null);
  const [selectedConquestLobby, setSelectedConquestLobby] =
    useState<ConquestLobbyId>('front-practice');
  const [nationName, setNationName] = useState('SolRepublic');
  const [nationColor, setNationColor] = useState('#10b981');

  const [conquestMapInit, setConquestMapInit] = useState<ConquestMapInit | null>(null);
  const [conquestHudSnapshot, setConquestHudSnapshot] =
    useState<ConquestStateSnapshot | null>(null);
  const conquestStateRef = useRef<ConquestStateSnapshot | null>(null);
  const [conquestToasts, setConquestToasts] = useState<ConquestEventToast[]>([]);

  // Shared session state
  const [isJoining, setIsJoining] = useState(false);
  const [inArena, setInArena] = useState(false);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [hudSnapshot, setHudSnapshot] = useState<GameStateSnapshot | null>(null);
  const stateRef = useRef<GameStateSnapshot | null>(null);
  const [killFeed, setKillFeed] = useState<KillFeedEvent[]>([]);

  const [cashOutResult, setCashOutResult] = useState<CashOutResult | null>(null);
  const [eliminatedInfo, setEliminatedInfo] = useState<{
    killerName: string;
    bountySol: number;
  } | null>(null);

  const socket = getSocket();

  const refreshFreeTicketStatuses = useCallback(() => {
    const query = publicKey ? `?wallet=${encodeURIComponent(publicKey.toBase58())}` : '';
    fetch(`${getServerUrl()}/api/free-ticket-status${query}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: FreeTicketStatus | null) => {
        if (data) setFreeTicketStatus(data);
      })
      .catch(() => {});

    fetch(`${getServerUrl()}/api/conquest-free-ticket-status${query}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: FreeTicketStatus | null) => {
        if (data) setConquestFreeTicketStatus(data);
      })
      .catch(() => {});
  }, [publicKey]);

  useEffect(() => {
    fetchEscrowInfo()
      .then(setEscrowInfo)
      .catch((err) => console.error('Failed to load escrow info:', err));
  }, []);

  useEffect(() => {
    refreshFreeTicketStatuses();
  }, [refreshFreeTicketStatuses, inArena, conquestMapInit]);

  useEffect(() => {
    const onLobbies = (stats: LobbyStats[]) => setLobbies(stats);
    const onConquestLobbies = (stats: ConquestLobbyStats[]) => setConquestLobbies(stats);

    const onJoined = (data: { playerId: string }) => {
      setMyPlayerId(data.playerId);
      setInArena(true);
      setIsJoining(false);
      setErrorMsg(null);
      setCashOutResult(null);
      setEliminatedInfo(null);
    };

    const onConquestJoined = (init: ConquestMapInit) => {
      setConquestMapInit(init);
      setConquestToasts([]);
      setIsJoining(false);
      setErrorMsg(null);
      setCashOutResult(null);
      setEliminatedInfo(null);
    };

    const onError = (data: { message: string }) => {
      setErrorMsg(data.message);
      setIsJoining(false);
    };

    let lastHudUpdate = 0;
    let lastCashoutFlag = false;

    const onState = (snap: GameStateSnapshot) => {
      stateRef.current = snap;
      const now = performance.now();
      if (snap.isCashingOut !== lastCashoutFlag || now - lastHudUpdate >= 100) {
        lastCashoutFlag = snap.isCashingOut;
        lastHudUpdate = now;
        setHudSnapshot(snap);
      }
    };

    const onConquestState = (snap: ConquestStateSnapshot) => {
      conquestStateRef.current = snap;
      setConquestHudSnapshot(snap);
    };

    const onConquestToast = (toast: ConquestEventToast) => {
      setConquestToasts((prev) => [toast, ...prev].slice(0, 6));
    };

    const onKill = (ev: KillFeedEvent) => {
      setKillFeed((prev) => [ev, ...prev].slice(0, 6));
    };

    const onCashOutSuccess = (res: CashOutResult) => {
      setInArena(false);
      setConquestMapInit(null);
      setMyPlayerId(null);
      setCashOutResult(res);
    };

    const onCashOutError = (data: { message: string }) => {
      setInArena(false);
      setConquestMapInit(null);
      setMyPlayerId(null);
      setErrorMsg(`Cash-Out error: ${data.message}`);
    };

    const onEliminated = (data: { killerName: string; bountySol: number }) => {
      setInArena(false);
      setConquestMapInit(null);
      setMyPlayerId(null);
      setEliminatedInfo(data);
    };

    socket.on('lobbies:stats', onLobbies);
    socket.on('conquest:lobbies:stats', onConquestLobbies);
    socket.on('arena:joined', onJoined);
    socket.on('arena:error', onError);
    socket.on('arena:state', onState);
    socket.on('arena:kill', onKill);
    socket.on('cashout:success', onCashOutSuccess);
    socket.on('cashout:error', onCashOutError);
    socket.on('player:eliminated', onEliminated);

    socket.on('conquest:joined', onConquestJoined);
    socket.on('conquest:error', onError);
    socket.on('conquest:state', onConquestState);
    socket.on('conquest:toast', onConquestToast);
    socket.on('conquest:cashout:success', onCashOutSuccess);
    socket.on('conquest:cashout:error', onCashOutError);
    socket.on('conquest:eliminated', onEliminated);

    return () => {
      socket.off('lobbies:stats', onLobbies);
      socket.off('conquest:lobbies:stats', onConquestLobbies);
      socket.off('arena:joined', onJoined);
      socket.off('arena:error', onError);
      socket.off('arena:state', onState);
      socket.off('arena:kill', onKill);
      socket.off('cashout:success', onCashOutSuccess);
      socket.off('cashout:error', onCashOutError);
      socket.off('player:eliminated', onEliminated);

      socket.off('conquest:joined', onConquestJoined);
      socket.off('conquest:error', onError);
      socket.off('conquest:state', onConquestState);
      socket.off('conquest:toast', onConquestToast);
      socket.off('conquest:cashout:success', onCashOutSuccess);
      socket.off('conquest:cashout:error', onCashOutError);
      socket.off('conquest:eliminated', onEliminated);
    };
  }, [socket]);

  const handleJoinArena = useCallback(async () => {
    const tier = LOBBY_TIERS[selectedLobby];
    setErrorMsg(null);
    setIsJoining(true);

    if (tier.isPractice) {
      socket.emit('arena:join', {
        lobbyId: selectedLobby,
        username,
        walletAddress: publicKey?.toBase58(),
        skinId,
      });
      return;
    }

    if (!publicKey || !escrowInfo) {
      setIsJoining(false);
      return;
    }

    try {
      const txSignature = await sendBuyInTransaction({
        connection,
        payer: publicKey,
        sendTransaction,
        lobbyId: selectedLobby,
        escrowInfo,
      });

      socket.emit('arena:join', {
        lobbyId: selectedLobby,
        username,
        walletAddress: publicKey.toBase58(),
        txSignature,
        skinId,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Deposit transaction failed.';
      setErrorMsg(message);
      setIsJoining(false);
    }
  }, [connection, escrowInfo, publicKey, selectedLobby, sendTransaction, skinId, socket, username]);

  const handleClaimFreeMicro = useCallback(async () => {
    if (!publicKey) return;
    setErrorMsg(null);
    setIsJoining(true);

    socket.emit('arena:join', {
      lobbyId: 'micro',
      username,
      walletAddress: publicKey.toBase58(),
      skinId,
      isFreeEntry: true,
    });
  }, [publicKey, skinId, socket, username]);

  const handleJoinConquest = useCallback(async () => {
    const tier = CONQUEST_LOBBIES[selectedConquestLobby];
    setErrorMsg(null);
    setIsJoining(true);

    if (tier.isPractice) {
      socket.emit('conquest:join', {
        lobbyId: selectedConquestLobby,
        nationName,
        walletAddress: publicKey?.toBase58(),
        color: nationColor,
      });
      return;
    }

    if (!publicKey || !escrowInfo) {
      setIsJoining(false);
      return;
    }

    try {
      const txSignature = await sendBuyInTransaction({
        connection,
        payer: publicKey,
        sendTransaction,
        lobbyId: selectedConquestLobby,
        escrowInfo,
      });

      socket.emit('conquest:join', {
        lobbyId: selectedConquestLobby,
        nationName,
        walletAddress: publicKey.toBase58(),
        txSignature,
        color: nationColor,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Deposit transaction failed.';
      setErrorMsg(message);
      setIsJoining(false);
    }
  }, [
    connection,
    escrowInfo,
    nationColor,
    nationName,
    publicKey,
    selectedConquestLobby,
    sendTransaction,
    socket,
  ]);

  const handleClaimFreeConquest = useCallback(async () => {
    if (!publicKey) return;
    setErrorMsg(null);
    setIsJoining(true);

    socket.emit('conquest:join', {
      lobbyId: 'front-micro',
      nationName,
      walletAddress: publicKey.toBase58(),
      color: nationColor,
      isFreeEntry: true,
    });
  }, [nationColor, nationName, publicKey, socket]);

  const handleReturnToLobby = () => {
    setCashOutResult(null);
    setEliminatedInfo(null);
    stateRef.current = null;
    setHudSnapshot(null);
    conquestStateRef.current = null;
    setConquestHudSnapshot(null);
    setConquestMapInit(null);
    refreshFreeTicketStatuses();
  };

  return (
    <>
      {inArena ? (
        <div className="relative w-screen h-screen overflow-hidden bg-[#07090e]">
          <GameCanvas socket={socket} stateRef={stateRef} myPlayerId={myPlayerId} />
          <GameHUD snapshot={hudSnapshot} killFeed={killFeed} socket={socket} />
        </div>
      ) : conquestMapInit ? (
        <ConquestGame
          socket={socket}
          mapInit={conquestMapInit}
          stateRef={conquestStateRef}
          hudSnapshot={conquestHudSnapshot}
          toasts={conquestToasts}
          errorBanner={errorMsg}
          onClearError={() => setErrorMsg(null)}
        />
      ) : (
        <LobbyScreen
          lobbies={lobbies}
          escrowInfo={escrowInfo}
          freeTicketStatus={freeTicketStatus}
          selectedLobby={selectedLobby}
          onSelectLobby={setSelectedLobby}
          username={username}
          onChangeUsername={setUsername}
          skinId={skinId}
          onSelectSkin={setSkinId}
          onJoinArena={handleJoinArena}
          onClaimFreeMicro={handleClaimFreeMicro}
          isJoining={isJoining}
          errorMsg={errorMsg}
          conquestLobbies={conquestLobbies}
          conquestFreeTicketStatus={conquestFreeTicketStatus}
          selectedConquestLobby={selectedConquestLobby}
          onSelectConquestLobby={setSelectedConquestLobby}
          nationName={nationName}
          onChangeNationName={setNationName}
          nationColor={nationColor}
          onSelectNationColor={setNationColor}
          onJoinConquest={handleJoinConquest}
          onClaimFreeConquest={handleClaimFreeConquest}
        />
      )}

      <CashOutModal
        cashOutResult={cashOutResult}
        eliminatedInfo={eliminatedInfo}
        onReturnToLobby={handleReturnToLobby}
      />
    </>
  );
}
