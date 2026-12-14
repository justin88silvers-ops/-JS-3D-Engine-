/** View-frustum planes extracted from a view-projection matrix. */
export class Frustum {
  constructor() {
    this.planes = new Float32Array(24);
  }

  fromMatrix(matrix) {
    const planes = this.planes;

    const set = (index, a, b, c, d) => {
      const length = Math.hypot(a, b, c) || 1;
      planes[index * 4] = a / length;
      planes[index * 4 + 1] = b / length;
      planes[index * 4 + 2] = c / length;
      planes[index * 4 + 3] = d / length;
    };

    const row = (i) => [matrix[i], matrix[4 + i], matrix[8 + i], matrix[12 + i]];
    const r0 = row(0);
    const r1 = row(1);
    const r2 = row(2);
    const r3 = row(3);

    set(0, r3[0] + r0[0], r3[1] + r0[1], r3[2] + r0[2], r3[3] + r0[3]);
    set(1, r3[0] - r0[0], r3[1] - r0[1], r3[2] - r0[2], r3[3] - r0[3]);
    set(2, r3[0] + r1[0], r3[1] + r1[1], r3[2] + r1[2], r3[3] + r1[3]);
    set(3, r3[0] - r1[0], r3[1] - r1[1], r3[2] - r1[2], r3[3] - r1[3]);
    set(4, r3[0] + r2[0], r3[1] + r2[1], r3[2] + r2[2], r3[3] + r2[3]);
    set(5, r3[0] - r2[0], r3[1] - r2[1], r3[2] - r2[2], r3[3] - r2[3]);
    return this;
  }

  intersectsSphere(x, y, z, radius) {
    const planes = this.planes;
    for (let i = 0; i < 6; i += 1) {
      const distance = planes[i * 4] * x + planes[i * 4 + 1] * y + planes[i * 4 + 2] * z + planes[i * 4 + 3];
      if (distance < -radius) return false;
    }
    return true;
  }
}
