# Aether Engine

High-performance 3D rendering engine on WebGL 2. Custom scene-graph logic with lazy
matrix updates, memory-efficient TypedArray buffers, physically based shading with
image-based lighting, shadow mapping, instanced rendering with frustum culling and LOD,
and a cinematic post chain (bloom → ACES → FXAA).

Open the demo: a dusk crystal field with a rotating metal knot, a glowing energy core,
and ~2 300 instanced crystals streamed through culling and two LOD levels.

## Run

No dependencies, no build step — plain ES modules.

```sh
npm start        # or: node server.mjs
```

Then open http://localhost:3000.

## Controls

| Input | Action |
| --- | --- |
| Drag | Orbit the camera |
| Scroll | Zoom |
| `B` / `S` / `F` / `R` | Toggle bloom, shadows, crystal field, auto-orbit |

The HUD reports FPS, frame time, draw calls, instances drawn, triangles and how many
scene nodes actually recomposed their matrix this frame (lazy updates).

## Architecture

```
src/
  main.js              app bootstrap, frame loop, HUD
  engine/
    math.js            column-major mat4 (Float32Array), vec3 helpers
    scene.js           SceneNode / Scene with dirty-flag world matrices
    geometry.js        interleaved vertex builders (plane, icosphere, octahedron, torus knot)
    frustum.js         view-frustum planes + sphere test
    camera.js          damped orbit camera
    backend.js         capability probe (WebGL 2, float targets, WebGPU presence)
    shaders.js         GLSL ES 3.00 sources + shared sky/IBL chunk
    renderer.js        shadow pass, scene pass, bloom chain, composite
    gl/program.js      shader program + cached uniform locations
    gl/target.js       HDR colour targets, shadow depth target
    gl/mesh.js         mesh VAOs and instanced VAOs
  scene/build.js       demo world: materials, lights, instanced field
```

### Rendering path

1. **Shadow pass** — 2048² depth-only render from an orthographic light rig, PCF 3×3 in the main pass.
2. **Scene pass** — analytic dusk sky as background and as the IBL source, then opaque meshes and
   two instanced draws (near LOD icosphere, far LOD octahedron) into an RGBA16F target.
   GGX specular + Smith geometry + Schlick Fresnel, `envBRDFApprox` for roughness-filtered
   environment specular, exponential-squared distance fog tinted by the sky behind the fragment.
3. **Bloom** — soft-knee prefilter at half resolution, five-level tent downsample chain,
   additive tent upsample chain.
4. **Composite** — FXAA, bloom add, exposure, ACES filmic tonemap, vignette, film grain, gamma.

Instances are frustum-culled and split into LOD buckets on the CPU each frame, then written into
two preallocated Float32Array buffers and uploaded with a single `bufferSubData` per bucket.
Matrix work is proportional to animated nodes, not to world size.

## Performance notes

- One interleaved buffer per mesh; one VAO bind per draw.
- Instance data (matrix + tint, 20 floats) lives in a preallocated buffer; nothing allocates per frame.
- Static scene nodes never recompose matrices; the demo animates two nodes, so the HUD shows
  `2 / 3` matrix updates regardless of how many crystals are on screen.
- HDR targets fall back to RGBA8 when `EXT_color_buffer_float` is unavailable.

## Roadmap

- WebGPU backend behind the same renderer interface (device probe is already reported by
  `backend.js`; the pipeline currently runs on WebGL 2).
- Cascaded shadow maps, planar reflections, and a deferred path for many-light scenes.
