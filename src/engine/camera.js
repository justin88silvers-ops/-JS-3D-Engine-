import { mat4, DEG2RAD, clamp } from './math.js';

/** Damped orbit camera with pointer drag, wheel zoom and optional auto-orbit. */
export class OrbitCamera {
  constructor(canvas, { target = [0, 6, 0], distance = 30, yaw = 0.7, pitch = 0.2 } = {}) {
    this.canvas = canvas;
    this.target = Float32Array.from(target);
    this.position = new Float32Array(3);
    this.view = mat4.create();
    this.projection = mat4.create();
    this.viewProj = mat4.create();

    this.fov = 45;
    this.near = 0.1;
    this.far = 500;

    this.yaw = yaw;
    this.pitch = pitch;
    this.distance = distance;
    this.yawTarget = yaw;
    this.pitchTarget = pitch;
    this.distanceTarget = distance;

    this.autoRotate = true;
    this.dragging = false;
    this.pointerId = null;
    this.lastX = 0;
    this.lastY = 0;

    this.bind();
    this.update(0);
  }

  bind() {
    const canvas = this.canvas;

    canvas.addEventListener('pointerdown', (event) => {
      this.dragging = true;
      this.pointerId = event.pointerId;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture can be refused (synthetic or already-released pointer).
      }
      canvas.classList.add('is-dragging');
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!this.dragging || event.pointerId !== this.pointerId) return;
      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.yawTarget -= dx * 0.0055;
      this.pitchTarget = clamp(this.pitchTarget + dy * 0.0042, -0.05, 1.15);
    });

    const release = (event) => {
      if (event.pointerId !== undefined && event.pointerId !== this.pointerId) return;
      this.dragging = false;
      canvas.classList.remove('is-dragging');
      if (this.pointerId !== null && canvas.hasPointerCapture(this.pointerId)) {
        canvas.releasePointerCapture(this.pointerId);
      }
      this.pointerId = null;
    };

    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.distanceTarget = clamp(this.distanceTarget * Math.exp(event.deltaY * 0.0012), 12, 80);
      },
      { passive: false },
    );
  }

  update(dt) {
    if (this.autoRotate && !this.dragging) this.yawTarget += dt * 0.055;

    const smoothing = Math.min(1, dt * 7) || 1;
    this.yaw += (this.yawTarget - this.yaw) * smoothing;
    this.pitch += (this.pitchTarget - this.pitch) * smoothing;
    this.distance += (this.distanceTarget - this.distance) * smoothing;

    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const eye = [
      this.target[0] + this.distance * cosPitch * Math.sin(this.yaw),
      this.target[1] + this.distance * sinPitch,
      this.target[2] + this.distance * cosPitch * Math.cos(this.yaw),
    ];
    this.position[0] = eye[0];
    this.position[1] = eye[1];
    this.position[2] = eye[2];

    mat4.lookAt(this.view, eye, this.target, [0, 1, 0]);
    const aspect = (this.canvas.clientWidth || 1) / (this.canvas.clientHeight || 1);
    mat4.perspective(this.projection, this.fov * DEG2RAD, aspect, this.near, this.far);
    mat4.multiply(this.viewProj, this.projection, this.view);
    return this;
  }
}
