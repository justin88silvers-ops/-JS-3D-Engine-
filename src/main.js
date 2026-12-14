import { createWorld } from './scene/build.js';
import { OrbitCamera } from './engine/camera.js';
import { Renderer } from './engine/renderer.js';
import { detectCapabilities } from './engine/backend.js';

const canvas = document.querySelector('#viewport');
const errorBox = document.querySelector('#error');
const backendLabel = document.querySelector('#backend-label');
const statsFields = {
  fps: document.querySelector('#stat-fps'),
  frame: document.querySelector('#stat-frame'),
  draws: document.querySelector('#stat-draws'),
  instances: document.querySelector('#stat-instances'),
  triangles: document.querySelector('#stat-triangles'),
  matrices: document.querySelector('#stat-matrices'),
};

const state = { bloom: true, shadows: true, field: true, orbit: true };
const numberFormat = new Intl.NumberFormat('en-US');

function showError(message) {
  errorBox.hidden = false;
  errorBox.textContent = message;
  canvas.classList.add('is-hidden');
}

let world = null;
let camera = null;
let renderer = null;
let caps = null;

try {
  world = createWorld();
  camera = new OrbitCamera(canvas, { target: world.cameraTarget, distance: 30, yaw: 0.72, pitch: 0.2 });
  renderer = new Renderer(canvas, world);
  caps = detectCapabilities(renderer.gl);
} catch (error) {
  showError(error instanceof Error ? error.message : String(error));
}

if (renderer) {
  backendLabel.textContent = caps.webgpu ? 'WebGL 2 · WebGPU available' : 'WebGL 2 renderer';
  console.info('[Aether] backend', caps);

  let last = performance.now();
  let elapsed = 0;
  let fps = 60;
  let frameMs = 16;
  let statTimer = 0;
  let stats = null;

  const updateHud = () => {
    statsFields.fps.textContent = String(Math.round(fps));
    statsFields.frame.textContent = `${frameMs.toFixed(1)} ms`;
    if (!stats) return;
    statsFields.draws.textContent = String(stats.drawCalls);
    statsFields.instances.textContent = numberFormat.format(stats.instances);
    statsFields.triangles.textContent = `${Math.round(stats.triangles / 1000)}k`;
    statsFields.matrices.textContent = `${stats.matrixUpdates} / ${stats.nodeCount}`;
  };

  const frame = (now) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    elapsed += dt;

    world.animate(elapsed);
    camera.autoRotate = state.orbit;
    camera.update(dt);
    stats = renderer.render(camera, state);

    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.08;
    frameMs += (dt * 1000 - frameMs) * 0.08;
    statTimer += dt;
    if (statTimer > 0.2) {
      statTimer = 0;
      updateHud();
    }

    requestAnimationFrame(frame);
  };

  document.querySelectorAll('[data-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.toggle;
      if (!(key in state)) return;
      state[key] = !state[key];
      button.setAttribute('aria-pressed', String(state[key]));
    });
  });

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    const map = { b: 'bloom', s: 'shadows', f: 'field', r: 'orbit' };
    const target = map[key];
    if (!target) return;
    state[target] = !state[target];
    const button = document.querySelector(`[data-toggle="${target}"]`);
    if (button) button.setAttribute('aria-pressed', String(state[target]));
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    showError('The GPU context was lost. Reload the page to restart the renderer.');
  });

  window.__aether = {
    state,
    world,
    camera,
    renderer,
    caps,
    get stats() {
      return stats;
    },
  };

  requestAnimationFrame(frame);
}
