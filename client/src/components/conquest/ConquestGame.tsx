'use client';

import React, { useMemo, useState } from 'react';
import { Socket } from 'socket.io-client';
import {
  BUILDING_CONFIGS,
  BuildingType,
  ConquestEventToast,
  ConquestMapInit,
  ConquestStateSnapshot,
  NetNation,
  NUKE_CONFIGS,
  NukeType,
} from '@shared/conquestTypes';
import { ConquestCanvas, ConquestTool } from './ConquestCanvas';
import {
  AlertTriangle,
  Anchor,
  Building2,
  Coins,
  Crosshair,
  Factory,
  Handshake,
  LogOut,
  Radiation,
  Shield,
  Skull,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';

interface ConquestGameProps {
  socket: Socket;
  mapInit: ConquestMapInit;
  stateRef: React.MutableRefObject<ConquestStateSnapshot | null>;
  hudSnapshot: ConquestStateSnapshot | null;
  toasts: ConquestEventToast[];
  errorBanner: string | null;
  onClearError: () => void;
}

export function ConquestGame({
  socket,
  mapInit,
  stateRef,
  hudSnapshot,
  toasts,
  errorBanner,
  onClearError,
}: ConquestGameProps) {
  const [attackRatio, setAttackRatio] = useState(0.5);
  const [tool, setTool] = useState<ConquestTool>({ kind: 'attack' });
  const [selectedNation, setSelectedNation] = useState<NetNation | null>(null);
  const [cashingOut, setCashingOut] = useState(false);

  const myNation = useMemo(() => {
    if (!hudSnapshot) return null;
    return hudSnapshot.nations.find((n) => n.index === hudSnapshot.myNationIndex) ?? null;
  }, [hudSnapshot]);

  const liveSelectedNation = useMemo(() => {
    if (!selectedNation || !hudSnapshot) return null;
    return hudSnapshot.nations.find((n) => n.index === selectedNation.index) ?? null;
  }, [selectedNation, hudSnapshot]);

  const leaderboard = useMemo(() => {
    if (!hudSnapshot) return [];
    return [...hudSnapshot.nations]
      .filter((n) => n.alive)
      .sort((a, b) => b.lamports - a.lamports || b.tileCount - a.tileCount)
      .slice(0, 7);
  }, [hudSnapshot]);

  const isPractice = mapInit.isPractice;
  const now = hudSnapshot?.serverTime ?? Date.now();
  const underAttackSec = myNation && myNation.underAttackUntil > now
    ? (myNation.underAttackUntil - now) / 1000
    : 0;
  const traitorSec = myNation && myNation.traitorUntil > now
    ? (myNation.traitorUntil - now) / 1000
    : 0;

  const mySol = myNation ? myNation.lamports / 1_000_000_000 : 0;
  const canCashOut = isPractice || (mySol > 0 && underAttackSec <= 0);

  const handleTileClick = (x: number, y: number) => {
    onClearError();
    if (tool.kind === 'attack') {
      socket.emit('conquest:attack', { x, y, ratio: attackRatio });
    } else if (tool.kind === 'build') {
      socket.emit('conquest:build', { type: tool.building, x, y });
      setTool({ kind: 'attack' });
    } else if (tool.kind === 'nuke') {
      socket.emit('conquest:nuke', { type: tool.nuke, x, y });
      setTool({ kind: 'attack' });
    }
  };

  const handleCashOutClick = () => {
    if (!canCashOut || cashingOut) return;
    setCashingOut(true);
    socket.emit('conquest:cashout');
  };

  const popPct = myNation && myNation.maxTroops > 0
    ? Math.min(100, Math.round((myNation.troops / myNation.maxTroops) * 100))
    : 0;

  const isAlliedWithSelected = Boolean(
    myNation && liveSelectedNation && myNation.allies.includes(liveSelectedNation.index)
  );
  const hasIncomingRequest = Boolean(
    myNation &&
      liveSelectedNation &&
      myNation.incomingAllianceRequests.includes(liveSelectedNation.index)
  );

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#040a14]">
      <ConquestCanvas
        mapInit={mapInit}
        stateRef={stateRef}
        tool={tool}
        onTileClick={handleTileClick}
        onSelectNation={setSelectedNation}
      />

      {/* Tactical HUD Overlay */}
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5">
        {/* Top Row: Empire Stats + Event Toasts + SOL Bounty Leaderboard */}
        <div className="flex items-start justify-between gap-3">
          {/* Top-Left: Nation Stats */}
          <div className="pointer-events-auto rounded-2xl bg-[#0b1120]/90 backdrop-blur-md border border-slate-800 px-4 py-3 shadow-2xl min-w-[230px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-white truncate max-w-[140px]">
                {myNation?.name ?? 'Spawning...'}
              </span>
              {isPractice ? (
                <span className="px-1.5 py-0.5 text-[9px] font-black rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                  SANDBOX
                </span>
              ) : myNation?.isFreeTicket && mySol === 0 ? (
                <span className="px-1.5 py-0.5 text-[9px] font-black rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                  FREE TICKET
                </span>
              ) : null}
            </div>

            <div className="text-xl font-black font-mono text-emerald-400 flex items-center gap-1.5 mt-1">
              <Coins className="w-4 h-4" />
              {mySol.toFixed(4)} {isPractice ? 'vSOL' : 'SOL'}
            </div>

            {/* Population bar with 42% peak growth indicator */}
            <div className="mt-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-300 mb-1">
                <span className="flex items-center gap-1">
                  <Users className="w-3 h-3 text-cyan-400" />
                  {myNation ? `${(myNation.troops / 1000).toFixed(1)}k` : '0'} /{' '}
                  {myNation ? `${(myNation.maxTroops / 1000).toFixed(1)}k` : '0'}
                </span>
                <span className="text-amber-300 font-bold">
                  {myNation?.gold ?? 0}g
                </span>
              </div>
              <div className="relative h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-150"
                  style={{ width: `${popPct}%` }}
                />
                {/* Optimal 42% growth rate tick */}
                <div
                  title="Peak population growth (~42%)"
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-300/80"
                  style={{ left: '42%' }}
                />
              </div>
            </div>

            {traitorSec > 0 && (
              <div className="mt-2 text-[10px] font-black text-rose-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                TRAITOR DEBUFF (-40% DEF): {traitorSec.toFixed(0)}s
              </div>
            )}
          </div>

          {/* Top-Center: Error Banner & Event Toasts */}
          <div className="hidden md:flex flex-col items-center gap-1.5 max-w-md">
            {errorBanner && (
              <div className="pointer-events-auto animate-toast-in px-4 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/60 text-rose-200 text-xs font-bold flex items-center gap-2">
                {errorBanner}
                <button onClick={onClearError} className="hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {toasts.slice(0, 4).map((t) => (
              <div
                key={t.id}
                className={`animate-toast-in px-3.5 py-1.5 rounded-full backdrop-blur-md border text-xs font-semibold shadow-lg ${
                  t.tone === 'nuke'
                    ? 'bg-rose-950/90 border-rose-500/60 text-rose-200'
                    : t.tone === 'kill'
                    ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
                    : t.tone === 'diplomacy'
                    ? 'bg-amber-950/90 border-amber-500/50 text-amber-200'
                    : 'bg-[#0b1120]/85 border-slate-800 text-slate-200'
                }`}
              >
                {t.message}
              </div>
            ))}
          </div>

          {/* Top-Right: Live SOL Bounty Leaderboard */}
          <div className="w-56 rounded-2xl bg-[#0b1120]/90 backdrop-blur-md border border-slate-800 p-3.5 shadow-2xl">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-400 mb-2">
              <Trophy className="w-3.5 h-3.5" /> SOL Bounties
            </div>
            <div className="space-y-1">
              {leaderboard.map((n, idx) => (
                <button
                  key={n.id}
                  onClick={() => n.index !== myNation?.index && setSelectedNation(n)}
                  className="pointer-events-auto w-full flex items-center justify-between text-xs hover:bg-slate-800/60 px-1.5 py-0.5 rounded transition"
                >
                  <span className="truncate max-w-[125px] flex items-center gap-1.5 text-slate-200">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: n.color }}
                    />
                    {idx + 1}. {n.name}
                  </span>
                  <span className="font-mono font-bold text-emerald-400">
                    {(n.lamports / 1_000_000_000).toFixed(2)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Center-Right: Diplomacy Context Panel (when an enemy/ally nation is clicked) */}
        {liveSelectedNation && myNation && liveSelectedNation.index !== myNation.index && (
          <div className="pointer-events-auto self-end my-auto animate-modal-pop w-64 rounded-2xl bg-[#0b1120]/95 backdrop-blur-md border border-slate-700 p-4 shadow-2xl">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: liveSelectedNation.color }}
                />
                <span className="text-sm font-black text-white truncate max-w-[155px]">
                  {liveSelectedNation.name}
                </span>
              </div>
              <button
                onClick={() => setSelectedNation(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs font-mono text-slate-400 space-y-1 mb-3">
              <div>
                Troops: <span className="text-white">{(liveSelectedNation.troops / 1000).toFixed(1)}k</span> • Tiles:{' '}
                <span className="text-white">{liveSelectedNation.tileCount}</span>
              </div>
              <div>
                Bounty:{' '}
                <span className="text-emerald-400 font-bold">
                  {(liveSelectedNation.lamports / 1_000_000_000).toFixed(4)}{' '}
                  {isPractice ? 'vSOL' : 'SOL'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {isAlliedWithSelected ? (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() =>
                        socket.emit('conquest:donate', {
                          targetNationIndex: liveSelectedNation.index,
                          kind: 'troops',
                        })
                      }
                      className="py-2 rounded-lg text-[11px] font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 transition"
                    >
                      Send 20% Troops
                    </button>
                    <button
                      onClick={() =>
                        socket.emit('conquest:donate', {
                          targetNationIndex: liveSelectedNation.index,
                          kind: 'gold',
                        })
                      }
                      className="py-2 rounded-lg text-[11px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 transition"
                    >
                      Send Gold
                    </button>
                  </div>
                  <button
                    onClick={() =>
                      socket.emit('conquest:alliance:betray', {
                        targetNationIndex: liveSelectedNation.index,
                      })
                    }
                    className="w-full py-2 rounded-lg text-xs font-black bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/50 flex items-center justify-center gap-1.5 transition"
                  >
                    <Skull className="w-3.5 h-3.5" /> BETRAY (-40% DEF 30s)
                  </button>
                </>
              ) : (
                <button
                  onClick={() =>
                    socket.emit('conquest:alliance:propose', {
                      targetNationIndex: liveSelectedNation.index,
                    })
                  }
                  className="w-full py-2 rounded-lg text-xs font-black bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/50 flex items-center justify-center gap-1.5 transition"
                >
                  <Handshake className="w-3.5 h-3.5" />
                  {hasIncomingRequest ? 'ACCEPT ALLIANCE' : 'PROPOSE ALLIANCE'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom Row: Attack Slider + Build/Nuke Toolbar + Cash Out & Leave Button */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          {/* Bottom-Left: Attack Ratio Slider & Build/Nuke Bar */}
          <div className="pointer-events-auto flex flex-col gap-2 max-w-full">
            {/* Attack Ratio Slider */}
            <div className="rounded-xl bg-[#0b1120]/90 backdrop-blur-md border border-slate-800 px-3.5 py-2 flex items-center gap-3 w-fit">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Swords className="w-3.5 h-3.5 text-rose-400" /> Attack Ratio
              </span>
              <input
                type="range"
                min={10}
                max={95}
                step={5}
                value={Math.round(attackRatio * 100)}
                onChange={(e) => setAttackRatio(Number(e.target.value) / 100)}
                className="w-28 accent-emerald-400"
              />
              <span className="text-xs font-mono font-black text-emerald-400 w-9">
                {Math.round(attackRatio * 100)}%
              </span>
              <span className="hidden sm:inline text-[10px] text-slate-500">
                Drag/WASD: Pan • Scroll: Zoom • Right-Click: Diplomacy
              </span>
            </div>

            {/* Tactical Tool Toolbar */}
            <div className="rounded-2xl bg-[#0b1120]/90 backdrop-blur-md border border-slate-800 p-1.5 flex items-center gap-1 overflow-x-auto shadow-2xl">
              <button
                onClick={() => setTool({ kind: 'attack' })}
                className={`px-2.5 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition ${
                  tool.kind === 'attack'
                    ? 'bg-rose-500/25 text-rose-200 border border-rose-400/60'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" /> Expand / Attack
              </button>

              {(['city', 'port', 'factory', 'defense', 'silo', 'sam'] as BuildingType[]).map(
                (bType) => {
                  const cfg = BUILDING_CONFIGS[bType];
                  const active = tool.kind === 'build' && tool.building === bType;
                  const Icon =
                    bType === 'city'
                      ? Building2
                      : bType === 'port'
                      ? Anchor
                      : bType === 'factory'
                      ? Factory
                      : bType === 'defense' || bType === 'sam'
                      ? Shield
                      : Radiation;
                  return (
                    <button
                      key={bType}
                      title={cfg.description}
                      onClick={() => setTool({ kind: 'build', building: bType })}
                      className={`px-2.5 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1 shrink-0 transition ${
                        active
                          ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/60'
                          : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{cfg.label}</span>
                      <span className="text-[10px] font-mono text-amber-300">{cfg.cost}g</span>
                    </button>
                  );
                }
              )}

              {(['atom', 'hydrogen'] as NukeType[]).map((nType) => {
                const cfg = NUKE_CONFIGS[nType];
                const active = tool.kind === 'nuke' && tool.nuke === nType;
                return (
                  <button
                    key={nType}
                    title={`Requires Missile Silo. Blast radius ${cfg.radius} tiles.`}
                    onClick={() => setTool({ kind: 'nuke', nuke: nType })}
                    className={`px-2.5 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1 shrink-0 transition ${
                      active
                        ? 'bg-amber-500/30 text-amber-200 border border-amber-400/70'
                        : 'text-amber-300/80 hover:bg-slate-800'
                    }`}
                  >
                    <Radiation className="w-3.5 h-3.5" />
                    <span>{nType === 'atom' ? 'Atom' : 'H-Bomb'}</span>
                    <span className="text-[10px] font-mono">{cfg.cost}g</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom-Right: Anytime Cash Out & Leave (AI Bot Takeover) */}
          <button
            disabled={!canCashOut || cashingOut}
            onClick={handleCashOutClick}
            className={`pointer-events-auto px-5 py-3.5 rounded-2xl border font-black text-xs sm:text-sm tracking-wide shadow-2xl flex items-center gap-2.5 transition-all active:scale-95 ${
              !canCashOut || cashingOut
                ? 'bg-[#0b1120]/80 border-slate-700 text-slate-500 cursor-not-allowed'
                : 'bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 border-emerald-400/70 text-emerald-300 hover:from-emerald-500/35 hover:to-cyan-500/35'
            }`}
          >
            <LogOut className="w-4 h-4" />
            <div className="text-left">
              <div>
                {cashingOut
                  ? 'SETTLING ON SOLANA...'
                  : underAttackSec > 0 && !isPractice
                  ? `COMBAT LOCK (${underAttackSec.toFixed(1)}s)`
                  : !isPractice && mySol <= 0
                  ? 'ANNEX A NATION TO CASH OUT'
                  : isPractice
                  ? 'EXIT SANDBOX (BOT TAKEOVER)'
                  : `CASH OUT ${mySol.toFixed(3)} SOL & LEAVE`}
              </div>
              <div className="text-[10px] font-normal text-slate-400">
                AI Bot seamlessly takes over your empire
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
