const still = matchMedia('(prefers-reduced-motion: reduce)');

/* Hero: a dot screen lit by two beams, drawn on the GPU. */
const FRAGMENT = `
precision highp float;
uniform vec2 size; uniform vec2 pointer; uniform float time; uniform float cell; uniform float glow;
float beam(float d, float w) { return exp(-d * d / (w * w)); }
vec3 light(vec2 p) {
  float bend = 0.16 * sin(p.x * 2.1 + time * 0.12) + 0.05 * sin(p.x * 4.7 - time * 0.18);
  float a = p.y - 0.62 * p.x * -1.0 - 0.72 + bend;
  float b = p.y - 0.62 * p.x * -1.0 + 0.72 + bend * 0.8 + 0.05 * sin(time * 0.15);
  vec3 warm = vec3(0.62, 0.47, 0.38), cool = vec3(0.27, 0.38, 0.5), white = vec3(0.68, 0.64, 0.6);
  vec3 c = white * (beam(a, 0.17) + beam(b, 0.19));
  c += warm * 0.6 * (beam(a + 0.17, 0.17) + beam(b - 0.19, 0.18));
  c += cool * 0.45 * (beam(a - 0.3, 0.3) + beam(b + 0.32, 0.3));
  return c;
}
void main() {
  vec2 id = floor(gl_FragCoord.xy / cell) + 0.5;
  vec2 centre = id * cell;
  vec2 p = (centre * 2.0 - size) / max(size.y, size.x * 0.62);
  vec3 c = light(p);
  /* Keep the middle dark, where the words are, and dim the light behind the wordmark. */
  vec2 n = centre * 2.0 / size - 1.0;
  float words = min(size.x * 0.5, max(cell * 52.0, size.x * 0.21));
  float open = smoothstep(0.9, 1.6, length(vec2(n.x * size.x * 0.5 / words, n.y * 0.85)));
  /* Phones have no room beside the words, so the light comes in above and below them. */
  float narrow = 1.0 - smoothstep(60.0, 90.0, size.x / cell);
  open = max(open, narrow * smoothstep(0.6, 0.92, abs(n.y)));
  c *= mix(0.04, 1.0, open);
  c *= mix(0.22, 1.0, smoothstep(0.1, 0.24, centre.y / size.x));
  c += vec3(0.24, 0.26, 0.3) * glow * exp(-pow(length(centre - pointer) / (cell * 13.0), 2.0));
  float level = clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0);
  float radius = cell * (0.1 + 0.36 * sqrt(level));
  float dot = 1.0 - smoothstep(radius - 0.8, radius + 0.8, length(gl_FragCoord.xy - centre));
  vec3 base = vec3(0.071, 0.063, 0.067);
  gl_FragColor = vec4(mix(base, base + vec3(0.05) + c, dot), 1.0);
}`;

function lightPanel(canvas, toggle) {
  const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'at');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  const [size, pointer, time, cell, glow] = ['size', 'pointer', 'time', 'cell', 'glow'].map(at);

  let clock = 4;
  let last = 0;
  let frame = 0;
  let visible = true;
  let paused = still.matches;
  let ratio = 1;
  let detail = 2;
  let late = 0;
  let ready = false;
  const target = { x: 0, y: 0, glow: 0 };
  const eased = { x: 0, y: 0, glow: 0 };

  const draw = () => {
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform2f(pointer, eased.x * ratio, canvas.height - eased.y * ratio);
    gl.uniform1f(time, clock);
    gl.uniform1f(cell, 7 * ratio);
    gl.uniform1f(glow, eased.glow);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const tick = (now) => {
    frame = requestAnimationFrame(tick);
    if (now - last < 32) return; // 30 frames a second is enough for slow light
    // A device that cannot keep up gets less detail, then a still picture.
    late = last && now - last > 55 ? late + 1 : 0;
    if (late > 3) {
      late = 0;
      if (detail > 1) {
        detail = 1;
        resize();
      } else {
        paused = true;
        update();
        return;
      }
    }
    clock += Math.min(now - last, 40) / 1000;
    last = now;
    for (const key of ['x', 'y', 'glow']) eased[key] += (target[key] - eased[key]) * 0.14;
    draw();
  };
  const update = () => {
    cancelAnimationFrame(frame);
    last = 0;
    if (ready && visible && !paused) frame = requestAnimationFrame(tick);
    toggle.classList.toggle('paused', paused);
    toggle.setAttribute('aria-label', paused ? 'Play the background' : 'Pause the background');
  };

  const resize = () => {
    ratio = Math.min(devicePixelRatio, detail);
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    gl.viewport(0, 0, canvas.width, canvas.height);
    draw();
  };
  new ResizeObserver(resize).observe(canvas);
  // The first frame is drawn at once. Movement waits until the page has settled.
  setTimeout(() => {
    ready = true;
    update();
  }, 1_500);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(canvas);
  canvas.parentElement.addEventListener('pointermove', (e) => {
    const box = canvas.getBoundingClientRect();
    Object.assign(target, { x: e.clientX - box.left, y: e.clientY - box.top, glow: 1 });
  });
  canvas.parentElement.addEventListener('pointerleave', () => (target.glow = 0));
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    paused = !paused;
    update();
  });
  still.addEventListener('change', () => {
    paused = still.matches;
    update();
  });
}
lightPanel(document.getElementById('light'), document.getElementById('motion'));

/* Example order: swap the values for ciphertext and back. */
const seal = document.getElementById('seal');
seal.addEventListener('click', () => {
  const sealed = seal.dataset.sealed !== 'true';
  seal.dataset.sealed = sealed;
  seal.querySelector('span').textContent = sealed ? 'Decrypt' : 'Encrypt';
  for (const value of document.querySelectorAll('#order b')) {
    value.innerHTML = sealed
      ? '<i class="sealed" aria-hidden="true"></i><span class="sr">Encrypted</span>'
      : `<span class="revealed">${value.dataset.value}</span>`;
  }
});

/* The showcase is already on the page as HTML. Its tabs start working shortly before it scrolls into view. */
const showcase = document.getElementById('showcase');
new IntersectionObserver(
  ([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    import('./showcase.tsx');
  },
  { rootMargin: '800px' },
).observe(showcase);
