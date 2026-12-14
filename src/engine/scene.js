import { mat4 } from './math.js';

/**
 * Scene node with a dirty flag. World matrices are only recomposed when a node
 * (or an ancestor) actually changed, so a static 2 000-node world costs zero
 * matrix math per frame and animated objects cost exactly one composition each.
 */
export class SceneNode {
  constructor({
    name = 'node',
    mesh = null,
    material = null,
    position = [0, 0, 0],
    scale = [1, 1, 1],
    rotation = [0, 0, 0, 1],
  } = {}) {
    this.name = name;
    this.mesh = mesh;
    this.material = material;
    this.position = Float32Array.from(position);
    this.scale = Float32Array.from(scale);
    this.rotation = Float32Array.from(rotation);
    this.parent = null;
    this.children = [];
    this.localMatrix = mat4.create();
    this.worldMatrix = mat4.create();
    this.dirty = true;
  }

  setPosition(x, y, z) {
    this.position[0] = x;
    this.position[1] = y;
    this.position[2] = z;
    this.dirty = true;
    return this;
  }

  setScale(x, y, z) {
    this.scale[0] = x;
    this.scale[1] = y;
    this.scale[2] = z;
    this.dirty = true;
    return this;
  }

  /** Yaw-only rotation keeps the animation path to a couple of trig calls. */
  setRotationY(angle) {
    const half = angle * 0.5;
    this.rotation[0] = 0;
    this.rotation[1] = Math.sin(half);
    this.rotation[2] = 0;
    this.rotation[3] = Math.cos(half);
    this.dirty = true;
    return this;
  }
}

export class Scene {
  constructor() {
    this.roots = [];
    this.nodeCount = 0;
    this.updates = 0;
  }

  add(node, parent = null) {
    if (parent) {
      parent.children.push(node);
      node.parent = parent;
    } else {
      this.roots.push(node);
    }
    this.nodeCount += 1;
    node.dirty = true;
    return node;
  }

  /** Lazy world-matrix refresh. `updates` reports how many nodes recomposed. */
  updateWorldMatrices() {
    this.updates = 0;

    const walk = (node, parentWorld, parentChanged) => {
      let changed = parentChanged;

      if (node.dirty || parentChanged) {
        if (node.dirty) {
          mat4.compose(node.localMatrix, node.position, node.rotation, node.scale);
        }
        if (parentWorld) mat4.multiply(node.worldMatrix, parentWorld, node.localMatrix);
        else node.worldMatrix.set(node.localMatrix);
        node.dirty = false;
        this.updates += 1;
        changed = true;
      }

      const children = node.children;
      for (let i = 0; i < children.length; i += 1) walk(children[i], node.worldMatrix, changed);
    };

    for (let i = 0; i < this.roots.length; i += 1) walk(this.roots[i], null, false);
  }
}
