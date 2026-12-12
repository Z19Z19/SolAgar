import {
  TERRAIN_HIGHLANDS,
  TERRAIN_MOUNTAINS,
  TERRAIN_PLAINS,
  TERRAIN_WATER,
} from '@shared/conquestTypes';

type Poly = Array<[number, number]>; // [lon (-180..180), lat (-60..82)]

function lonToX(lon: number, width: number): number {
  return ((lon + 180) / 360) * width;
}

function latToY(lat: number, height: number): number {
  // Clamp latitudes to playable world band (-58° S to 80° N)
  return ((80 - lat) / 138) * height;
}

function pointInPolygon(x: number, y: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const v00 = hash2d(x0, y0, seed);
  const v10 = hash2d(x0 + 1, y0, seed);
  const v01 = hash2d(x0, y0 + 1, seed);
  const v11 = hash2d(x0 + 1, y0 + 1, seed);
  const i1 = v00 + (v10 - v00) * sx;
  const i2 = v01 + (v11 - v01) * sx;
  return i1 + (i2 - i1) * sy;
}

// Simplified accurate real-world continent & major island polygons [longitude, latitude]
const WORLD_LANDMASSES: Poly[] = [
  // North America + Central America
  [
    [-166, 60], [-164, 68], [-156, 71], [-140, 70], [-125, 70], [-110, 69],
    [-95, 68], [-82, 64], [-78, 53], [-64, 59], [-55, 52], [-60, 46],
    [-67, 45], [-70, 42], [-75, 35], [-81, 31], [-80, 25], [-82, 25],
    [-83, 29], [-90, 29], [-97, 26], [-97, 21], [-90, 21], [-87, 21],
    [-88, 16], [-83, 15], [-83, 10], [-78, 8], [-80, 7], [-85, 10],
    [-92, 15], [-105, 19], [-110, 24], [-114, 31], [-117, 32], [-122, 37],
    [-124, 42], [-124, 49], [-131, 55], [-140, 60], [-152, 59], [-161, 55],
  ],
  // Greenland
  [
    [-52, 60], [-42, 60], [-32, 68], [-20, 74], [-22, 81], [-45, 82],
    [-62, 78], [-58, 70], [-52, 64],
  ],
  // Cuba / Caribbean
  [[-84, 22], [-75, 20], [-74, 21], [-82, 23]],
  // South America
  [
    [-78, 9], [-72, 11], [-62, 10], [-50, 1], [-35, -6], [-38, -14],
    [-41, -22], [-48, -26], [-53, -34], [-62, -39], [-66, -46], [-68, -54],
    [-73, -53], [-75, -46], [-72, -35], [-70, -18], [-81, -5], [-79, 2],
  ],
  // UK & Ireland
  [[-6, 50], [1, 51], [1, 53], [-2, 58], [-6, 58], [-6, 54], [-5, 52]],
  [[-10, 52], [-6, 52], [-6, 55], [-10, 55]],
  // Iceland
  [[-24, 64], [-14, 64], [-14, 66], [-24, 66]],
  // Continental Europe + Iberia + Italy + Balkans + Eurasia (Mainland)
  [
    [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [10, 57],
    [13, 54], [19, 55], [24, 57], [28, 60], [32, 65], [40, 66], [46, 68],
    [60, 70], [72, 73], [90, 75], [115, 74], [140, 72], [170, 69], [178, 66],
    [164, 60], [156, 51], [142, 54], [136, 44], [129, 35], [126, 38],
    [122, 40], [120, 35], [122, 31], [118, 24], [109, 20], [109, 12],
    [104, 10], [100, 13], [103, 2], [100, 5], [97, 16], [90, 22],
    [80, 13], [77, 8], [72, 20], [67, 25], [57, 26], [49, 30],
    [56, 23], [59, 22], [52, 16], [44, 12], [40, 20], [35, 29],
    [36, 36], [27, 37], [26, 41], [23, 37], [19, 40], [14, 45],
    [16, 41], [18, 40], [15, 38], [12, 41], [8, 44], [3, 42], [-5, 36],
  ],
  // Scandinavia (Norway, Sweden, Finland)
  [
    [5, 59], [11, 56], [16, 56], [19, 60], [21, 65], [29, 70], [20, 70],
    [12, 66], [5, 62],
  ],
  // Africa
  [
    [-17, 15], [-13, 28], [-6, 35], [10, 37], [11, 33], [20, 32],
    [32, 31], [35, 26], [41, 15], [51, 11], [45, 2], [40, -5],
    [40, -15], [35, -24], [28, -33], [18, -34], [15, -26], [12, -16],
    [9, -1], [9, 4], [2, 6], [-8, 5], [-16, 11],
  ],
  // Madagascar
  [[44, -25], [47, -25], [50, -13], [48, -12], [44, -18]],
  // Sri Lanka
  [[79, 6], [82, 6], [82, 10], [79, 10]],
  // Japan
  [[130, 31], [134, 33], [140, 36], [142, 41], [145, 44], [141, 45], [139, 39], [135, 35], [130, 33]],
  // Taiwan
  [[120, 22], [122, 22], [122, 25], [120, 25]],
  // Philippines
  [[120, 14], [123, 18], [126, 7], [122, 7]],
  // Sumatra
  [[95, 5], [100, 1], [106, -6], [104, -6], [98, 0]],
  // Java
  [[106, -6], [114, -7], [114, -9], [106, -8]],
  // Borneo
  [[109, 1], [116, 6], [119, 1], [116, -3], [110, -3]],
  // New Guinea
  [[132, -1], [141, -3], [150, -10], [144, -9], [135, -5]],
  // Australia
  [
    [114, -22], [122, -18], [130, -12], [136, -12], [142, -11], [146, -18],
    [153, -27], [150, -37], [141, -38], [135, -35], [124, -34], [115, -34],
    [113, -26],
  ],
  // New Zealand
  [[167, -46], [174, -41], [178, -37], [175, -35], [171, -42], [166, -45]],
];

// Major world mountain ranges [lon, lat, radiusLon, radiusLat]
const MOUNTAIN_RANGES: Array<[number, number, number, number]> = [
  [-114, 46, 8, 16], // Rocky Mountains
  [-70, -18, 5, 22], // Andes
  [10, 46, 7, 3.5],  // Alps
  [84, 31, 14, 6],   // Himalayas & Tibetan Plateau
  [60, 60, 4, 11],   // Ural Mountains
  [39, 9, 5, 5],     // Ethiopian Highlands
  [44, 42, 6, 3],    // Caucasus & Anatolian Mountains
  [-102, 22, 5, 6],  // Sierra Madre
];

/**
 * Generates an actual World Map (240x120 default) with recognizable continents,
 * oceans, coastlines, Highlands, and real Mountain ranges.
 */
export function generateConquestMap(width: number, height: number, seed: number): number[] {
  const terrain = new Array<number>(width * height).fill(TERRAIN_WATER);

  // Pre-convert polygons to tile space
  const tilePolys = WORLD_LANDMASSES.map((poly) =>
    poly.map(([lon, lat]): [number, number] => [lonToX(lon, width), latToY(lat, height)])
  );

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        terrain[y * width + x] = TERRAIN_WATER;
        continue;
      }

      // Add subtle coastline organic jitter so shorelines look crisp and natural
      const jx = (valueNoise(x * 0.18, y * 0.18, seed) - 0.5) * 1.4;
      const jy = (valueNoise(x * 0.18, y * 0.18, seed + 77) - 0.5) * 1.4;
      const px = x + jx;
      const py = y + jy;

      let isLand = false;
      for (let i = 0; i < tilePolys.length; i++) {
        if (pointInPolygon(px, py, tilePolys[i])) {
          isLand = true;
          break;
        }
      }

      if (!isLand) {
        terrain[y * width + x] = TERRAIN_WATER;
        continue;
      }

      // Compute elevation (Plains, Highlands, Mountains)
      const lon = (x / width) * 360 - 180;
      const lat = 80 - (y / height) * 138;

      let mountainScore = 0;
      for (const [mlon, mlat, rlon, rlat] of MOUNTAIN_RANGES) {
        const d = Math.hypot((lon - mlon) / rlon, (lat - mlat) / rlat);
        if (d < 1.2) {
          mountainScore = Math.max(mountainScore, 1.2 - d);
        }
      }

      const elevNoise = valueNoise(x * 0.14, y * 0.14, seed + 303);
      if (mountainScore > 0.45 && elevNoise > 0.32) {
        terrain[y * width + x] = TERRAIN_MOUNTAINS;
      } else if (mountainScore > 0.18 || elevNoise > 0.72) {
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
