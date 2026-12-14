import { mat4 } from './math.js';
import { Frustum } from './frustum.js';
import { Program } from './gl/program.js';
import { createTarget, createDepthTarget, createSolidTexture, destroyTarget } from './gl/target.js';
import { createMesh, createInstancedVAO } from './gl/mesh.js';
import * as shaders from './shaders.js';

const SHADOW_SIZE = 2048;
const MAX_INSTANCES = 4096;
const INSTANCE_STRIDE = 20;
const BLOOM_LEVELS = 5;
const UP = new Float32Array([0, 1, 0]);

export class Renderer {
  constructor(canvas, world) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL 2 is not available in this browser.');

    this.gl = gl;
    this.canvas = canvas;
    this.world = world;
    this.frustum = new Frustum();
    this.floatTargets = !!gl.getExtension('EXT_color_buffer_float');

    this.mainProgram = new Program(gl, shaders.meshVS, shaders.mainFS);
    this.shadowProgram = new Program(gl, shaders.shadowVS, shaders.shadowFS);
    this.skyProgram = new Program(gl, shaders.fullscreenVS, shaders.skyFS);
    this.downsampleProgram = new Program(gl, shaders.fullscreenVS, shaders.downsampleFS);
    this.upsampleProgram = new Program(gl, shaders.fullscreenVS, shaders.upsampleFS);
    this.compositeProgram = new Program(gl, shaders.fullscreenVS, shaders.compositeFS);

    this.quad = gl.createVertexArray();

    this.lightView = mat4.create();
    this.lightProjection = mat4.create();
    this.lightViewProj = mat4.create();
    this.invViewProj = mat4.create();

    this.meshes = {};
    for (const [name, geometry] of Object.entries(world.geometries)) {
      this.meshes[name] = createMesh(gl, geometry);
    }

    this.instanceData = [
      new Float32Array(MAX_INSTANCES * INSTANCE_STRIDE),
      new Float32Array(MAX_INSTANCES * INSTANCE_STRIDE),
    ];
    this.instanceBuffers = [gl.createBuffer(), gl.createBuffer()];
    for (const buffer of this.instanceBuffers) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, MAX_INSTANCES * INSTANCE_STRIDE * 4, gl.DYNAMIC_DRAW);
    }
    this.fieldVAOs = [
      createInstancedVAO(gl, this.meshes.crystalHi, this.instanceBuffers[0]),
      createInstancedVAO(gl, this.meshes.crystalLo, this.instanceBuffers[1]),
    ];

    this.shadow = createDepthTarget(gl, SHADOW_SIZE);
    this.blackTexture = createSolidTexture(gl, [0, 0, 0, 255]);

    this.width = 0;
    this.height = 0;
    this.sceneTarget = null;
    this.bloomMips = [];
    this.resize(true);
  }

  resize(force = false) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (!force && width === this.width && height === this.height) return false;

    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;

    const gl = this.gl;
    destroyTarget(gl, this.sceneTarget);
    for (const mip of this.bloomMips) destroyTarget(gl, mip);

    this.sceneTarget = createTarget(gl, width, height, this.floatTargets);
    this.bloomMips = [];
    let mipWidth = width;
    let mipHeight = height;
    for (let i = 0; i < BLOOM_LEVELS; i += 1) {
      mipWidth = Math.max(1, mipWidth >> 1);
      mipHeight = Math.max(1, mipHeight >> 1);
      this.bloomMips.push(createTarget(gl, mipWidth, mipHeight, this.floatTargets));
    }
    return true;
  }

  buildInstances(camera) {
    const gl = this.gl;
    const field = this.world.field;
    const frustum = this.frustum.fromMatrix(camera.viewProj);
    const data = this.instanceData;
    const counts = [0, 0];
    const cameraPosition = camera.position;
    const lodDistanceSq = field.lodDistance * field.lodDistance;
    let culled = 0;

    for (let i = 0; i < field.count; i += 1) {
      const x = field.positions[i * 3];
      const y = field.positions[i * 3 + 1];
      const z = field.positions[i * 3 + 2];
      const sx = field.scales[i * 3];
      const sy = field.scales[i * 3 + 1];
      const sz = field.scales[i * 3 + 2];
      const centerY = y + sy;

      if (!frustum.intersectsSphere(x, centerY, z, field.radii[i])) {
        culled += 1;
        continue;
      }

      const dx = cameraPosition[0] - x;
      const dy = cameraPosition[1] - centerY;
      const dz = cameraPosition[2] - z;
      const lod = dx * dx + dy * dy + dz * dz < lodDistanceSq ? 0 : 1;
      const slot = counts[lod];
      const offset = slot * INSTANCE_STRIDE;
      const out = data[lod];

      const yaw = field.yaws[i];
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);

      out[offset] = cos * sx;
      out[offset + 1] = 0;
      out[offset + 2] = -sin * sx;
      out[offset + 3] = 0;

      out[offset + 4] = 0;
      out[offset + 5] = sy;
      out[offset + 6] = 0;
      out[offset + 7] = 0;

      out[offset + 8] = sin * sz;
      out[offset + 9] = 0;
      out[offset + 10] = cos * sz;
      out[offset + 11] = 0;

      out[offset + 12] = x;
      out[offset + 13] = y;
      out[offset + 14] = z;
      out[offset + 15] = 1;

      out[offset + 16] = field.colors[i * 3];
      out[offset + 17] = field.colors[i * 3 + 1];
      out[offset + 18] = field.colors[i * 3 + 2];
      out[offset + 19] = field.glow[i];

      counts[lod] = slot + 1;
    }

    for (let lod = 0; lod < 2; lod += 1) {
      if (!counts[lod]) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffers[lod]);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data[lod].subarray(0, counts[lod] * INSTANCE_STRIDE));
    }

    return { counts, culled };
  }

  render(camera, options = {}) {
    const gl = this.gl;
    const world = this.world;
    const bloom = options.bloom !== false;
    const shadows = options.shadows !== false;
    const field = options.field !== false;

    this.resize();
    world.scene.updateWorldMatrices();

    const sunDirection = world.sun.direction;
    const sunColor = world.sun.color;
    const cameraPosition = camera.position;

    mat4.lookAt(
      this.lightView,
      [sunDirection[0] * 90, sunDirection[1] * 90, sunDirection[2] * 90],
      [0, 4, 0],
      UP,
    );
    mat4.ortho(this.lightProjection, -74, 74, -74, 74, 1, 260);
    mat4.multiply(this.lightViewProj, this.lightProjection, this.lightView);
    mat4.invert(this.invViewProj, camera.viewProj);

    const instances = field ? this.buildInstances(camera) : { counts: [0, 0], culled: 0 };
    const stats = {
      drawCalls: 0,
      instances: 0,
      triangles: 0,
      culled: instances.culled,
      matrixUpdates: world.scene.updates,
      nodeCount: world.scene.nodeCount,
    };

    // ---- shadow pass ------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.framebuffer);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    const shadow = this.shadowProgram.use();
    shadow.mat4('uLightViewProj', this.lightViewProj);
    for (const node of world.casters) {
      shadow.mat4('uModel', node.worldMatrix);
      shadow.int('uInstanced', 0);
      const mesh = this.meshes[node.mesh];
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0);
      stats.drawCalls += 1;
    }
    if (instances.counts[0] || instances.counts[1]) {
      shadow.int('uInstanced', 1);
      for (let lod = 0; lod < 2; lod += 1) {
        if (!instances.counts[lod]) continue;
        const mesh = lod === 0 ? this.meshes.crystalHi : this.meshes.crystalLo;
        gl.bindVertexArray(this.fieldVAOs[lod]);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0, instances.counts[lod]);
        stats.drawCalls += 1;
      }
    }

    // ---- scene pass -------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    const sky = this.skyProgram.use();
    sky.mat4('uInvViewProj', this.invViewProj);
    sky.vec3('uCameraPos', cameraPosition);
    sky.vec3('uSunDir', sunDirection);
    sky.vec3('uSunColor', sunColor);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    stats.drawCalls += 1;

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    const main = this.mainProgram.use();
    main.mat4('uViewProj', camera.viewProj);
    main.mat4('uLightViewProj', this.lightViewProj);
    main.vec3('uCameraPos', cameraPosition);
    main.vec3('uSunDir', sunDirection);
    main.vec3('uSunColor', sunColor);
    main.int('uShadowEnabled', shadows ? 1 : 0);
    main.float('uShadowTexel', 1 / SHADOW_SIZE);
    main.float('uFogDensity', world.fogDensity);
    main.texture('uShadowMap', 0, this.shadow.texture);

    for (const node of world.opaque) {
      const material = node.material;
      main.mat4('uModel', node.worldMatrix);
      main.int('uInstanced', 0);
      main.vec3('uAlbedo', material.albedo);
      main.float('uMetallic', material.metallic);
      main.float('uRoughness', material.roughness);
      main.vec3('uEmissive', material.emissive);
      const mesh = this.meshes[node.mesh];
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0);
      stats.drawCalls += 1;
      stats.triangles += mesh.indexCount / 3;
    }

    if (instances.counts[0] || instances.counts[1]) {
      const material = world.field.material;
      main.int('uInstanced', 1);
      main.vec3('uAlbedo', material.albedo);
      main.float('uMetallic', material.metallic);
      main.float('uRoughness', material.roughness);
      main.vec3('uEmissive', material.emissive);
      for (let lod = 0; lod < 2; lod += 1) {
        if (!instances.counts[lod]) continue;
        const mesh = lod === 0 ? this.meshes.crystalHi : this.meshes.crystalLo;
        gl.bindVertexArray(this.fieldVAOs[lod]);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0, instances.counts[lod]);
        stats.drawCalls += 1;
        stats.instances += instances.counts[lod];
        stats.triangles += (mesh.indexCount / 3) * instances.counts[lod];
      }
    }

    // ---- bloom ------------------------------------------------------------
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.quad);

    if (bloom) {
      const downsample = this.downsampleProgram.use();
      let source = this.sceneTarget;
      let target = this.bloomMips[0];

      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, target.width, target.height);
      downsample.int('uPrefilter', 1);
      downsample.float('uThreshold', 0.85);
      downsample.float('uKnee', 0.5);
      downsample.texture('uSource', 0, source.texture);
      downsample.vec2('uTexel', 1 / source.width, 1 / source.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      downsample.int('uPrefilter', 0);
      for (let i = 1; i < this.bloomMips.length; i += 1) {
        source = this.bloomMips[i - 1];
        target = this.bloomMips[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        downsample.texture('uSource', 0, source.texture);
        downsample.vec2('uTexel', 1 / source.width, 1 / source.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      const upsample = this.upsampleProgram.use();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = this.bloomMips.length - 1; i > 0; i -= 1) {
        source = this.bloomMips[i];
        target = this.bloomMips[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        upsample.texture('uSource', 0, source.texture);
        upsample.vec2('uTexel', 1 / source.width, 1 / source.height);
        upsample.float('uWeight', 1.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
    }

    // ---- composite --------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    const composite = this.compositeProgram.use();
    composite.texture('uScene', 0, this.sceneTarget.texture);
    composite.texture('uBloom', 1, bloom ? this.bloomMips[0].texture : this.blackTexture);
    composite.vec2('uTexel', 1 / this.width, 1 / this.height);
    composite.float('uBloomStrength', bloom ? 0.85 : 0.0);
    composite.float('uExposure', 1.0);
    composite.float('uVignette', 0.42);
    composite.float('uGrain', 0.008);
    composite.float('uTime', (performance.now() * 0.001) % 100);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    stats.drawCalls += 1;

    gl.bindVertexArray(null);
    return stats;
  }
}
