'use client';

import React, { useEffect, useImperativeHandle, useRef } from 'react';
import {
  ConquestMapInit,
  ConquestStateSnapshot,
  NetNation,
  TERRAIN_HIGHLANDS,
  TERRAIN_MOUNTAINS,
  TERRAIN_PLAINS,
  TERRAIN_WATER,
} from '@shared/conquestTypes';
import { RadialTarget } from './RadialMenu';

export interface ConquestCanvasHandle {
  zoomBy: (factor: number) => void;
  centerOnTile: (tx: number, ty: number, zoom?: number) => void;
}

interface ConquestCanvasProps {
  mapInit: ConquestMapInit;
  stateRef: React.MutableRefObject<ConquestStateSnapshot | null>;
  onOpenRadial: (target: RadialTarget) => void;
  onQuickAttack: (tx: number, ty: number) => void;
}

const TILE_PX = 12;

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) || 16,
    parseInt(clean.slice(2, 4), 16) || 185,
    parseInt(clean.slice(4, 6), 16) || 129,
  ];
}

function isCoastal(terrain: number[], w: number, h: number, x: number, y: number): boolean {
  if (terrain[y * w + x] === TERRAIN_WATER) return false;
  if (x > 0 && terrain[y * w + x - 1] === TERRAIN_WATER) return true;
  if (x < w - 1 && terrain[y * w + x + 1] === TERRAIN_WATER) return true;
  if (y > 0 && terrain[(y - 1) * w + x] === TERRAIN_WATER) return true;
  if (y < h - 1 && terrain[(y + 1) * w + x] === TERRAIN_WATER) return true;
  return false;
}

export const ConquestCanvas = React.forwardRef<ConquestCanvasHandle, ConquestCanvasProps>(
  function ConquestCanvas({ mapInit, stateRef, onOpenRadial, onQuickAttack }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const cameraRef = useRef({
      x: (mapInit.width * TILE_PX) / 2,
      y: (mapInit.height * TILE_PX) / 2,
      zoom: 1.0,
      centeredOnSpawn: false,
    });

    const onOpenRadialRef = useRef(onOpenRadial);
    onOpenRadialRef.current = onOpenRadial;

    const onQuickAttackRef = useRef(onQuickAttack);
    onQuickAttackRef.current = onQuickAttack;

    useImperativeHandle(ref, () => ({
      zoomBy: (factor: number) => {
        cameraRef.current.zoom = Math.max(0.45, Math.min(4.2, cameraRef.current.zoom * factor));
      },
      centerOnTile: (tx: number, ty: number, zoom?: number) => {
        cameraRef.current.x = tx * TILE_PX + TILE_PX / 2;
        cameraRef.current.y = ty * TILE_PX + TILE_PX / 2;
        if (typeof zoom === 'number') {
          cameraRef.current.zoom = Math.max(0.45, Math.min(4.2, zoom));
        }
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const w = mapInit.width;
      const h = mapInit.height;

      // 1. Pre-render static World Map terrain onto offscreen canvas
      const terrainCanvas = document.createElement('canvas');
      terrainCanvas.width = w * TILE_PX;
      terrainCanvas.height = h * TILE_PX;
      const tCtx = terrainCanvas.getContext('2d');
      if (tCtx) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const t = mapInit.terrain[y * w + x];
            if (t === TERRAIN_WATER) {
              // Subtle shallow-water glow near coastlines
              const nearLand =
                (x > 0 && mapInit.terrain[y * w + x - 1] !== TERRAIN_WATER) ||
                (x < w - 1 && mapInit.terrain[y * w + x + 1] !== TERRAIN_WATER) ||
                (y > 0 && mapInit.terrain[(y - 1) * w + x] !== TERRAIN_WATER) ||
                (y < h - 1 && mapInit.terrain[(y + 1) * w + x] !== TERRAIN_WATER);
              tCtx.fillStyle = nearLand ? '#0c233a' : '#061322';
            } else if (t === TERRAIN_PLAINS) {
              tCtx.fillStyle = '#253a2e';
            } else if (t === TERRAIN_HIGHLANDS) {
              tCtx.fillStyle = '#3b4a33';
            } else if (t === TERRAIN_MOUNTAINS) {
              tCtx.fillStyle = '#576473';
            } else {
              tCtx.fillStyle = '#253a2e';
            }
            tCtx.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);

            if (t === TERRAIN_MOUNTAINS) {
              tCtx.fillStyle = 'rgba(241, 245, 249, 0.35)';
              tCtx.beginPath();
              tCtx.moveTo(x * TILE_PX + TILE_PX * 0.5, y * TILE_PX + 1.5);
              tCtx.lineTo(x * TILE_PX + TILE_PX - 1.5, y * TILE_PX + TILE_PX - 1.5);
              tCtx.lineTo(x * TILE_PX + 1.5, y * TILE_PX + TILE_PX - 1.5);
              tCtx.closePath();
              tCtx.fill();
            }
          }
        }
      }

      // 2. Local ownership buffer + fast offscreen pixel canvas (240x120)
      const localOwners = new Uint16Array(mapInit.owners);
      const ownersCanvas = document.createElement('canvas');
      ownersCanvas.width = w;
      ownersCanvas.height = h;
      const oCtx = ownersCanvas.getContext('2d');
      const ownersImgData = oCtx ? oCtx.createImageData(w, h) : null;
      const nationColors = new Map<number, [number, number, number]>();
      let lastAppliedTick = -1;
      let ownersDirty = true;

      const repaintAllOwners = (myNationIndex: number) => {
        if (!oCtx || !ownersImgData) return;
        const data = ownersImgData.data;
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = 0; x < w; x++) {
            const idx = row + x;
            const owner = localOwners[idx];
            const p = idx * 4;
            if (owner === 0) {
              data[p + 3] = 0;
              continue;
            }
            const rgb = nationColors.get(owner);
            if (!rgb) {
              data[p + 3] = 0;
              continue;
            }
            const isBorder =
              (x > 0 && localOwners[idx - 1] !== owner) ||
              (x < w - 1 && localOwners[idx + 1] !== owner) ||
              (y > 0 && localOwners[idx - w] !== owner) ||
              (y < h - 1 && localOwners[idx + w] !== owner);

            data[p] = rgb[0];
            data[p + 1] = rgb[1];
            data[p + 2] = rgb[2];
            data[p + 3] = isBorder ? 245 : owner === myNationIndex ? 175 : 145;
          }
        }
        oCtx.putImageData(ownersImgData, 0, 0);
        ownersDirty = false;
      };

      let cssW = window.innerWidth;
      let cssH = window.innerHeight;
      let dpr = 1;

      const resize = () => {
        cssW = window.innerWidth;
        cssH = window.innerHeight;
        dpr = cssW >= 1280 ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
      };
      resize();
      window.addEventListener('resize', resize);

      let isDragging = false;
      let dragMoved = false;
      let dragStartX = 0;
      let dragStartY = 0;
      let camStartX = 0;
      let camStartY = 0;
      let pinchStartDist = 0;
      let pinchStartZoom = 1;
      let touchTapX = 0;
      let touchTapY = 0;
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

      const openRadialAtClientPoint = (clientX: number, clientY: number, shiftKey = false) => {
        const { tx, ty } = screenToTile(clientX, clientY);
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) return;
        const terrain = mapInit.terrain[ty * w + tx];
        if (terrain === TERRAIN_WATER) return;

        if (shiftKey) {
          onQuickAttackRef.current(tx, ty);
          return;
        }

        const ownerIndex = localOwners[ty * w + tx];
        onOpenRadialRef.current({
          screenX: clientX,
          screenY: clientY,
          tileX: tx,
          tileY: ty,
          ownerIndex,
          terrain,
          isCoastal: isCoastal(mapInit.terrain, w, h, tx, ty),
        });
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
        if (Math.hypot(dx, dy) > 6) dragMoved = true;
        if (dragMoved || e.buttons === 2 || e.buttons === 4) {
          cameraRef.current.x = camStartX - dx / cameraRef.current.zoom;
          cameraRef.current.y = camStartY - dy / cameraRef.current.zoom;
        }
      };

      const onMouseUp = (e: MouseEvent) => {
        if (!isDragging) return;
        isDragging = false;
        if (!dragMoved) {
          openRadialAtClientPoint(e.clientX, e.clientY, e.shiftKey);
        }
      };

      const onTouchStart = (e: TouchEvent) => {
        if (e.touches.length === 1) {
          const t = e.touches[0];
          isDragging = true;
          dragMoved = false;
          dragStartX = t.clientX;
          dragStartY = t.clientY;
          touchTapX = t.clientX;
          touchTapY = t.clientY;
          camStartX = cameraRef.current.x;
          camStartY = cameraRef.current.y;
          pinchStartDist = 0;
        } else if (e.touches.length === 2) {
          isDragging = false;
          dragMoved = true;
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          pinchStartDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
          pinchStartZoom = cameraRef.current.zoom;
        }
      };

      const onTouchMove = (e: TouchEvent) => {
        if (e.touches.length === 1 && isDragging) {
          const t = e.touches[0];
          const dx = t.clientX - dragStartX;
          const dy = t.clientY - dragStartY;
          if (Math.hypot(dx, dy) > 8) dragMoved = true;
          if (dragMoved) {
            cameraRef.current.x = camStartX - dx / cameraRef.current.zoom;
            cameraRef.current.y = camStartY - dy / cameraRef.current.zoom;
          }
        } else if (e.touches.length === 2 && pinchStartDist > 0) {
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
          const scale = dist / pinchStartDist;
          cameraRef.current.zoom = Math.max(0.45, Math.min(4.2, pinchStartZoom * scale));
        }
      };

      const onTouchEnd = (e: TouchEvent) => {
        if (e.touches.length === 0) {
          if (isDragging && !dragMoved) {
            openRadialAtClientPoint(touchTapX, touchTapY, false);
          }
          isDragging = false;
          pinchStartDist = 0;
        }
      };

      const onContextMenu = (e: MouseEvent) => e.preventDefault();

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.14 : 0.88;
        cameraRef.current.zoom = Math.max(0.45, Math.min(4.2, cameraRef.current.zoom * factor));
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
      canvas.addEventListener('touchstart', onTouchStart, { passive: true });
      canvas.addEventListener('touchmove', onTouchMove, { passive: true });
      canvas.addEventListener('touchend', onTouchEnd, { passive: true });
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

        const panSpeed = (620 / cameraRef.current.zoom) * dt;
        if (keysHeld.has('w') || keysHeld.has('arrowup')) cameraRef.current.y -= panSpeed;
        if (keysHeld.has('s') || keysHeld.has('arrowdown')) cameraRef.current.y += panSpeed;
        if (keysHeld.has('a') || keysHeld.has('arrowleft')) cameraRef.current.x -= panSpeed;
        if (keysHeld.has('d') || keysHeld.has('arrowright')) cameraRef.current.x += panSpeed;

        const snap = stateRef.current;
        if (snap && snap.tick !== lastAppliedTick) {
          lastAppliedTick = snap.tick;

          // Sync nation colors
          for (const n of snap.nations) {
            if (!nationColors.has(n.index)) {
              nationColors.set(n.index, parseHexRgb(n.color));
              ownersDirty = true;
            }
          }

          // Center camera smoothly on player's spawned nation on first snapshot
          if (!cameraRef.current.centeredOnSpawn) {
            const me = snap.nations.find((n) => n.index === snap.myNationIndex);
            if (me) {
              cameraRef.current.x = me.centroidX * TILE_PX;
              cameraRef.current.y = me.centroidY * TILE_PX;
              cameraRef.current.zoom = 1.65;
              cameraRef.current.centeredOnSpawn = true;
            }
          }

          // Apply delta-compressed tile ownership changes
          if (snap.ownerDeltas.length > 0) {
            for (let i = 0; i < snap.ownerDeltas.length; i += 2) {
              const tileIdx = snap.ownerDeltas[i];
              const newOwner = snap.ownerDeltas[i + 1];
              if (tileIdx >= 0 && tileIdx < localOwners.length) {
                localOwners[tileIdx] = newOwner;
              }
            }
            ownersDirty = true;
          }

          if (ownersDirty) {
            repaintAllOwners(snap.myNationIndex);
          }
        }

        const cam = cameraRef.current;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#040d18';
        ctx.fillRect(0, 0, cssW, cssH);

        ctx.save();
        ctx.translate(cssW / 2, cssH / 2);
        ctx.scale(cam.zoom, cam.zoom);
        ctx.translate(-cam.x, -cam.y);

        // 1. Static Pre-rendered World Map Terrain
        ctx.drawImage(terrainCanvas, 0, 0);

        // 2. Crisp Pixel-Sharp Nation Territory Overlay
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(ownersCanvas, 0, 0, w * TILE_PX, h * TILE_PX);
        ctx.imageSmoothingEnabled = true;

        if (snap) {
          // 3. Structures
          for (const s of snap.structures) {
            const cx = s.x * TILE_PX + TILE_PX / 2;
            const cy = s.y * TILE_PX + TILE_PX / 2;

            if (s.ownerIndex === snap.myNationIndex && (s.type === 'defense' || s.type === 'sam')) {
              ctx.beginPath();
              ctx.arc(cx, cy, (s.type === 'sam' ? 16 : 9) * TILE_PX, 0, Math.PI * 2);
              ctx.strokeStyle =
                s.type === 'sam' ? 'rgba(56, 189, 248, 0.3)' : 'rgba(251, 191, 36, 0.28)';
              ctx.lineWidth = 1.5 / cam.zoom;
              ctx.stroke();
            }

            const r = Math.max(5.5, 7 / Math.sqrt(cam.zoom));
            ctx.fillStyle = '#0b1120';
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 1.5 / Math.sqrt(cam.zoom);
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();

            ctx.font = `bold ${Math.max(8, Math.round(9 / Math.sqrt(cam.zoom)))}px Inter, sans-serif`;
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
              ctx.save();
              ctx.beginPath();
              ctx.moveTo(ux, uy);
              ctx.lineTo(u.targetX * TILE_PX + TILE_PX / 2, u.targetY * TILE_PX + TILE_PX / 2);
              ctx.setLineDash([5, 5]);
              ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
              ctx.lineWidth = 2 / cam.zoom;
              ctx.stroke();
              ctx.restore();

              ctx.beginPath();
              ctx.arc(ux, uy, u.kind === 'hydrogen_bomb' ? 6.5 : 4.5, 0, Math.PI * 2);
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

          // 5. Explosions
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

          // 6. Fast High-Contrast Nation Labels (drop-shadow fillText, zero strokeText overhead)
          for (const n of snap.nations) {
            if (!n.alive || n.tileCount <= 0) continue;
            const lx = n.centroidX * TILE_PX + TILE_PX / 2;
            const ly = n.centroidY * TILE_PX + TILE_PX / 2;
            const isMe = n.index === snap.myNationIndex;
            const isAlly =
              !isMe &&
              Boolean(
                snap.nations
                  .find((m) => m.index === snap.myNationIndex)
                  ?.allies.includes(n.index)
              );

            const baseSize = Math.max(11, Math.min(22, 10 + Math.sqrt(n.tileCount) * 0.35));
            const fontSize = Math.round((baseSize / Math.pow(cam.zoom, 0.25)) / 2) * 2;

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            ctx.font = `800 ${fontSize}px Inter, sans-serif`;
            const nameLabel = isMe ? `★ ${n.name}` : isAlly ? `🤝 ${n.name}` : n.name;
            ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
            ctx.fillText(nameLabel, lx + 1.5, ly - fontSize * 0.8 + 1.5);
            ctx.fillStyle = isMe ? '#ffffff' : isAlly ? '#6ee7b7' : '#f1f5f9';
            ctx.fillText(nameLabel, lx, ly - fontSize * 0.8);

            const subSize = Math.max(10, Math.round((fontSize * 0.78) / 2) * 2);
            ctx.font = `700 ${subSize}px "JetBrains Mono", monospace`;
            const troopStr = `${(n.troops / 1000).toFixed(1)}k`;
            ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
            ctx.fillText(troopStr, lx + 1.5, ly + fontSize * 0.15 + 1.5);
            ctx.fillStyle = '#e2e8f0';
            ctx.fillText(troopStr, lx, ly + fontSize * 0.15);

            const solVal = n.lamports / 1_000_000_000;
            const solLabel =
              n.isFreeTicket && n.lamports === 0
                ? 'FREE (+BOOST)'
                : solVal > 0
                ? `${solVal.toFixed(3)} ${snap.isPractice ? 'vSOL' : 'SOL'}`
                : '';
            if (solLabel) {
              ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
              ctx.fillText(solLabel, lx + 1.5, ly + fontSize * 1.05 + 1.5);
              ctx.fillStyle = n.isFreeTicket && n.lamports === 0 ? '#38bdf8' : '#34d399';
              ctx.fillText(solLabel, lx, ly + fontSize * 1.05);
            }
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
        canvas.removeEventListener('touchstart', onTouchStart);
        canvas.removeEventListener('touchmove', onTouchMove);
        canvas.removeEventListener('touchend', onTouchEnd);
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
);
