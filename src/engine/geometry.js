/**
 * Geometry builders. Every mesh is baked into one interleaved Float32Array
 * (position xyz, normal xyz, uv) plus a typed index buffer, so uploading a mesh
 * is a single bufferData call and drawing needs one VAO bind.
 */
const STRIDE = 8;

function finish(positions, normals, uvs, indices) {
  const vertexCount = positions.length / 3;
  const vertices = new Float32Array(vertexCount * STRIDE);
  let radius = 0;

  for (let i = 0; i < vertexCount; i += 1) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    vertices[i * STRIDE] = x;
    vertices[i * STRIDE + 1] = y;
    vertices[i * STRIDE + 2] = z;
    vertices[i * STRIDE + 3] = normals[i * 3];
    vertices[i * STRIDE + 4] = normals[i * 3 + 1];
    vertices[i * STRIDE + 5] = normals[i * 3 + 2];
    vertices[i * STRIDE + 6] = uvs ? uvs[i * 2] : 0;
    vertices[i * STRIDE + 7] = uvs ? uvs[i * 2 + 1] : 0;
    const distance = Math.hypot(x, y, z);
    if (distance > radius) radius = distance;
  }

  const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array;
  return {
    vertices,
    indices: new IndexArray(indices),
    bounds: { center: [0, 0, 0], radius },
  };
}

export function translateGeometry(geometry, x, y, z) {
  const { vertices } = geometry;
  for (let i = 0; i < vertices.length; i += STRIDE) {
    vertices[i] += x;
    vertices[i + 1] += y;
    vertices[i + 2] += z;
  }
  return geometry;
}

export function buildPlane(size = 1, segments = 1) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const half = size / 2;

  for (let z = 0; z <= segments; z += 1) {
    for (let x = 0; x <= segments; x += 1) {
      positions.push((x / segments) * size - half, 0, (z / segments) * size - half);
      normals.push(0, 1, 0);
      uvs.push(x / segments, z / segments);
    }
  }

  const row = segments + 1;
  for (let z = 0; z < segments; z += 1) {
    for (let x = 0; x < segments; x += 1) {
      const a = z * row + x;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  return finish(positions, normals, uvs, indices);
}

export function buildIcosphere(radius = 1, subdivisions = 1, flat = false) {
  const t = (1 + Math.sqrt(5)) / 2;
  const vertices = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(([x, y, z]) => {
    const length = Math.hypot(x, y, z);
    return [x / length, y / length, z / length];
  });

  let triangles = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  for (let level = 0; level < subdivisions; level += 1) {
    const cache = new Map();
    const midpoint = (a, b) => {
      const key = a < b ? a * 100000 + b : b * 100000 + a;
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const va = vertices[a];
      const vb = vertices[b];
      let x = va[0] + vb[0];
      let y = va[1] + vb[1];
      let z = va[2] + vb[2];
      const length = Math.hypot(x, y, z) || 1;
      x /= length; y /= length; z /= length;
      vertices.push([x, y, z]);
      const index = vertices.length - 1;
      cache.set(key, index);
      return index;
    };

    const next = [];
    for (const [a, b, c] of triangles) {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    triangles = next;
  }

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const sphericalUv = (x, y, z) => [
    Math.atan2(z, x) / (Math.PI * 2) + 0.5,
    Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI + 0.5,
  ];

  if (flat) {
    for (const [a, b, c] of triangles) {
      const pa = vertices[a];
      const pb = vertices[b];
      const pc = vertices[c];
      const e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
      const e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1];
      let ny = e1[2] * e2[0] - e1[0] * e2[2];
      let nz = e1[0] * e2[1] - e1[1] * e2[0];
      const length = Math.hypot(nx, ny, nz) || 1;
      nx /= length; ny /= length; nz /= length;
      for (const point of [pa, pb, pc]) {
        positions.push(point[0] * radius, point[1] * radius, point[2] * radius);
        normals.push(nx, ny, nz);
        uvs.push(...sphericalUv(point[0], point[1], point[2]));
        indices.push(indices.length);
      }
    }
  } else {
    for (const point of vertices) {
      positions.push(point[0] * radius, point[1] * radius, point[2] * radius);
      normals.push(point[0], point[1], point[2]);
      uvs.push(...sphericalUv(point[0], point[1], point[2]));
    }
    for (const [a, b, c] of triangles) indices.push(a, b, c);
  }

  return finish(positions, normals, uvs, indices);
}

export function buildOctahedron(radius = 1, flat = true) {
  const base = [
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1],
  ];
  const triangles = [
    [0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4],
    [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5],
  ];

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (const [a, b, c] of triangles) {
    const pa = base[a];
    const pb = base[b];
    const pc = base[c];
    const e1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const e2 = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length; ny /= length; nz /= length;

    for (const point of [pa, pb, pc]) {
      positions.push(point[0] * radius, point[1] * radius, point[2] * radius);
      normals.push(flat ? nx : point[0], flat ? ny : point[1], flat ? nz : point[2]);
      uvs.push(0, 0);
      indices.push(indices.length);
    }
  }

  return finish(positions, normals, uvs, indices);
}

export function buildTorusKnot(radius = 1, tube = 0.3, tubularSegments = 240, radialSegments = 28) {
  const p = 2;
  const q = 3;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const pointOnCurve = (u, out) => {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const quOverP = (q / p) * u;
    const cs = Math.cos(quOverP);
    out[0] = radius * (2 + cs) * 0.5 * cu;
    out[1] = radius * (2 + cs) * 0.5 * su;
    out[2] = radius * Math.sin(quOverP) * 0.5;
    return out;
  };

  const p1 = [0, 0, 0];
  const p2 = [0, 0, 0];
  const tangent = [0, 0, 0];
  const normal = [0, 0, 0];
  const binormal = [0, 0, 0];

  for (let i = 0; i <= tubularSegments; i += 1) {
    const u = (i / tubularSegments) * p * Math.PI * 2;
    pointOnCurve(u, p1);
    pointOnCurve(u + 0.01, p2);

    tangent[0] = p2[0] - p1[0];
    tangent[1] = p2[1] - p1[1];
    tangent[2] = p2[2] - p1[2];
    normal[0] = p2[0] + p1[0];
    normal[1] = p2[1] + p1[1];
    normal[2] = p2[2] + p1[2];

    let length = Math.hypot(tangent[0], tangent[1], tangent[2]) || 1;
    tangent[0] /= length; tangent[1] /= length; tangent[2] /= length;
    length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
    normal[0] /= length; normal[1] /= length; normal[2] /= length;

    binormal[0] = tangent[1] * normal[2] - tangent[2] * normal[1];
    binormal[1] = tangent[2] * normal[0] - tangent[0] * normal[2];
    binormal[2] = tangent[0] * normal[1] - tangent[1] * normal[0];
    normal[0] = binormal[1] * tangent[2] - binormal[2] * tangent[1];
    normal[1] = binormal[2] * tangent[0] - binormal[0] * tangent[2];
    normal[2] = binormal[0] * tangent[1] - binormal[1] * tangent[0];
    length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
    normal[0] /= length; normal[1] /= length; normal[2] /= length;

    for (let j = 0; j <= radialSegments; j += 1) {
      const v = (j / radialSegments) * Math.PI * 2;
      const cx = -tube * Math.cos(v);
      const cy = tube * Math.sin(v);
      const nx = cx * normal[0] + cy * binormal[0];
      const ny = cx * normal[1] + cy * binormal[1];
      const nz = cx * normal[2] + cy * binormal[2];

      positions.push(p1[0] + nx, p1[1] + ny, p1[2] + nz);
      const nl = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nl, ny / nl, nz / nl);
      uvs.push(i / tubularSegments, j / radialSegments);
    }
  }

  const row = radialSegments + 1;
  for (let i = 1; i <= tubularSegments; i += 1) {
    for (let j = 1; j <= radialSegments; j += 1) {
      const a = row * (i - 1) + (j - 1);
      const b = row * i + (j - 1);
      const c = row * i + j;
      const d = row * (i - 1) + j;
      indices.push(a, b, d, b, c, d);
    }
  }

  return finish(positions, normals, uvs, indices);
}
