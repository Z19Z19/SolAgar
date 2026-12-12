'use client';

import React, { useEffect, useRef } from 'react';
import {
  BuildingType,
  ConquestMapInit,
  ConquestStateSnapshot,
  NetNation,
  NukeType,
  TERRAIN_HIGHLANDS,
  TERRAIN_MOUNTAINS,
  TERRAIN_PLAINS,
  TERRAIN_WATER,
} from '@shared/conquestTypes';

export type ConquestTool =
  | { kind: 'attack' }
  | { kind: 'build'; building: BuildingType }
  | { kind: 'nuke'; nuke: NukeType };

interface ConquestCanvasProps {
  mapInit: ConquestMapInit;
  stateRef: React.MutableRefObject<ConquestStateSnapshot | null>;
  tool: ConquestTool;
  onTileClick: (x: number, y: number, clickedOwnerIndex: number) => void;
  onSelectNation: (nation: NetNation | null) => void;
}

const TILE_PX = 16;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 16;
  const g = parseInt(clean.slice(2, 4), 16) || 185;
  const b = parseInt(clean.slice(4, 6), 16) || 129;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function ConquestCanvas({
  mapInit,
  stateRef,
  tool,
  onTileClick,
  onSelectNation,
}: ConquestCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef({
    x: (mapInit.width * TILE_PX) / 2,
    y: (mapInit.height * TILE_PX) / 2,
    zoom: 1.0,
    initialized: false,
  });
  const toolRef = useRef(tool);
  toolRef.current = tool;

  const onTileClickRef = useRef(onTileClick);
  onTileClickRef.current = onTileClick;

  const onSelectNationRef = useRef(onSelectNation);
  onSelectNationRef.current = onSelectNation;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    // Pre-render static terrain map onto an offscreen canvas for blazing 60fps performance
    const terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = mapInit.width * TILE_PX;
    terrainCanvas.height = mapInit.height * TILE_PX;
    const tCtx = terrainCanvas.getContext('2d');
    if (tCtx) {
      for (let y = 0; y < mapInit.height; y++) {
        for (let x = 0; x < mapInit.width; x++) {
          const t = mapInit.terrain[y * mapInit.width + x];
          if (t === TERRAIN_WATER) {
            tCtx.fillStyle = (x + y) % 2 === 0 ? '#071525' : '#08182a';
          } else if (t === TERRAIN_PLAINS) {
            tCtx.fillStyle = '#1d2b24';
          } else if (t === TERRAIN_HIGHLANDS) {
            tCtx.fillStyle = '#2d3b2c';
          } else if (t === TERRAIN_MOUNTAINS) {
            tCtx.fillStyle = '#475569';
          } else {
            tCtx.fillStyle = '#1d2b24';
          }
          tCtx.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);

          if (t === TERRAIN_MOUNTAINS) {
            tCtx.fillStyle = 'rgba(226, 232, 240, 0.25)';
            tCtx.beginPath();
            tCtx.moveTo(x * TILE_PX + TILE_PX * 0.5, y * TILE_PX + 2);
            tCtx.lineTo(x * TILE_PX + TILE_PX - 2, y * TILE_PX + TILE_PX - 2);
            tCtx.lineTo(x * TILE_PX + 2, y * TILE_PX + TILE_PX - 2);
            tCtx.closePath();
            tCtx.fill();
          }
        }
      }
    }

    let cssW = window.innerWidth;
    let cssH = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      cssW = window.innerWidth;
      cssH = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;

      if (!cameraRef.current.initialized) {
        const fitZoom = Math.min(
          (cssW * 0.92) / (mapInit.width * TILE_PX),
          (cssH * 0.85) / (mapInit.height * TILE_PX)
        );
        cameraRef.current.zoom = Math.max(0.55, Math.min(1.6, fitZoom));
        cameraRef.current.x = (mapInit.width * TILE_PX) / 2;
        cameraRef.current.y = (mapInit.height * TILE_PX) / 2;
        cameraRef.current.initialized = true;
      }
    };
    resize();
    window.addEventListener('resize', resize);

    let isDragging = false;
    let dragMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let camStartX = 0;
    let camStartY = 0;
    const keysHeld = new Set<string>();

    const screenToTile = (clientX: number, clientY: number) => {
      const cam = cameraRef.current;
      const worldX = cam.x + (clientX - cssW / 2) / cam.zoom;
      const worldY = cam.y + (clientY - cssH / 2) / cam.zoom;
      return {
        tx: Math.floor(worldX / TILE_PX),
        ty: Math.floor(worldY / TILE_PX),
      };
    };

    const onMouseDown = (e: MouseEvent) => {
      isDragging = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      camStartX = cameraRef.current.x;
      camStartY = cameraRef.current.y;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (Math.hypot(dx, dy) > 5) dragMoved = true;
      if (dragMoved || e.buttons === 2 || e.buttons === 4) {
        cameraRef.current.x = camStartX - dx / cameraRef.current.zoom;
        cameraRef.current.y = camStartY - dy / cameraRef.current.zoom;
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!isDragging) return;
      isDragging = false;

      if (!dragMoved) {
        const { tx, ty } = screenToTile(e.clientX, e.clientY);
        if (tx < 0 || ty < 0 || tx >= mapInit.width || ty >= mapInit.height) return;
        const snap = stateRef.current;
        const ownerIdx = snap ? snap.owners[ty * mapInit.width + tx] : 0;

        if (e.button === 2) {
          // Right-click selects nation for Diplomacy panel
          if (snap && ownerIdx > 0 && ownerIdx !== snap.myNationIndex) {
            const nat = snap.nations.find((n) => n.index === ownerIdx) ?? null;
            onSelectNationRef.current(nat);
          } else {
            onSelectNationRef.current(null);
          }
          return;
        }

        // Left-click executes active tool (Attack / Build / Nuke)
        onTileClickRef.current(tx, ty, ownerIdx);
        if (snap && ownerIdx > 0 && ownerIdx !== snap.myNationIndex && toolRef.current.kind === 'attack') {
          const nat = snap.nations.find((n) => n.index === ownerIdx) ?? null;
          onSelectNationRef.current(nat);
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      cameraRef.current.zoom = Math.max(0.45, Math.min(2.8, cameraRef.current.zoom * factor));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      keysHeld.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysHeld.delete(e.key.toLowerCase());
    };

    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let animId = 0;
    let lastTime = performance.now();

    const render = (now: number) => {
      animId = requestAnimationFrame(render);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // WASD / Arrow camera pan
      const panSpeed = (480 / cameraRef.current.zoom) * dt;
      if (keysHeld.has('w') || keysHeld.has('arrowup')) cameraRef.current.y -= panSpeed;
      if (keysHeld.has('s') || keysHeld.has('arrowdown')) cameraRef.current.y += panSpeed;
      if (keysHeld.has('a') || keysHeld.has('arrowleft')) cameraRef.current.x -= panSpeed;
      if (keysHeld.has('d') || keysHeld.has('arrowright')) cameraRef.current.x += panSpeed;

      const cam = cameraRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#040a14';
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.save();
      ctx.translate(cssW / 2, cssH / 2);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // 1. Static Pre-rendered Terrain
      ctx.drawImage(terrainCanvas, 0, 0);

      const snap = stateRef.current;
      if (snap) {
        const nationByIdx = new Map<number, NetNation>();
        for (const n of snap.nations) nationByIdx.set(n.index, n);

        // 2. Owned Territory Tiles + Crisp Borders
        const w = snap.width;
        const h = snap.height;
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = 0; x < w; x++) {
            const owner = snap.owners[row + x];
            if (owner === 0) continue;
            const nat = nationByIdx.get(owner);
            if (!nat) continue;

            const px = x * TILE_PX;
            const py = y * TILE_PX;
            const isBorder =
              (x > 0 && snap.owners[row + x - 1] !== owner) ||
              (x < w - 1 && snap.owners[row + x + 1] !== owner) ||
              (y > 0 && snap.owners[row - w + x] !== owner) ||
              (y < h - 1 && snap.owners[row + w + x] !== owner);

            ctx.fillStyle = isBorder
              ? nat.color
              : hexToRgba(nat.color, owner === snap.myNationIndex ? 0.62 : 0.5);
            ctx.fillRect(px, py, TILE_PX, TILE_PX);
          }
        }

        // 3. Structures (Cities, Ports, Factories, Defense Posts, Silos, SAMs)
        for (const s of snap.structures) {
          const cx = s.x * TILE_PX + TILE_PX / 2;
          const cy = s.y * TILE_PX + TILE_PX / 2;

          // Subtle defense/SAM range rings for your own structures
          if (s.ownerIndex === snap.myNationIndex && (s.type === 'defense' || s.type === 'sam')) {
            ctx.beginPath();
            ctx.arc(cx, cy, (s.type === 'sam' ? 9 : 5) * TILE_PX, 0, Math.PI * 2);
            ctx.strokeStyle =
              s.type === 'sam' ? 'rgba(56, 189, 248, 0.28)' : 'rgba(251, 191, 36, 0.25)';
            ctx.lineWidth = 1.5 / cam.zoom;
            ctx.stroke();
          }

          ctx.fillStyle = '#0b1120';
          ctx.beginPath();
          ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();

          ctx.font = 'bold 9px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          const icon =
            s.type === 'city'
              ? 'C'
              : s.type === 'port'
              ? 'P'
              : s.type === 'factory'
              ? 'F'
              : s.type === 'defense'
              ? 'D'
              : s.type === 'silo'
              ? '☢'
              : 'S';
          ctx.fillText(icon, cx, cy + 0.5);
        }

        // 4. Moving Units (Trade Ships, Trains, Naval Invasions, Nukes)
        for (const u of snap.units) {
          const ux = u.x * TILE_PX + TILE_PX / 2;
          const uy = u.y * TILE_PX + TILE_PX / 2;

          if (u.kind === 'atom_bomb' || u.kind === 'hydrogen_bomb') {
            // Dashed trajectory line to target
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(ux, uy);
            ctx.lineTo(u.targetX * TILE_PX + TILE_PX / 2, u.targetY * TILE_PX + TILE_PX / 2);
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(244, 63, 94, 0.65)';
            ctx.lineWidth = 2 / cam.zoom;
            ctx.stroke();
            ctx.restore();

            ctx.beginPath();
            ctx.arc(ux, uy, u.kind === 'hydrogen_bomb' ? 6 : 4.5, 0, Math.PI * 2);
            ctx.fillStyle = u.color;
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(ux, uy, u.kind === 'naval_invasion' ? 5 : 3.5, 0, Math.PI * 2);
            ctx.fillStyle = u.color;
            ctx.fill();
            ctx.strokeStyle = '#020617';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // 5. Nuclear Explosions & SAM Interceptions
        for (const exp of snap.explosions) {
          const age = Math.min(1, (snap.serverTime - exp.createdAt) / 1800);
          if (age < 0 || age >= 1) continue;
          const ex = exp.x * TILE_PX + TILE_PX / 2;
          const ey = exp.y * TILE_PX + TILE_PX / 2;
          const r = exp.radius * TILE_PX * (0.35 + age * 0.8);

          ctx.save();
          ctx.globalAlpha = 1 - age;
          ctx.beginPath();
          ctx.arc(ex, ey, r, 0, Math.PI * 2);
          ctx.fillStyle =
            exp.kind === 'intercept'
              ? 'rgba(56, 189, 248, 0.45)'
              : exp.kind === 'hydrogen'
              ? 'rgba(244, 63, 94, 0.45)'
              : 'rgba(251, 191, 36, 0.45)';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = exp.kind === 'intercept' ? '#38bdf8' : '#fef08a';
          ctx.stroke();
          ctx.restore();
        }

        // 6. Floating Nation Labels (Name + Troops + Live SOL Bounty)
        for (const n of snap.nations) {
          if (!n.alive || n.tileCount <= 0) continue;
          const lx = n.centroidX * TILE_PX + TILE_PX / 2;
          const ly = n.centroidY * TILE_PX + TILE_PX / 2;
          const isMe = n.index === snap.myNationIndex;
          const fontSize = Math.max(10, Math.min(18, 9 + Math.sqrt(n.tileCount) * 0.45));

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';

          // Name
          ctx.font = `800 ${fontSize}px Inter, sans-serif`;
          const nameLabel = isMe ? `★ ${n.name}` : n.name;
          ctx.strokeText(nameLabel, lx, ly - fontSize * 0.75);
          ctx.fillStyle = isMe ? '#ffffff' : '#e2e8f0';
          ctx.fillText(nameLabel, lx, ly - fontSize * 0.75);

          // Troops
          const troopStr = `${(n.troops / 1000).toFixed(1)}k`;
          ctx.font = `700 ${Math.max(9, fontSize * 0.75)}px "JetBrains Mono", monospace`;
          ctx.strokeText(troopStr, lx, ly + fontSize * 0.2);
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(troopStr, lx, ly + fontSize * 0.2);

          // Live SOL Bounty
          const solVal = n.lamports / 1_000_000_000;
          const solLabel =
            n.isFreeTicket && n.lamports === 0
              ? 'FREE (+BOOST)'
              : solVal > 0
              ? `${solVal.toFixed(3)} ${snap.isPractice ? 'vSOL' : 'SOL'}`
              : n.isBot
              ? 'AI EMPIRE'
              : '0.000 SOL';
          ctx.strokeText(solLabel, lx, ly + fontSize * 1.05);
          ctx.fillStyle =
            n.isFreeTicket && n.lamports === 0
              ? '#38bdf8'
              : solVal > 0
              ? '#6ee7b7'
              : '#94a3b8';
          ctx.fillText(solLabel, lx, ly + fontSize * 1.05);
        }
      }

      ctx.restore();
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [mapInit, stateRef]);

  return (
    <canvas
      ref={canvasRef}
      className="block w-screen h-screen cursor-crosshair touch-none"
    />
  );
}
