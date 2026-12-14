/**
 * GLSL ES 3.00 sources. Everything lives in this module so the renderer needs
 * no network fetches and shaders can be composed from shared chunks.
 */

const SKY = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;

// Analytic dusk sky. Doubles as the image-based-lighting source: softness
// widens the sun highlight to fake roughness-filtered reflections.
vec3 skyColor(vec3 dir, float softness) {
  float height = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 horizon = vec3(0.52, 0.28, 0.18);
  vec3 zenith = vec3(0.018, 0.042, 0.095);
  vec3 below = vec3(0.008, 0.011, 0.018);

  vec3 color = mix(horizon, zenith, pow(height, 0.62));
  color = mix(below, color, smoothstep(-0.03, 0.24, dir.y));

  float sun = max(dot(normalize(dir), normalize(uSunDir)), 0.0);
  float core = pow(sun, mix(1400.0, 8.0, softness));
  float halo = pow(sun, mix(70.0, 2.0, softness)) * 0.22;
  color += uSunColor * (core * 2.6 + halo);
  return color;
}
`;

export const meshVS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aInstance0;
layout(location = 4) in vec4 aInstance1;
layout(location = 5) in vec4 aInstance2;
layout(location = 6) in vec4 aInstance3;
layout(location = 7) in vec4 aInstanceTint;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uLightViewProj;
uniform int uInstanced;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUV;
out vec4 vTint;
out vec4 vShadowCoord;

void main() {
  mat4 model = uModel;
  vec4 tint = vec4(1.0, 1.0, 1.0, 0.0);
  if (uInstanced == 1) {
    model = mat4(aInstance0, aInstance1, aInstance2, aInstance3);
    tint = aInstanceTint;
  }

  vec4 worldPos = model * vec4(aPosition, 1.0);
  mat3 normalMatrix = transpose(inverse(mat3(model)));

  vWorldPos = worldPos.xyz;
  vNormal = normalize(normalMatrix * aNormal);
  vUV = aUV;
  vTint = tint;
  vShadowCoord = uLightViewProj * worldPos;
  gl_Position = uViewProj * worldPos;
}
`;

export const mainFS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUV;
in vec4 vTint;
in vec4 vShadowCoord;

uniform vec3 uCameraPos;
uniform vec3 uAlbedo;
uniform float uMetallic;
uniform float uRoughness;
uniform vec3 uEmissive;
uniform sampler2D uShadowMap;
uniform float uShadowTexel;
uniform int uShadowEnabled;
uniform float uFogDensity;

out vec4 fragColor;

${SKY}

const float PI = 3.14159265359;

float distributionGGX(float NoH, float alpha) {
  float a2 = alpha * alpha;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-6);
}

float geometrySchlickGGX(float NoV, float k) {
  return NoV / max(NoV * (1.0 - k) + k, 1e-5);
}

float geometrySmith(float NoV, float NoL, float roughness) {
  float k = roughness + 1.0;
  k = (k * k) / 8.0;
  return geometrySchlickGGX(NoV, k) * geometrySchlickGGX(NoL, k);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 envBRDFApprox(vec3 F0, float roughness, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  vec2 AB = vec2(-1.04, 1.04) * a004 + r.zw;
  return F0 * AB.x + AB.y;
}

float sampleShadow(vec3 N, vec3 L) {
  if (uShadowEnabled == 0) return 1.0;

  vec3 proj = vShadowCoord.xyz / max(vShadowCoord.w, 1e-4);
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;

  float bias = max(0.004 * (1.0 - dot(N, L)), 0.0009);
  float sum = 0.0;
  for (int x = -1; x <= 1; x += 1) {
    for (int y = -1; y <= 1; y += 1) {
      float depth = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * uShadowTexel).r;
      sum += (proj.z - bias) <= depth ? 1.0 : 0.0;
    }
  }
  return sum / 9.0;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(V + L);

  vec3 albedo = uAlbedo * vTint.rgb;
  float metallic = clamp(uMetallic, 0.0, 1.0);
  float roughness = clamp(uRoughness, 0.045, 1.0);
  vec3 F0 = mix(vec3(0.04), albedo, metallic);

  float NoV = max(dot(N, V), 1e-4);
  float NoL = max(dot(N, L), 0.0);
  float NoH = max(dot(N, H), 0.0);
  float VoH = max(dot(V, H), 0.0);

  float D = distributionGGX(NoH, roughness * roughness);
  float G = geometrySmith(NoV, NoL, roughness);
  vec3 F = fresnelSchlick(VoH, F0);

  vec3 specular = (D * G * F) / max(4.0 * NoV * NoL, 1e-4);
  vec3 kd = (vec3(1.0) - F) * (1.0 - metallic);
  vec3 diffuse = kd * albedo / PI;

  float shadow = sampleShadow(N, L);
  vec3 direct = (diffuse + specular) * uSunColor * NoL * shadow;

  // Image-based ambient: diffuse irradiance plus roughness-blurred specular.
  vec3 irradiance = skyColor(N, 1.0);
  vec3 reflection = reflect(-V, N);
  vec3 specularEnv = skyColor(reflection, roughness);
  vec3 ambient = albedo * (1.0 - metallic) * irradiance
               + specularEnv * envBRDFApprox(F0, roughness, NoV);

  vec3 color = direct + ambient;
  color += uEmissive + albedo * vTint.a * 4.0;

  float distanceToCamera = length(uCameraPos - vWorldPos);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * distanceToCamera * distanceToCamera);
  vec3 fogColor = skyColor(normalize(vWorldPos - uCameraPos), 0.85);
  color = mix(color, fogColor, clamp(fog, 0.0, 0.92));

  fragColor = vec4(color, 1.0);
}
`;

export const shadowVS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 3) in vec4 aInstance0;
layout(location = 4) in vec4 aInstance1;
layout(location = 5) in vec4 aInstance2;
layout(location = 6) in vec4 aInstance3;

uniform mat4 uLightViewProj;
uniform mat4 uModel;
uniform int uInstanced;

void main() {
  mat4 model = uModel;
  if (uInstanced == 1) model = mat4(aInstance0, aInstance1, aInstance2, aInstance3);
  gl_Position = uLightViewProj * model * vec4(aPosition, 1.0);
}
`;

export const shadowFS = /* glsl */ `#version 300 es
precision highp float;
void main() {}
`;

export const fullscreenVS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vNDC;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vNDC = p * 2.0 - 1.0;
  gl_Position = vec4(vNDC, 0.0, 1.0);
}
`;

export const skyFS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vNDC;
uniform mat4 uInvViewProj;
uniform vec3 uCameraPos;

out vec4 fragColor;

${SKY}

void main() {
  vec4 farPoint = uInvViewProj * vec4(vNDC, 1.0, 1.0);
  vec3 direction = normalize(farPoint.xyz / farPoint.w - uCameraPos);
  fragColor = vec4(skyColor(direction, 0.0), 1.0);
}
`;

export const downsampleFS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vNDC;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform int uPrefilter;
uniform float uThreshold;
uniform float uKnee;

out vec4 fragColor;

void main() {
  vec2 uv = vNDC * 0.5 + 0.5;
  vec3 color = texture(uSource, uv).rgb * 4.0;
  color += texture(uSource, uv + vec2(-uTexel.x, -uTexel.y)).rgb;
  color += texture(uSource, uv + vec2(uTexel.x, -uTexel.y)).rgb;
  color += texture(uSource, uv + vec2(-uTexel.x, uTexel.y)).rgb;
  color += texture(uSource, uv + vec2(uTexel.x, uTexel.y)).rgb;
  color /= 8.0;

  if (uPrefilter == 1) {
    float brightness = max(color.r, max(color.g, color.b));
    float soft = clamp(brightness - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-5);
    float contribution = max(soft, brightness - uThreshold) / max(brightness, 1e-5);
    color *= contribution;
  }

  fragColor = vec4(color, 1.0);
}
`;

export const upsampleFS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vNDC;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uWeight;

out vec4 fragColor;

void main() {
  vec2 uv = vNDC * 0.5 + 0.5;
  vec3 color = texture(uSource, uv).rgb * 4.0;
  color += texture(uSource, uv + vec2(-uTexel.x, 0.0)).rgb * 2.0;
  color += texture(uSource, uv + vec2(uTexel.x, 0.0)).rgb * 2.0;
  color += texture(uSource, uv + vec2(0.0, -uTexel.y)).rgb * 2.0;
  color += texture(uSource, uv + vec2(0.0, uTexel.y)).rgb * 2.0;
  color += texture(uSource, uv + vec2(-uTexel.x, -uTexel.y)).rgb;
  color += texture(uSource, uv + vec2(uTexel.x, -uTexel.y)).rgb;
  color += texture(uSource, uv + vec2(-uTexel.x, uTexel.y)).rgb;
  color += texture(uSource, uv + vec2(uTexel.x, uTexel.y)).rgb;
  fragColor = vec4(color / 16.0 * uWeight, 1.0);
}
`;

export const compositeFS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vNDC;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uTexel;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;
uniform float uTime;

out vec4 fragColor;

vec3 acesFilm(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

vec3 fxaa(vec2 uv) {
  vec3 luma = vec3(0.299, 0.587, 0.114);
  vec3 rgbNW = texture(uScene, uv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 rgbNE = texture(uScene, uv + vec2(1.0, -1.0) * uTexel).rgb;
  vec3 rgbSW = texture(uScene, uv + vec2(-1.0, 1.0) * uTexel).rgb;
  vec3 rgbSE = texture(uScene, uv + vec2(1.0, 1.0) * uTexel).rgb;
  vec3 rgbM = texture(uScene, uv).rgb;

  float lumaNW = dot(rgbNW, luma);
  float lumaNE = dot(rgbNE, luma);
  float lumaSW = dot(rgbSW, luma);
  float lumaSE = dot(rgbSE, luma);
  float lumaM = dot(rgbM, luma);

  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  if (lumaMax - lumaMin < max(0.0312, lumaMax * 0.125)) return rgbM;

  vec2 dir;
  dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  dir.y = ((lumaNW + lumaSW) - (lumaNE + lumaSE));

  float reduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.25 * 0.125, 0.0078125);
  float rcpMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
  dir = clamp(dir * rcpMin, vec2(-8.0), vec2(8.0)) * uTexel;

  vec3 rgbA = 0.5 * (
    texture(uScene, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture(uScene, uv + dir * (2.0 / 3.0 - 0.5)).rgb
  );
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture(uScene, uv + dir * -0.5).rgb +
    texture(uScene, uv + dir * 0.5).rgb
  );

  float lumaB = dot(rgbB, luma);
  if (lumaB < lumaMin || lumaB > lumaMax) return rgbA;
  return rgbB;
}

void main() {
  vec2 uv = vNDC * 0.5 + 0.5;
  vec3 color = fxaa(uv);
  color += texture(uBloom, uv).rgb * uBloomStrength;
  color *= uExposure;
  color = acesFilm(color);

  float vignette = smoothstep(1.18, 0.3, length(uv - 0.5) * 1.45);
  color *= mix(1.0, vignette, uVignette);

  color += (hash(uv * 1024.0 + uTime) - 0.5) * uGrain;
  fragColor = vec4(pow(max(color, 0.0), vec3(1.0 / 2.2)), 1.0);
}
`;
