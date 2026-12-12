import {
  TERRAIN_HIGHLANDS,
  TERRAIN_MOUNTAINS,
  TERRAIN_PLAINS,
  TERRAIN_WATER,
} from '@shared/conquestTypes';

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);

  const v00 = hash2d(x0, y0, seed);
  const v10 = hash2d(x0 + 1, y0, seed);
  const v01 = hash2d(x0, y0 + 1, seed);
  const v11 = hash2d(x0 + 1, y0 + 1, seed);

  const i1 = v00 + (v10 - v00) * fx;
  const i2 = v01 + (v11 - v01) * fx;
  return i1 + (i2 - i1) * fy;
}

function fbm(x: number, y: number, seed: number): number {
  let total = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < 4; i++) {
    total += valueNoise(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return total / norm;
}

/**
 * Generates a deterministic Europe/World-inspired archipelago & continent map
 * with navigable seas (for Ports/Trade Ships/Naval Invasions) and elevation tiers.
 */
export function generateConquestMap(width: number, height: number, seed: number): number[] {
  const terrain = new Array<number>(width * height).fill(TERRAIN_WATER);

  // 4 major continental landmass centers + straits between them
  const continents = [
    { cx: 0.24, cy: 0.34, rx: 0.24, ry: 0.28 }, // Western Continent
    { cx: 0.64, cy: 0.30, rx: 0.28, ry: 0.26 }, // Northern/Eastern Continent
    { cx: 0.72, cy: 0.70, rx: 0.22, ry: 0.22 }, // Southern Peninsula
    { cx: 0.28, cy: 0.74, rx: 0.18, ry: 0.18 }, // Southwest Island Mass
  ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Keep 1-tile ocean border around edges
      if (x <= 1 || y <= 1 || x >= width - 2 || y >= height - 2) {
        terrain[y * width + x] = TERRAIN_WATER;
        continue;
      }

      const nx = x / width;
      const ny = y / height;

      let continentBias = 0;
      for (const c of continents) {
        const dx = (nx - c.cx) / c.rx;
        const dy = (ny - c.cy) / c.ry;
        const d2 = dx * dx + dy * dy;
        const val = Math.max(0, 1 - d2 * 0.85);
        if (val > continentBias) continentBias = val;
      }

      const noise = fbm(nx * 5.2, ny * 3.8, seed);
      const ridge = fbm(nx * 10.5, ny * 8.2, seed + 511);
      const elevation = continentBias * 0.62 + noise * 0.48 - 0.34;

      if (elevation < 0.12) {
        terrain[y * width + x] = TERRAIN_WATER;
      } else if (elevation > 0.46 || (elevation > 0.36 && ridge > 0.66)) {
        terrain[y * width + x] = TERRAIN_MOUNTAINS;
      } else if (elevation > 0.31 || ridge > 0.62) {
        terrain[y * width + x] = TERRAIN_HIGHLANDS;
      } else {
        terrain[y * width + x] = TERRAIN_PLAINS;
      }
    }
  }

  return terrain;
}

export function isCoastalTile(
  terrain: number[],
  width: number,
  height: number,
  x: number,
  y: number
): boolean {
  if (terrain[y * width + x] === TERRAIN_WATER) return false;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
      if (terrain[ny * width + nx] === TERRAIN_WATER) return true;
    }
  }
  return false;
}
