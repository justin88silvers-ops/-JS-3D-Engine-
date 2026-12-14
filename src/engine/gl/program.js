/** Thin shader program wrapper with cached uniform locations. */
export class Program {
  constructor(gl, vertexSource, fragmentSource) {
    this.gl = gl;
    const vertexShader = compile(gl, gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Shader link failed: ${log}`);
    }

    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    this.program = program;
    this.locations = new Map();
  }

  use() {
    this.gl.useProgram(this.program);
    return this;
  }

  location(name) {
    let location = this.locations.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(this.program, name);
      this.locations.set(name, location);
    }
    return location;
  }

  int(name, value) {
    this.gl.uniform1i(this.location(name), value);
    return this;
  }

  float(name, value) {
    this.gl.uniform1f(this.location(name), value);
    return this;
  }

  vec2(name, x, y) {
    this.gl.uniform2f(this.location(name), x, y);
    return this;
  }

  vec3(name, value) {
    this.gl.uniform3f(this.location(name), value[0], value[1], value[2]);
    return this;
  }

  mat4(name, value) {
    this.gl.uniformMatrix4fv(this.location(name), false, value);
    return this;
  }

  texture(name, unit, texture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.location(name), unit);
    return this;
  }
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`${type === gl.VERTEX_SHADER ? 'Vertex' : 'Fragment'} shader failed: ${log}`);
  }
  return shader;
}
