/**
 * The fog on the first screen (components/Fog.js), drawn with plain WebGL in one call. A dot is 16 bytes that never
 * change; where it is and how bright is worked out in the vertex shader, so a frame costs a few uniforms.
 *
 * Nothing here touches the page: it runs in a worker (fog.worker.js), because creating the context and compiling the
 * shader hold their thread for a quarter of a second or more. The page reports its layout and pointer.
 */

const DOTS = 70000;
const DOTS_PHONE = 26000;
const MAX_DPR = 1.5; // soft dots gain nothing from more pixels
const MIN_FRAME = 11; // ms: 60-90 frames a second are enough, also on a 144 Hz screen
const SLOW_FRAME = 24; // ms; a device that keeps missing this gets fewer dots
const STILL_AT = 9; // the moment the still frame shows, seconds
const BYTES = 16;

const VERTEX = `
precision highp float;
attribute vec3 aAt;     // place along the knot; in the open air, across and into the depth
attribute vec2 aRandom;
attribute vec3 aDir;    // a random direction

uniform float uTime, uForm, uFade, uScale, uDpr;
uniform vec2 uHalf;     // half the canvas, CSS px
uniform vec2 uCenter;   // middle of the fog from the middle of the canvas, CSS px, y down
uniform vec4 uText;     // the words: left, top, right, bottom, CSS px
uniform vec3 uPointer;  // x, y, strength
uniform mat3 uTurn;

varying float vLight;
varying float vEdge;

const float FOCAL = 3.4;

void main() {
  // In the open air: evenly over the whole canvas, whatever its shape, at any depth.
  float z = mix(-0.8, 2.6, aAt.z);
  vec2 across = vec2(aAt.y, fract(aAt.x * 7.0)) * 2.0 - 1.0;
  vec3 air = vec3((across * uHalf * 1.15 - uCenter) * (FOCAL + z) / (FOCAL * uScale), z) + aDir * 0.2 * aRandom.x;
  float airLight = (0.14 + 0.2 * aRandom.y) * exp(-max(z, 0.0) * 0.2);

  // On the knot.
  float t = (aAt.x + uTime * 0.004) * 6.2831853;
  float r = 1.0 + 0.42 * cos(3.0 * t);
  vec3 knot = uTurn * (vec3(r * cos(2.0 * t), r * sin(2.0 * t), 0.67 * sin(3.0 * t)) + aDir * 0.14);
  float near = clamp((1.75 - knot.z) / 3.2, 0.0, 1.0);
  float knotLight = near * near * (0.3 + 0.75 * aRandom.y);

  // In between, each dot at its own stage, carried by slow air. A third never leave it: they fill the screen.
  float form = clamp(uForm * 1.6 - 0.39 * fract(aAt.x) - 0.21 * aRandom.y, 0.0, 1.0);
  form = form * form * (3.0 - 2.0 * form) * smoothstep(0.25, 0.45, aRandom.x);
  float loose = max(4.0 * form * (1.0 - form), 1.0 - form);
  vec3 p = mix(air, knot, form) + aDir * loose * (0.12 + 0.3 * aRandom.x);
  p += loose * (0.2 * sin(p.yzx * 1.9 + uTime * vec3(0.21, 0.26, 0.18)) + 0.07 * sin(p.zxy * 5.1 - uTime * vec3(0.33, 0.24, 0.29)));

  // The open air gathers in banks.
  p.xy += (1.0 - form) * 0.26 * sin(p.yx * vec2(2.1, 1.7) + uTime * vec2(0.09, -0.07) + p.z);

  // Wisps: a slow pattern of thick and thin air.
  float wisp = sin(p.x * 2.3 + 1.6 * sin(p.y * 1.9 + uTime * 0.17) + uTime * 0.12)
    * sin(p.y * 2.9 + 1.4 * sin(p.x * 1.6 + p.z * 1.8 - uTime * 0.14));
  wisp = smoothstep(-0.75, 0.9, wisp);
  float light = uFade * mix(airLight, knotLight, form) * (0.1 + 2.1 * wisp * wisp);

  float w = max(FOCAL + p.z, 0.2);
  float persp = FOCAL / w;
  vec2 px = uCenter + p.xy * uScale * persp;

  // The pointer parts the fog.
  vec2 away = px - uPointer.xy;
  float reach = uPointer.z * exp(-dot(away, away) / 16000.0);
  px += (away + 0.5 * vec2(-away.y, away.x)) * reach * 0.55 * (0.5 + aRandom.x);
  light *= 1.0 + reach;

  // Dots step back in front of the words and fade out at the bottom edge.
  vec2 inside = smoothstep(uText.xy - 40.0, uText.xy + 30.0, px)
    * (1.0 - smoothstep(uText.zw - vec2(60.0, 0.0), uText.zw + vec2(170.0, 80.0), px));
  light *= 1.0 - 0.93 * inside.x * inside.y;
  light *= clamp((uHalf.y - px.y) / 90.0, 0.0, 1.0);
  light *= mix(0.4, 1.0, smoothstep(50.0, 130.0, px.y + uHalf.y)); // the nav

  // Fine grain, and one dot in a hundred a large faint blur: the softness of the fog.
  float soft = step(0.99, aRandom.x) * smoothstep(0.2, 0.7, form);
  float sharp = (0.8 + 0.75 * aRandom.y * aRandom.y * (0.3 + 0.7 * form)) * min(persp, 1.5);
  float size = mix(sharp + max(abs(p.z + 0.4) - 0.6, 0.0) * 0.5 * form, 46.0, soft);
  vLight = mix(min(light * 1.5, 1.2) * sharp / size, light * 0.035, soft);
  vEdge = mix(3.0, 1.0, soft);

  gl_PointSize = max(size * uDpr, 1.0);
  gl_Position = vLight < 0.008 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(px.x / uHalf.x, -px.y / uHalf.y, 0.0, 1.0);
}`;

const FRAGMENT = `
precision mediump float;
varying float vLight;
varying float vEdge;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float fade = clamp((1.0 - 4.0 * dot(d, d)) * vEdge, 0.0, 1.0);
  gl_FragColor = vec4(vec3(vLight * fade * fade), 1.0);
}`;

/** Evenly spread instead of random, so there are no clumps and any first N dots are even too. */
function buildDots(count) {
  const buffer = new ArrayBuffer(count * BYTES);
  const at = new Uint16Array(buffer);
  const dir = new Int8Array(buffer);
  const g = 1.2207440846057596; // root of x^4 = x + 1: the best step for three dimensions
  for (let i = 0; i < count; i++) {
    const o = i * (BYTES / 2);
    at[o] = ((i / g) % 1) * 65535;
    at[o + 1] = ((i / g ** 2) % 1) * 65535;
    at[o + 2] = ((i / g ** 3) % 1) * 65535;
    at[o + 3] = Math.random() * 65535;
    at[o + 4] = Math.random() * 65535;
    const z = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    dir[i * BYTES + 10] = s * Math.cos(a) * 127;
    dir[i * BYTES + 11] = s * Math.sin(a) * 127;
    dir[i * BYTES + 12] = z * 127;
  }
  return buffer;
}

function compile(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const uniform = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i);
    uniform[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniform };
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => x * x * (3 - 2 * x);

/**
 * Starts the fog on `canvas` (an element or an OffscreenCanvas) and returns what the page can tell it, or null
 * without WebGL. `still`: one frame, no motion. `background`: the page's colour as [r, g, b], 0..1.
 */
export function createFog(canvas, { still, phone, background }) {
  const options = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" };
  let gl = canvas.getContext("webgl", { ...options, failIfMajorPerformanceCaveat: true });
  if (!gl) {
    still = true; // drawn by the processor: once is fine, every frame is not
    gl = canvas.getContext("webgl", options);
  }
  if (!gl) return null;

  const total = phone ? DOTS_PHONE : DOTS;
  let count = total;
  let uniform = null; // null while there is no context
  let program = null;
  let buffer = null;

  const setup = () => {
    const built = compile(gl);
    if (!built) return false;
    ({ program, uniform } = built);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, buildDots(total), gl.STATIC_DRAW);
    for (const [name, size, type, offset] of [
      ["aAt", 3, gl.UNSIGNED_SHORT, 0],
      ["aRandom", 2, gl.UNSIGNED_SHORT, 6],
      ["aDir", 3, gl.BYTE, 10],
    ]) {
      const location = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, type, true, BYTES, offset);
    }
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(...background, 1);
    return true;
  };

  let time = still ? STILL_AT : 0;
  let box = null; // the last layout
  let visible = false;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, power: 0 };

  const draw = () => {
    if (!uniform || !box) return;
    const angle = 0.35 + time * 0.05;
    const [sy, cy, sx, cx] = [Math.sin(angle), Math.cos(angle), Math.sin(0.95), Math.cos(0.95)];
    gl.uniform1f(uniform.uTime, time);
    gl.uniform1f(uniform.uForm, 0.59 - 0.08 * Math.cos(time * 0.24));
    gl.uniform1f(uniform.uFade, ease(clamp01(time / 2.5)));
    gl.uniform3f(uniform.uPointer, pointer.x, pointer.y, pointer.power);
    gl.uniformMatrix3fv(uniform.uTurn, false, [cy, sy * sx, -sy * cx, 0, cx, sx, sy, -cy * sx, cy * cx]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, count);
  };

  const place = () => {
    if (!uniform || !box) return;
    canvas.width = Math.round(box.width * box.dpr);
    canvas.height = Math.round(box.height * box.dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(uniform.uDpr, box.dpr);
    gl.uniform2f(uniform.uHalf, box.width / 2, box.height / 2);
    gl.uniform2f(uniform.uCenter, box.x, box.y);
    gl.uniform1f(uniform.uScale, box.scale);
    gl.uniform4f(uniform.uText, ...box.text);
    draw();
  };

  let frame = 0;
  let last = 0;
  let slow = 0;
  const tick = (now) => {
    frame = requestAnimationFrame(tick);
    const ms = last ? now - last : 16;
    if (ms < MIN_FRAME) return;
    last = now;
    const dt = Math.min(ms / 1000, 0.05); // a pause in another tab is not a jump
    time += dt;
    slow = ms > SLOW_FRAME ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && count > total * 0.4) {
      slow = 0;
      count = Math.round(count * 0.7);
    }
    const follow = Math.min(1, dt * 7);
    pointer.x += (pointer.tx - pointer.x) * follow;
    pointer.y += (pointer.ty - pointer.y) * follow;
    pointer.power *= Math.exp(-dt * 0.9);
    draw();
  };
  const run = () => {
    const on = visible && !still && Boolean(uniform);
    if (on === Boolean(frame)) return;
    if (on) frame = requestAnimationFrame(tick);
    else {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }
  };

  if (!setup()) return null;
  const onLost = (e) => {
    e.preventDefault(); // asks the browser to give the context back
    uniform = null;
    run();
  };
  const onRestored = () => {
    if (!setup()) return;
    place();
    run();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  return {
    /** `x, y`: middle of the fog from the middle of the canvas; `text`: the words' box from there. All in CSS px. */
    layout(next) {
      box = { ...next, dpr: Math.min(next.dpr, MAX_DPR) };
      place();
    },
    visible(on) {
      visible = on;
      run();
    },
    pointer([x, y]) {
      pointer.tx = x;
      pointer.ty = y;
      if (pointer.power < 0.05) {
        pointer.x = x;
        pointer.y = y;
      }
      pointer.power = Math.min(1, pointer.power + 0.08);
    },
    dispose() {
      visible = false;
      run();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
