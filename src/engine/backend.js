/** Backend capability probe surfaced in the HUD and the console. */
export function detectCapabilities(gl) {
  let renderer = 'unknown';
  try {
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch {
    renderer = 'unknown';
  }

  return {
    api: 'WebGL 2',
    webgpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
    floatTargets: !!gl.getExtension('EXT_color_buffer_float'),
    renderer,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };
}
