'use client';

import React from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { FreeTicketStatus } from '@shared/types';
import {
  CONQUEST_LOBBIES,
  ConquestLobbyId,
  ConquestLobbyStats,
} from '@shared/conquestTypes';
import { EscrowPublicInfo } from '@/lib/solanaDeposit';
import {
  Coins,
  Flame,
  Gamepad2,
  Globe2,
  ShieldAlert,
  Swords,
  Ticket,
  Users,
} from 'lucide-react';

const NATION_COLOR_CHOICES = [
  '#10b981',
  '#06b6d4',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#ef4444',
];

interface ConquestLobbyProps {
  lobbies: ConquestLobbyStats[];
  escrowInfo: EscrowPublicInfo | null;
  freeTicketStatus: FreeTicketStatus | null;
  selectedLobby: ConquestLobbyId;
  onSelectLobby: (id: ConquestLobbyId) => void;
  nationName: string;
  onChangeNationName: (name: string) => void;
  nationColor: string;
  onSelectColor: (color: string) => void;
  onJoinConquest: () => Promise<void>;
  onClaimFreeConquest: () => Promise<void>;
  isJoining: boolean;
  errorMsg: string | null;
}

export function ConquestLobby({
  lobbies,
  escrowInfo,
  freeTicketStatus,
  selectedLobby,
  onSelectLobby,
  nationName,
  onChangeNationName,
  nationColor,
  onSelectColor,
  onJoinConquest,
  onClaimFreeConquest,
  isJoining,
  errorMsg,
}: ConquestLobbyProps) {
  const { connected } = useWallet();
  const activeTier = CONQUEST_LOBBIES[selectedLobby];
  const isPractice = Boolean(activeTier.isPractice);

  const canJoin = isPractice
    ? Boolean(escrowInfo) && !isJoining
    : connected && !isJoining && Boolean(escrowInfo?.configured);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-fade-up">
      {/* Left: Conquest Room Selector */}
      <div className="lg:col-span-7 space-y-6">
        <div className="rounded-2xl border border-slate-800 bg-[#0e131f]/95 p-6 shadow-2xl">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-[10px] font-black uppercase tracking-wider text-purple-300 mb-2">
                <Globe2 className="w-3 h-3" /> NEW ADDON • SOLFRONT CONQUEST
              </div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
                Conquer Territory. Annex <span className="text-emerald-400">SOL</span>.
              </h1>
              <p className="text-sm text-slate-400 mt-1">
                Real-time grand strategy inspired by OpenFront: build Cities, Ports, Defense Posts &amp; Silos, forge Alliances, and cash out anytime with seamless AI Bot takeover.
              </p>
            </div>
          </div>

          {/* Conquest Lobby Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
            {(Object.keys(CONQUEST_LOBBIES) as ConquestLobbyId[]).map((id) => {
              const tier = CONQUEST_LOBBIES[id];
              const stats = lobbies.find((l) => l.id === id);
              const isSelected = selectedLobby === id;
              return (
                <button
                  key={id}
                  onClick={() => onSelectLobby(id)}
                  className={`text-left p-4 rounded-xl border transition-all duration-150 hover:-translate-y-0.5 ${
                    isSelected
                      ? tier.isPractice
                        ? 'border-sky-400 bg-sky-500/10 shadow-lg shadow-sky-500/10'
                        : 'border-emerald-400 bg-emerald-500/10 shadow-lg shadow-emerald-500/10'
                      : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {tier.name}
                    </span>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: tier.accentColor }}
                    />
                  </div>
                  <div className="text-2xl font-black text-white font-mono">
                    {tier.isPractice ? (
                      <span className="text-sky-400">FREE</span>
                    ) : (
                      <>
                        {tier.buyInSol} <span className="text-sm text-emerald-400">SOL</span>
                      </>
                    )}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3 text-cyan-400" />
                      {stats?.nationCount ?? tier.maxBots} nations
                    </span>
                    <span className="font-mono text-emerald-400">
                      {tier.isPractice
                        ? 'AI Bots'
                        : `${(stats?.totalPotSol ?? 0).toFixed(2)} SOL`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Nation Name & Flag Color */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                Nation Name
              </label>
              <input
                type="text"
                maxLength={18}
                value={nationName}
                onChange={(e) => onChangeNationName(e.target.value)}
                placeholder="Enter empire name..."
                className="w-full px-4 py-3 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm font-semibold text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                Territory Color
              </label>
              <div className="flex items-center gap-2.5 py-1.5">
                {NATION_COLOR_CHOICES.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => onSelectColor(color)}
                    className={`w-9 h-9 rounded-xl border-2 transition-transform ${
                      nationColor === color
                        ? 'scale-110 ring-2 ring-white/80 border-white'
                        : 'opacity-70 hover:opacity-100 border-transparent'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>
          </div>

          {!isPractice && escrowInfo && !escrowInfo.configured && (
            <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Server Escrow Vault is not configured yet.</span>
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* Join CTA */}
          <button
            onClick={onJoinConquest}
            disabled={!canJoin}
            className={`cta-sheen w-full py-4 rounded-xl font-black text-base tracking-wide text-slate-950 shadow-xl hover:opacity-95 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 ${
              isPractice
                ? 'bg-gradient-to-r from-sky-400 via-cyan-300 to-sky-400 shadow-sky-500/20'
                : 'bg-gradient-to-r from-emerald-400 via-cyan-400 to-emerald-400 shadow-emerald-500/20'
            }`}
          >
            {isPractice ? <Gamepad2 className="w-5 h-5" /> : <Flame className="w-5 h-5" />}
            {isPractice
              ? isJoining
                ? 'DEPLOYING EMPIRE...'
                : 'PLAY FREE PRACTICE CONQUEST'
              : !connected
              ? 'CONNECT SOLANA WALLET TO DEPLOY'
              : isJoining
              ? 'SIGNING & VERIFYING ON SOLANA...'
              : `DEPOSIT ${activeTier.buyInSol} SOL & DEPLOY EMPIRE`}
          </button>

          {/* Duplicate Daily Free Entry for Micro Conquest */}
          {selectedLobby === 'front-micro' && (
            <div className="animate-fade-up mt-3 p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-sky-400" />
                  <span className="text-xs font-black uppercase tracking-wider text-sky-300">
                    Daily Free Conquest Ticket (1 / Day)
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  Slots: {freeTicketStatus?.activeFreePlayers ?? 0}/
                  {freeTicketStatus?.maxFreePlayers ?? 4}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mb-3">
                Deploy into <strong className="text-white">Micro Conquest with 0 SOL</strong> and annex paying empires to steal their real SOL! Conquerors who annex a Free Ticket nation earn{' '}
                <strong className="text-sky-300">+400 Gold &amp; +15k Bonus Troops</strong>.
              </p>
              <button
                onClick={onClaimFreeConquest}
                disabled={
                  !connected ||
                  isJoining ||
                  !escrowInfo?.configured ||
                  !freeTicketStatus?.eligible
                }
                className="w-full py-2.5 rounded-lg font-extrabold text-xs tracking-wide bg-sky-500/20 hover:bg-sky-500/30 active:scale-[0.99] text-sky-200 border border-sky-400/50 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
              >
                <Ticket className="w-4 h-4" />
                {!connected
                  ? 'CONNECT WALLET TO CLAIM DAILY FREE TICKET'
                  : freeTicketStatus && !freeTicketStatus.eligible
                  ? freeTicketStatus.reason || 'FREE CONQUEST TICKET USED TODAY (00:00 UTC)'
                  : 'CLAIM DAILY FREE CONQUEST ENTRY (0 SOL)'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: How SolFront Works */}
      <div className="lg:col-span-5 animate-fade-up-delay">
        <div className="rounded-2xl border border-slate-800 bg-[#0e131f]/95 p-6 shadow-2xl h-full space-y-4">
          <div className="flex items-center gap-2 text-lg font-bold text-white">
            <Swords className="w-5 h-5 text-emerald-400" />
            How SolFront Conquest Works
          </div>

          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="font-bold text-cyan-300 mb-1">1. Terrain &amp; Frontier Expansion</div>
              Click unclaimed or enemy territory to launch troops (controlled by your{' '}
              <strong>Attack Ratio Slider</strong>). <strong>Mountains (2.1×)</strong> and{' '}
              <strong>Highlands (1.45×)</strong> cost more troops to conquer. Keep population near{' '}
              <strong>~42%</strong> for peak regeneration speed!
            </div>

            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="font-bold text-amber-300 mb-1">2. Economy, Ports &amp; Nuclear Warfare</div>
              Build <strong>Cities</strong> (+12k cap), <strong>Ports</strong> (auto trade ships &amp; naval invasions across water), <strong>Factories</strong> (gold trains),{' '}
              <strong>Defense Posts</strong> (+60% defense), <strong>Missile Silos</strong> (Atom &amp; H-Bombs), and <strong>SAM Launchers</strong> (intercepts nukes).
            </div>

            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="font-bold text-emerald-300 mb-1">3. Full Annexation Bounties &amp; Bot Takeover</div>
              Annexing an entire empire transfers <strong>100% of their SOL bounty</strong> to your balance. Click <strong>Cash Out &amp; Leave</strong> anytime (when not under a 5s attack lock) — your SOL pays out instantly while an <strong>AI Bot</strong> takes over your empire!
            </div>

            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-emerald-400" /> Active Conquest Pot
              </span>
              <span className="font-mono font-bold text-emerald-400">
                {lobbies
                  .filter((l) => !l.isPractice)
                  .reduce((s, l) => s + l.totalPotSol, 0)
                  .toFixed(3)}{' '}
                SOL
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
