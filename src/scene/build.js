import { Scene, SceneNode } from '../engine/scene.js';
import {
  buildIcosphere,
  buildOctahedron,
  buildPlane,
  buildTorusKnot,
  translateGeometry,
} from '../engine/geometry.js';
import { normalize3 } from '../engine/math.js';

/** Deterministic PRNG so the scene looks identical on every load. */
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTE = [
  [0.1, 0.36, 0.55],
  [0.16, 0.22, 0.55],
  [0.32, 0.44, 0.56],
  [0.55, 0.3, 0.17],
];

export function createWorld() {
  const random = mulberry32(0x51f3a7);

  const geometries = {
    ground: buildPlane(420, 1),
    knot: buildTorusKnot(1, 0.28, 260, 30),
    core: buildIcosphere(1.05, 3, false),
    crystalHi: translateGeometry(buildIcosphere(1, 1, true), 0, 1, 0),
    crystalLo: translateGeometry(buildOctahedron(1, true), 0, 1, 0),
  };

  const scene = new Scene();

  const ground = scene.add(
    new SceneNode({
      name: 'ground',
      mesh: 'ground',
      material: { albedo: [0.032, 0.042, 0.06], metallic: 0.9, roughness: 0.18, emissive: [0, 0, 0] },
    }),
  );

  const hero = scene.add(
    new SceneNode({
      name: 'hero',
      mesh: 'knot',
      position: [0, 8.5, 0],
      scale: [2.6, 2.6, 2.6],
      material: { albedo: [0.95, 0.78, 0.52], metallic: 1, roughness: 0.19, emissive: [0, 0, 0] },
    }),
  );

  const core = scene.add(
    new SceneNode({
      name: 'core',
      mesh: 'core',
      position: [0, 8.5, 0],
      material: { albedo: [0.15, 0.34, 0.44], metallic: 0, roughness: 0.6, emissive: [0.7, 2.6, 3.8] },
    }),
  );

  // ---- instanced crystal field -------------------------------------------
  const spacing = 3.4;
  const half = 24;
  const skipRadius = 13;
  const positions = [];
  const scales = [];
  const colors = [];
  const yaws = [];
  const glow = [];
  const radii = [];

  for (let gz = -half; gz <= half; gz += 1) {
    for (let gx = -half; gx <= half; gx += 1) {
      const x = gx * spacing;
      const z = gz * spacing;
      const distance = Math.hypot(x, z);
      if (distance < skipRadius) continue;

      const height = 0.32 + random() * random() * 1.95;
      const width = 0.42 + random() * 0.5;
      const depth = 0.42 + random() * 0.5;
      const palette = PALETTE[Math.floor(random() * PALETTE.length)];
      const shade = 0.65 + random() * 0.5;

      positions.push(x, 0, z);
      scales.push(width, height, depth);
      colors.push(palette[0] * shade, palette[1] * shade, palette[2] * shade);
      yaws.push(random() * Math.PI * 2);
      glow.push(random() < 0.12 ? 0.3 + random() * 1.1 : 0);
      radii.push(Math.hypot(Math.max(width, depth), height) + 0.2);
    }
  }

  // Key light from the front-left: lights the camera-facing side of the hero
  // while shadows fall away to the right, keeping the dusk sky readable.
  const sunDirection = normalize3(new Float32Array(3), -0.55, 0.45, 0.35);

  return {
    geometries,
    scene,
    opaque: [ground, hero, core],
    casters: [hero, core],
    field: {
      count: positions.length / 3,
      positions: Float32Array.from(positions),
      scales: Float32Array.from(scales),
      colors: Float32Array.from(colors),
      yaws: Float32Array.from(yaws),
      glow: Float32Array.from(glow),
      radii: Float32Array.from(radii),
      lodDistance: 55,
      material: { albedo: [1, 1, 1], metallic: 0.25, roughness: 0.3, emissive: [0, 0, 0] },
    },
    sun: {
      direction: sunDirection,
      color: Float32Array.from([3.4, 2.35, 1.4]),
    },
    fogDensity: 0.0058,
    cameraTarget: [0, 8, 0],
    animate(time) {
      hero.setRotationY(time * 0.35);
      core.setRotationY(-time * 0.7);
    },
  };
}
