'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import {
  BuildingType,
  ConquestEventToast,
  ConquestMapInit,
  ConquestStateSnapshot,
  NukeType,
} from '@shared/conquestTypes';
import { ConquestCanvas, ConquestCanvasHandle } from './ConquestCanvas';
import { RadialMenu, RadialTarget } from './RadialMenu';
import {
  AlertTriangle,
  Coins,
  Crosshair,
  Hammer,
  LogOut,
  Minus,
  Plus,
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
  const canvasHandleRef = useRef<ConquestCanvasHandle | null>(null);
  const [attackRatio, setAttackRatio] = useState(0.5);
  const [troopRatio, setTroopRatio] = useState(0.8);
  const [radialTarget, setRadialTarget] = useState<RadialTarget | null>(null);
  const [cashingOut, setCashingOut] = useState(false);
  const [showMobileBoard, setShowMobileBoard] = useState(false);

  // Close radial menu on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRadialTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const myNation = useMemo(() => {
    if (!hudSnapshot) return null;
    return hudSnapshot.nations.find((n) => n.index === hudSnapshot.myNationIndex) ?? null;
  }, [hudSnapshot]);

  const radialTargetNation = useMemo(() => {
    if (!radialTarget || !hudSnapshot || radialTarget.ownerIndex === 0) return null;
    return hudSnapshot.nations.find((n) => n.index === radialTarget.ownerIndex) ?? null;
  }, [radialTarget, hudSnapshot]);

  const leaderboard = useMemo(() => {
    if (!hudSnapshot) return [];
    return [...hudSnapshot.nations]
      .filter((n) => n.alive)
      .sort((a, b) => b.lamports - a.lamports || b.tileCount - a.tileCount)
      .slice(0, 7);
  }, [hudSnapshot]);

  const isPractice = mapInit.isPractice;
  const now = hudSnapshot?.serverTime ?? Date.now();
  const underAttackSec =
    myNation && myNation.underAttackUntil > now ? (myNation.underAttackUntil - now) / 1000 : 0;
  const traitorSec =
    myNation && myNation.traitorUntil > now ? (myNation.traitorUntil - now) / 1000 : 0;

  const mySol = myNation ? myNation.lamports / 1_000_000_000 : 0;
  const canCashOut = isPractice || (mySol > 0 && underAttackSec <= 0);
  const totalPop = myNation ? myNation.troops + myNation.workers : 0;
  const popPct =
    myNation && myNation.maxPop > 0 ? Math.min(100, Math.round((totalPop / myNation.maxPop) * 100)) : 0;
  const landPct =
    myNation && mapInit.totalLandTiles > 0
      ? ((myNation.tileCount / mapInit.totalLandTiles) * 100).toFixed(1)
      : '0.0';

  const handleTroopRatioChange = (newRatio: number) => {
    setTroopRatio(newRatio);
    socket.emit('conquest:set_troop_ratio', { ratio: newRatio });
  };

  const handleCashOutClick = () => {
    if (!canCashOut || cashingOut) return;
    setCashingOut(true);
    socket.emit('conquest:cashout');
  };

  const handleCenterOnMe = () => {
    if (myNation && canvasHandleRef.current) {
      canvasHandleRef.current.centerOnTile(myNation.centroidX, myNation.centroidY, 1.75);
    }
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#040d18]">
      <ConquestCanvas
        ref={canvasHandleRef}
        mapInit={mapInit}
        stateRef={stateRef}
        onOpenRadial={(t) => {
          onClearError();
          setRadialTarget(t);
        }}
        onQuickAttack={(tx, ty) => {
          onClearError();
          socket.emit('conquest:attack', { x: tx, y: ty, ratio: attackRatio });
        }}
      />

      {/* Circular Radial Context Menu on Click */}
      {radialTarget && (
        <RadialMenu
          target={radialTarget}
          myNation={myNation}
          targetNation={radialTargetNation}
          structures={hudSnapshot?.structures ?? []}
          attackRatio={attackRatio}
          isPractice={isPractice}
          onClose={() => setRadialTarget(null)}
          onAttack={(x, y) => socket.emit('conquest:attack', { x, y, ratio: attackRatio })}
          onBuild={(type: BuildingType, x, y) => socket.emit('conquest:build', { type, x, y })}
          onNuke={(type: NukeType, x, y) => socket.emit('conquest:nuke', { type, x, y })}
          onProposeAlliance={(targetNationIndex) =>
            socket.emit('conquest:alliance:propose', { targetNationIndex })
          }
          onBetrayAlliance={(targetNationIndex) =>
            socket.emit('conquest:alliance:betray', { targetNationIndex })
          }
          onDonate={(targetNationIndex, kind) =>
            socket.emit('conquest:donate', { targetNationIndex, kind })
          }
        />
      )}

      {/* Clean, High-Readability Tactical HUD (zero backdrop-blur for 2x battery/mobile FPS) */}
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5">
        {/* Top Row: Clean Empire Header + Toasts + Leaderboard */}
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          {/* Top-Left: Spacious Empire Stat Card */}
          <div className="pointer-events-auto rounded-2xl bg-[#090f1d]/94 border border-slate-700/80 px-3.5 py-2.5 sm:px-5 sm:py-3.5 shadow-2xl min-w-[210px] sm:min-w-[310px]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full ring-2 ring-white/50"
                  style={{ backgroundColor: myNation?.color ?? '#10b981' }}
                />
                <span className="text-sm sm:text-base font-black text-white tracking-tight truncate max-w-[125px] sm:max-w-[165px]">
                  {myNation?.name ?? 'Deploying...'}
                </span>
              </div>
              <span className="text-[10px] sm:text-xs font-mono font-bold text-slate-300 bg-slate-800/90 px-2 py-0.5 rounded-lg border border-slate-700">
                {landPct}%
              </span>
            </div>

            {/* Live SOL Bounty + Gold */}
            <div className="mt-1.5 sm:mt-2.5 flex items-baseline justify-between gap-3">
              <div className="text-lg sm:text-2xl font-black font-mono text-emerald-400 flex items-center gap-1">
                <Coins className="w-4 h-4 sm:w-5 sm:h-5" />
                {mySol.toFixed(3)}{' '}
                <span className="text-[10px] sm:text-xs text-emerald-300">
                  {isPractice ? 'vSOL' : 'SOL'}
                </span>
              </div>
              <div className="text-sm sm:text-base font-mono font-black text-amber-300">
                {myNation ? myNation.gold.toLocaleString() : '0'}
                <span className="text-[10px] sm:text-xs font-bold text-amber-400/80 ml-0.5">g</span>
              </div>
            </div>

            {/* Troops & Workers Bar with 42% Peak Growth Marker */}
            <div className="mt-2 sm:mt-3">
              <div className="flex items-center justify-between text-[10px] sm:text-xs font-mono mb-1">
                <span className="text-cyan-300 font-bold flex items-center gap-1">
                  <Swords className="w-3 h-3" />
                  {myNation ? `${(myNation.troops / 1000).toFixed(1)}k` : '0'}
                </span>
                <span className="text-amber-300 font-bold flex items-center gap-1">
                  <Hammer className="w-3 h-3" />
                  {myNation ? `${(myNation.workers / 1000).toFixed(1)}k` : '0'}
                </span>
                <span className="text-slate-400">
                  / {myNation ? `${(myNation.maxPop / 1000).toFixed(0)}k` : '0'}
                </span>
              </div>
              <div className="relative h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-amber-300 transition-all duration-150"
                  style={{ width: `${popPct}%` }}
                />
                <div
                  title="Peak population growth (~42%)"
                  className="absolute top-0 bottom-0 w-0.5 bg-white/90"
                  style={{ left: '42%' }}
                />
              </div>
            </div>

            {traitorSec > 0 && (
              <div className="mt-2 px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/40 text-[10px] sm:text-xs font-black text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                TRAITOR (-40% DEF): {traitorSec.toFixed(0)}s
              </div>
            )}
          </div>

          {/* Top-Center: Error Banner & Clean Event Toasts */}
          <div className="hidden lg:flex flex-col items-center gap-2 max-w-lg">
            {errorBanner && (
              <div className="pointer-events-auto animate-toast-in px-4 py-2 rounded-xl bg-rose-950/95 border border-rose-400/70 text-rose-100 text-xs font-bold flex items-center gap-2 shadow-xl">
                {errorBanner}
                <button onClick={onClearError} className="hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {toasts.slice(0, 3).map((t) => (
              <div
                key={t.id}
                className={`animate-toast-in px-4 py-2 rounded-xl border text-xs font-bold shadow-xl ${
                  t.tone === 'nuke'
                    ? 'bg-rose-950/94 border-rose-500/60 text-rose-100'
                    : t.tone === 'kill'
                    ? 'bg-emerald-950/94 border-emerald-500/50 text-emerald-100'
                    : t.tone === 'diplomacy'
                    ? 'bg-amber-950/94 border-amber-500/50 text-amber-100'
                    : 'bg-[#090f1d]/94 border-slate-700 text-slate-100'
                }`}
              >
                {t.message}
              </div>
            ))}
          </div>

          {/* Top-Right: Collapsible on Mobile, Always Visible on Desktop */}
          <div className="flex flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={() => setShowMobileBoard((v) => !v)}
              className="pointer-events-auto sm:hidden px-3 py-2 rounded-xl bg-[#090f1d]/94 border border-slate-700 text-xs font-bold text-amber-400 flex items-center gap-1.5 shadow-lg"
            >
              <Trophy className="w-3.5 h-3.5" />
              {showMobileBoard ? 'Hide' : 'Top'}
            </button>

            <div
              className={`${
                showMobileBoard ? 'block' : 'hidden sm:block'
              } w-52 sm:w-64 rounded-2xl bg-[#090f1d]/94 border border-slate-700/80 p-3 sm:p-4 shadow-2xl`}
            >
              <div className="flex items-center justify-between text-xs font-black uppercase tracking-wider text-amber-400 mb-2">
                <span className="flex items-center gap-1.5">
                  <Trophy className="w-4 h-4" /> Top Empires
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {isPractice ? 'vSOL' : 'SOL'}
                </span>
              </div>
              <div className="space-y-1.5">
                {leaderboard.map((n, idx) => {
                  const isMe = n.index === myNation?.index;
                  return (
                    <button
                      key={n.id}
                      onClick={() =>
                        canvasHandleRef.current?.centerOnTile(n.centroidX, n.centroidY)
                      }
                      title="Click to jump camera to empire"
                      className={`pointer-events-auto w-full flex items-center justify-between text-xs px-2 py-1 rounded-lg transition ${
                        isMe
                          ? 'bg-emerald-500/15 border border-emerald-500/30 text-white font-bold'
                          : 'hover:bg-slate-800/70 text-slate-200'
                      }`}
                    >
                      <span className="truncate max-w-[130px] flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: n.color }}
                        />
                        {idx + 1}. {n.name}
                      </span>
                      <span className="font-mono font-bold text-emerald-400">
                        {(n.lamports / 1_000_000_000).toFixed(2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Row: Clean Sliders + Map Controls + Cash Out & Leave */}
        <div className="flex flex-wrap items-end justify-between gap-2 sm:gap-4">
          {/* Bottom-Left: Attack Ratio & Troops/Workers Sliders */}
          <div className="pointer-events-auto rounded-2xl bg-[#090f1d]/94 border border-slate-700/80 px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-2xl flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4">
            <div className="flex items-center gap-2">
              <Swords className="w-4 h-4 text-rose-400 shrink-0" />
              <div>
                <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-bold text-slate-300 mb-0.5 gap-2">
                  <span>Attack</span>
                  <span className="font-mono text-emerald-400">
                    {Math.round(attackRatio * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={95}
                  step={5}
                  value={Math.round(attackRatio * 100)}
                  onChange={(e) => setAttackRatio(Number(e.target.value) / 100)}
                  className="w-28 sm:w-32 accent-emerald-400"
                />
              </div>
            </div>

            <div className="hidden sm:block w-px h-8 bg-slate-700/80" />

            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400 shrink-0" />
              <div>
                <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-bold text-slate-300 mb-0.5 gap-2">
                  <span>Troops / Work</span>
                  <span className="font-mono text-cyan-300">
                    {Math.round(troopRatio * 100)}/{Math.round((1 - troopRatio) * 100)}
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={95}
                  step={5}
                  value={Math.round(troopRatio * 100)}
                  onChange={(e) => handleTroopRatioChange(Number(e.target.value) / 100)}
                  className="w-28 sm:w-32 accent-cyan-400"
                />
              </div>
            </div>

            <div className="hidden xl:block w-px h-8 bg-slate-700/80" />

            <div className="hidden xl:block text-[11px] text-slate-400 leading-snug">
              <div>
                <strong className="text-white">Tap / Click</strong> land for Radial Menu
              </div>
              <div>
                <strong className="text-cyan-300">Shift+Click</strong> quick expand •{' '}
                <strong className="text-slate-200">Drag / Pinch</strong> pan &amp; zoom
              </div>
            </div>
          </div>

          {/* Bottom-Right: Zoom Controls + Cash Out & Leave */}
          <div className="pointer-events-auto flex items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-0.5 sm:gap-1 rounded-xl bg-[#090f1d]/94 border border-slate-700/80 p-1 shadow-xl">
              <button
                type="button"
                title="Zoom In"
                onClick={() => canvasHandleRef.current?.zoomBy(1.25)}
                className="p-2 rounded-lg hover:bg-slate-800 text-slate-200 transition"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Zoom Out"
                onClick={() => canvasHandleRef.current?.zoomBy(0.8)}
                className="p-2 rounded-lg hover:bg-slate-800 text-slate-200 transition"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Center on My Empire"
                onClick={handleCenterOnMe}
                className="p-2 rounded-lg hover:bg-slate-800 text-cyan-300 transition"
              >
                <Crosshair className="w-4 h-4" />
              </button>
            </div>

            <button
              disabled={!canCashOut || cashingOut}
              onClick={handleCashOutClick}
              className={`px-3.5 sm:px-5 py-2.5 sm:py-3.5 rounded-2xl border-2 font-black text-xs sm:text-sm tracking-wide shadow-2xl flex items-center gap-2 transition-transform active:scale-95 ${
                !canCashOut || cashingOut
                  ? 'bg-[#090f1d]/85 border-slate-700 text-slate-500 cursor-not-allowed'
                  : 'bg-emerald-950/94 border-emerald-400 text-emerald-200 hover:bg-emerald-900 shadow-emerald-500/20'
              }`}
            >
              <LogOut className="w-4 h-4" />
              <div className="text-left">
                <div>
                  {cashingOut
                    ? 'SETTLING...'
                    : underAttackSec > 0 && !isPractice
                    ? `LOCK (${underAttackSec.toFixed(1)}s)`
                    : !isPractice && mySol <= 0
                    ? 'ANNEX TO EARN'
                    : isPractice
                    ? 'EXIT'
                    : `CASH OUT ${mySol.toFixed(3)}`}
                </div>
                <div className="hidden sm:block text-[10px] font-medium text-slate-400">
                  AI Bot takes over empire
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
