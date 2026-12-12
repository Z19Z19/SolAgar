'use client';

import React, { useState } from 'react';
import {
  BUILDING_CONFIGS,
  BuildingType,
  getEscalatedBuildingCost,
  NetNation,
  NetStructure,
  NUKE_CONFIGS,
  NukeType,
  TERRAIN_HIGHLANDS,
  TERRAIN_MOUNTAINS,
  TERRAIN_PLAINS,
} from '@shared/conquestTypes';
import {
  Anchor,
  Building2,
  Coins,
  Factory,
  Handshake,
  Radiation,
  Shield,
  Skull,
  Swords,
  Users,
  X,
} from 'lucide-react';

export interface RadialTarget {
  screenX: number;
  screenY: number;
  tileX: number;
  tileY: number;
  ownerIndex: number;
  terrain: number;
  isCoastal: boolean;
}

interface RadialMenuProps {
  target: RadialTarget;
  myNation: NetNation | null;
  targetNation: NetNation | null;
  structures: NetStructure[];
  attackRatio: number;
  isPractice: boolean;
  onClose: () => void;
  onAttack: (x: number, y: number) => void;
  onBuild: (type: BuildingType, x: number, y: number) => void;
  onNuke: (type: NukeType, x: number, y: number) => void;
  onProposeAlliance: (targetIndex: number) => void;
  onBetrayAlliance: (targetIndex: number) => void;
  onDonate: (targetIndex: number, kind: 'troops' | 'gold') => void;
}

interface WheelAction {
  id: string;
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  tone: 'emerald' | 'rose' | 'cyan' | 'amber' | 'slate';
  disabled?: boolean;
  onClick: () => void;
}

export function RadialMenu({
  target,
  myNation,
  targetNation,
  structures,
  attackRatio,
  isPractice,
  onClose,
  onAttack,
  onBuild,
  onNuke,
  onProposeAlliance,
  onBetrayAlliance,
  onDonate,
}: RadialMenuProps) {
  const [subMenu, setSubMenu] = useState<'root' | 'build' | 'nuke'>('root');

  if (!myNation) return null;

  const isMyLand = target.ownerIndex === myNation.index;
  const isUnclaimed = target.ownerIndex === 0;
  const isEnemy = !isMyLand && !isUnclaimed && targetNation !== null;
  const isAllied = Boolean(
    isEnemy && targetNation && myNation.allies.includes(targetNation.index)
  );
  const hasIncomingRequest = Boolean(
    isEnemy && targetNation && myNation.incomingAllianceRequests.includes(targetNation.index)
  );

  const ownedBuildingCount = (type: BuildingType) =>
    structures.filter((s) => s.ownerIndex === myNation.index && s.type === type).length;

  const hasSilo = ownedBuildingCount('silo') > 0;

  const terrainLabel =
    target.terrain === TERRAIN_MOUNTAINS
      ? 'Mountains (2.1×)'
      : target.terrain === TERRAIN_HIGHLANDS
      ? 'Highlands (1.45×)'
      : target.terrain === TERRAIN_PLAINS
      ? 'Plains (1.0×)'
      : 'Land';

  // Build list of radial wheel buttons based on context
  let actions: WheelAction[] = [];

  if (subMenu === 'build' || isMyLand) {
    const types: BuildingType[] = ['city', 'port', 'factory', 'defense', 'silo', 'sam'];
    actions = types.map((bType) => {
      const cfg = BUILDING_CONFIGS[bType];
      const cost = getEscalatedBuildingCost(bType, ownedBuildingCount(bType));
      const needsCoastFail = Boolean(cfg.requiresCoast && !target.isCoastal);
      const canAfford = myNation.gold >= cost && !needsCoastFail;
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

      return {
        id: bType,
        label: cfg.label,
        sublabel: needsCoastFail ? 'Coast only' : `${cost}g`,
        icon: <Icon className="w-5 h-5" />,
        tone: canAfford ? 'cyan' : 'slate',
        disabled: !canAfford,
        onClick: () => {
          onBuild(bType, target.tileX, target.tileY);
          onClose();
        },
      };
    });
  } else if (subMenu === 'nuke') {
    actions = (['atom', 'hydrogen'] as NukeType[]).map((nType) => {
      const cfg = NUKE_CONFIGS[nType];
      const canLaunch = hasSilo && myNation.gold >= cfg.cost;
      return {
        id: nType,
        label: nType === 'atom' ? 'Atom Bomb' : 'H-Bomb',
        sublabel: !hasSilo ? 'Need Silo' : `${cfg.cost}g`,
        icon: <Radiation className="w-5 h-5" />,
        tone: canLaunch ? 'amber' : 'slate',
        disabled: !canLaunch,
        onClick: () => {
          onNuke(nType, target.tileX, target.tileY);
          onClose();
        },
      };
    });
    actions.push({
      id: 'back',
      label: 'Back',
      icon: <X className="w-5 h-5" />,
      tone: 'slate',
      onClick: () => setSubMenu('root'),
    });
  } else if (isAllied && targetNation) {
    // Allied radial wheel: Send Money, Send Manpower, Betray!
    actions = [
      {
        id: 'send-manpower',
        label: 'Send Manpower',
        sublabel: '25% Troops',
        icon: <Users className="w-5 h-5" />,
        tone: 'cyan',
        onClick: () => {
          onDonate(targetNation.index, 'troops');
          onClose();
        },
      },
      {
        id: 'send-money',
        label: 'Send Money',
        sublabel: '25% Gold',
        icon: <Coins className="w-5 h-5" />,
        tone: 'amber',
        onClick: () => {
          onDonate(targetNation.index, 'gold');
          onClose();
        },
      },
      {
        id: 'betray',
        label: 'Betray',
        sublabel: '-40% Def 30s',
        icon: <Skull className="w-5 h-5" />,
        tone: 'rose',
        onClick: () => {
          onBetrayAlliance(targetNation.index);
          onClose();
        },
      },
    ];
  } else if (isEnemy && targetNation) {
    // Enemy radial wheel: Attack, Ally/Befriend, Nuke
    actions = [
      {
        id: 'attack',
        label: 'Attack',
        sublabel: `${Math.round(attackRatio * 100)}% Troops`,
        icon: <Swords className="w-5 h-5" />,
        tone: 'rose',
        onClick: () => {
          onAttack(target.tileX, target.tileY);
          onClose();
        },
      },
      {
        id: 'nuke-menu',
        label: 'Nuke',
        sublabel: hasSilo ? 'Launch Strike' : 'Need Silo',
        icon: <Radiation className="w-5 h-5" />,
        tone: hasSilo ? 'amber' : 'slate',
        disabled: !hasSilo,
        onClick: () => setSubMenu('nuke'),
      },
      {
        id: 'ally',
        label: hasIncomingRequest ? 'Accept Ally' : 'Ally',
        sublabel: 'Befriend',
        icon: <Handshake className="w-5 h-5" />,
        tone: 'emerald',
        onClick: () => {
          onProposeAlliance(targetNation.index);
          onClose();
        },
      },
    ];
  } else {
    // Unclaimed land radial wheel: Expand/Attack
    actions = [
      {
        id: 'expand',
        label: 'Attack / Expand',
        sublabel: `${Math.round(attackRatio * 100)}% Troops`,
        icon: <Swords className="w-5 h-5" />,
        tone: 'emerald',
        onClick: () => {
          onAttack(target.tileX, target.tileY);
          onClose();
        },
      },
      {
        id: 'cancel',
        label: 'Close',
        icon: <X className="w-5 h-5" />,
        tone: 'slate',
        onClick: onClose,
      },
    ];
  }

  // Auto-scale radial wheel slightly tighter on narrow mobile screens so it never clips
  const isCompactScreen = typeof window !== 'undefined' && window.innerWidth < 520;
  const radius = isCompactScreen
    ? actions.length >= 5
      ? 86
      : 74
    : actions.length >= 5
    ? 104
    : 88;
  const pad = radius + 48;
  const cx =
    typeof window !== 'undefined'
      ? Math.max(pad, Math.min(window.innerWidth - pad, target.screenX))
      : target.screenX;
  const cy =
    typeof window !== 'undefined'
      ? Math.max(pad, Math.min(window.innerHeight - pad, target.screenY))
      : target.screenY;

  const toneClasses: Record<WheelAction['tone'], string> = {
    emerald:
      'bg-emerald-950/95 border-emerald-400/80 text-emerald-200 hover:bg-emerald-900 shadow-emerald-500/20',
    rose: 'bg-rose-950/95 border-rose-400/80 text-rose-200 hover:bg-rose-900 shadow-rose-500/20',
    cyan: 'bg-sky-950/95 border-cyan-400/80 text-cyan-100 hover:bg-sky-900 shadow-cyan-500/20',
    amber:
      'bg-amber-950/95 border-amber-400/80 text-amber-200 hover:bg-amber-900 shadow-amber-500/20',
    slate: 'bg-slate-900/95 border-slate-600/80 text-slate-300 hover:bg-slate-800',
  };

  return (
    <div
      className="fixed inset-0 z-40"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {/* Radial Container */}
      <div
        className="fixed pointer-events-none"
        style={{ left: cx, top: cy }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Outer Connecting Ring */}
        <div
          className="animate-modal-pop absolute rounded-full border-2 border-slate-500/40 bg-slate-950/60"
          style={{
            width: radius * 2 + 16,
            height: radius * 2 + 16,
            left: -(radius + 8),
            top: -(radius + 8),
          }}
        />

        {/* Center Info Hub */}
        <button
          type="button"
          onClick={onClose}
          title="Close menu"
          className="pointer-events-auto animate-modal-pop absolute -translate-x-1/2 -translate-y-1/2 w-24 h-24 rounded-full bg-[#0b1120]/95 border-2 border-slate-600 shadow-2xl flex flex-col items-center justify-center px-2 text-center hover:border-slate-400 transition"
        >
          <span className="text-[11px] font-black text-white leading-tight truncate max-w-[82px]">
            {isMyLand
              ? 'Build Menu'
              : targetNation
              ? targetNation.name
              : 'Unclaimed'}
          </span>
          {targetNation && !isMyLand ? (
            <span className="text-[10px] font-mono font-bold text-emerald-400 mt-0.5">
              {(targetNation.lamports / 1_000_000_000).toFixed(3)}{' '}
              {isPractice ? 'vSOL' : 'SOL'}
            </span>
          ) : (
            <span className="text-[9px] text-slate-400 mt-0.5 leading-tight">
              {terrainLabel}
            </span>
          )}
          <span className="text-[9px] text-slate-500 mt-1">Click to close</span>
        </button>

        {/* Circular Radial Action Nodes */}
        {actions.map((act, idx) => {
          const angle = -Math.PI / 2 + (idx * Math.PI * 2) / actions.length;
          const bx = Math.cos(angle) * radius;
          const by = Math.sin(angle) * radius;

          return (
            <button
              key={act.id}
              type="button"
              disabled={act.disabled}
              onClick={act.onClick}
              style={{ left: bx, top: by }}
              className={`pointer-events-auto animate-modal-pop absolute -translate-x-1/2 -translate-y-1/2 w-[84px] h-[84px] rounded-full border-2 shadow-xl flex flex-col items-center justify-center px-1.5 text-center transition-transform duration-150 hover:scale-110 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100 ${
                toneClasses[act.tone]
              }`}
            >
              {act.icon}
              <span className="text-[11px] font-black leading-tight mt-1">
                {act.label}
              </span>
              {act.sublabel && (
                <span className="text-[9px] font-mono opacity-85 leading-tight mt-0.5">
                  {act.sublabel}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
