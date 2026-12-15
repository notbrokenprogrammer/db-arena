// WebGL 1. Both models share one context, program and orthographic projection.
// The two studio strip lights and the iridescent reflection are procedural.
const palettes = {
  lagoon: { dark: "#133d48", ink: "#0b2031", hot: "#00baa9", ice: "#83ffeb" },
  apricot: { dark: "#562f38", ink: "#261f2c", hot: "#ff6f4a", ice: "#ffd7a3" },
  iris: { dark: "#362c69", ink: "#191e38", hot: "#9370fb", ice: "#e2d4ff" },
  night: { dark: "#142d57", ink: "#081122", hot: "#228dff", ice: "#86efff" },
};
const pi = Math.PI,
  { sin, cos, hypot } = Math;
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const add = (a, b) => a.map((v, i) => v + b[i]),
  sub = (a, b) => a.map((v, i) => v - b[i]),
  mul = (a, n) => a.map((v) => v * n);
const unit = (a) => mul(a, 1 / (hypot(...a) || 1));
const cross = ([x, y, z], [i, j, k]) => [
  y * k - z * j,
  z * i - x * k,
  x * j - y * i,
];
const mult = (a, b) =>
  Array.from(
    { length: 16 },
    (_, i) =>
      a[i % 4] * b[i - (i % 4)] +
      a[4 + (i % 4)] * b[i - (i % 4) + 1] +
      a[8 + (i % 4)] * b[i - (i % 4) + 2] +
      a[12 + (i % 4)] * b[i - (i % 4) + 3],
  );
const mv = (x = 0, y = 0, z = 0) => [
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  x,
  y,
  z,
  1,
];
const rx = (a) => [
  1,
  0,
  0,
  0,
  0,
  cos(a),
  sin(a),
  0,
  0,
  -sin(a),
  cos(a),
  0,
  0,
  0,
  0,
  1,
];
const ry = (a) => [
  cos(a),
  0,
  -sin(a),
  0,
  0,
  1,
  0,
  0,
  sin(a),
  0,
  cos(a),
  0,
  0,
  0,
  0,
  1,
];
const rz = (a) => [
  cos(a),
  sin(a),
  0,
  0,
  -sin(a),
  cos(a),
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
];
const matrix = (...a) => a.reduce(mult);

const vert = `
attribute vec3 coord,normal;
attribute vec2 uv;
uniform mat4 model; uniform vec2 projection;
varying vec3 N,P;
varying vec2 tex;
void main(){
 vec4 wp=model*vec4(coord,1.); P=wp.xyz; N=mat3(model)*normal; tex=uv;
 gl_Position=vec4(projection*P.xy,-P.z/18.,1.);
}`;
const frag = `
precision highp float;
varying vec3 N,P;
varying vec2 tex;
uniform vec3 base,hot,ice;
uniform float metal,chrom,effect;
uniform sampler2D ink;
float band(float x,float edge,float spread){return exp(-pow(abs((x-edge)/spread),2.));}
void main(){
 vec3 n=normalize(N); vec3 v=normalize(vec3(-P.xy*.035,1.));vec3 r=reflect(-v,n);
 vec3 key=normalize(vec3(-.72,.87,.94));
 float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
 float ao=smoothstep(-2.,1.6,P.y);
 float kd=.56+.07*ao+.43*max(dot(n,key),0.)+.12*max(dot(n,normalize(vec3(.8,.3,1.))),0.);
 vec3 diff=base*kd*.925+vec3(.017,.027,.049);
 vec3 sky=mix(vec3(.026,.06,.12),ice,.11+.44*smoothstep(-.4,.75,r.y));
 float grad=r.y+.22*r.x-.13*r.z;
 float window=smoothstep(.22,.38,grad)*(1.-smoothstep(.65,.97,grad));
 float rail=band(r.x+.19*r.y,-.74,.058)+band(r.x-.35*r.y,.84,.065);
 vec3 light=vec3(.4,.5,.75)*band(grad,-.64,.15)+vec3(1.,.96,.89)*band(grad,.43,.075)+vec3(.78,.97,1.)*rail;
 vec3 studio=sky*.56+hot*(.42+.3*r.x)*band(grad,-.22,.19)+.74*window+light;
 vec3 paint=mix(diff+studio*.095,studio*(base*.61+.47)+base*.21,metal);
 paint+=rim*(vec3(.83,.94,1.)*.45+ice*.22);
 paint+=vec3(.84,.9,1.)*(pow(max(dot(r,key),0.),26.)*.44+pow(max(dot(r,normalize(vec3(.92,.9,-.3))),0.),52.)*.74);
 if(chrom>.5){
 float q=r.y+.35*r.x+.32*sin(r.z*3.+P.x);
 vec3 tint=mix(hot,ice,.5+.48*sin(r.x*4.+P.y));
 vec3 iris=mix(vec3(.43,.23,.85),tint,smoothstep(-.75,.65,r.x+.16*r.z));
 paint=mix(vec3(.028,.04,.13),iris,.24+.63*band(q,-.22,.32));
 paint+=.47*studio+.54*iris*band(q,.71,.46)+vec3(.8,.88,1.)*band(q,.48,.13);
 paint+=ice*.72*band(q,-.84,.041)+vec3(1.,.8,.6)*band(q,-.95,.069)+.56*rim; paint*=.86;
 }
 if(effect>.5){ vec4 label=texture2D(ink,tex);paint=mix(paint,label.rgb,label.a);}
 gl_FragColor=vec4(paint,1.);
}`;

export function createScene(gl) {
  const program = gl.createProgram();
  function compile(kind, source) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  compile(gl.VERTEX_SHADER, vert);
  compile(gl.FRAGMENT_SHADER, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const uniforms = {};
  for (const name of [
    "base",
    "hot",
    "ice",
    "model",
    "metal",
    "chrom",
    "effect",
    "projection",
  ])
    uniforms[name] = gl.getUniformLocation(program, name);
  const attrs = ["coord", "normal", "uv"].map((k) =>
    gl.getAttribLocation(program, k),
  );
  attrs.forEach((a) => gl.enableVertexAttribArray(a));
  // Each patch contributes a rectangular grid of positions, normals and UVs.
  function mesh() {
    const data = [],
      ids = [];
    function patch(w, h, at) {
      const start = data.length / 8;
      for (let j = 0; j <= h; j++)
        for (let i = 0; i <= w; i++) {
          data.push(...at(i, j));
          if (j < h && i < w) {
            const k = start + j * (w + 1) + i;
            ids.push(k, k + 1, k + w + 1, k + 1, k + w + 2, k + w + 1);
          }
        }
    }
    function finish() {
      const b = gl.createBuffer(),
        e = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e);
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        new Uint16Array(ids),
        gl.STATIC_DRAW,
      );
      return { b, e, count: ids.length };
    }
    return { patch, finish };
  }
  const shapes = new Map();
  // Round the edges of a box by projecting its faces onto a smaller core.
  function brick(w, h, d, r, taper = 0) {
    const key = [w, h, d, r, taper].join("/");
    if (shapes.has(key)) return shapes.get(key);
    const b = mesh(),
      half = [w / 2, h / 2, d / 2],
      flat = half.map((v) => Math.max(0, v - r));
    const u = half.map((v) => [
      -v,
      -v + r * 0.25,
      -v + r * 0.5,
      -v + r * 0.75,
      -v + r,
      v - r,
      v - r * 0.75,
      v - r * 0.5,
      v - r * 0.25,
      v,
    ]);
    for (let f = 0; f < 3; f++)
      for (const s of [-1, 1]) {
        b.patch(9, 9, (i, j) => {
          let a = [];
          a[f] = s * half[f];
          a[(f + 1) % 3] = u[(f + 1) % 3][i];
          a[(f + 2) % 3] = u[(f + 2) % 3][j];
          const c = a.map((v, k) => Math.min(flat[k], Math.max(-flat[k], v))),
            n = unit(sub(a, c)),
            p = add(c, mul(n, r));
          const k = 1 - taper * (0.5 + p[2] / d);
          p[0] *= k;
          p[1] *= k;
          n[2] += taper * (Math.abs(n[0]) + Math.abs(n[1])) * 0.62;
          return [
            ...p,
            ...n,
            f === 2 && s > 0 ? p[0] / w + 0.5 : 0,
            f === 2 && s > 0 ? 0.5 - p[1] / h : 0,
          ];
        });
      }
    const m = b.finish();
    shapes.set(key, m);
    return m;
  }
  // Sweep the circular cross-section of the metal tube along the knot.
  function tube(fn, width, steps, segments) {
    const b = mesh();
    b.patch(segments, steps, (i, j) => {
      const t = j / steps,
        p = fn(t),
        dir = unit(sub(fn(t + 0.0001), fn(t - 0.0001)));
      const axis = unit(cross(dir, [0, 0, 1])),
        side = unit(cross(dir, axis));
      const n = add(
        mul(axis, cos((i * 2 * pi) / segments)),
        mul(side, sin((i * 2 * pi) / segments)),
      );
      return [...add(p, mul(n, width)), ...n, 0, 0];
    });
    return b.finish();
  }
  const textures = new Map();
  function decal(id, paint) {
    if (textures.has(id)) return textures.get(id);
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");
    ctx.scale(2 / 3, 2 / 3);
    paint(ctx);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    textures.set(id, t);
    return t;
  }
  const none = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, none);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array(4),
  );
  function draw(geo, M, color, metal = 0, tex = null, chrome = false) {
    gl.uniformMatrix4fv(uniforms.model, false, M);
    gl.uniform3fv(uniforms.base, rgb(color));
    gl.uniform1f(uniforms.metal, metal);
    gl.uniform1f(uniforms.chrom, chrome ? 1 : 0);
    gl.uniform1f(uniforms.effect, tex ? 1 : 0);
    gl.bindTexture(gl.TEXTURE_2D, tex || none);
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.b);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, geo.e);
    for (let i = 0; i < 3; i++)
      gl.vertexAttribPointer(
        attrs[i],
        i === 2 ? 2 : 3,
        gl.FLOAT,
        false,
        32,
        i * 12,
      );
    gl.drawElements(gl.TRIANGLES, geo.count, gl.UNSIGNED_SHORT, 0);
  }
  const box = (m, d, c, metal = 0, tex = null) =>
    draw(brick(...d), m, c, metal, tex);
  const pulse = (t, center, width) =>
    Math.exp(-((t - center) ** 2) / (width * width));

  function keytop(label, light) {
    return decal(label + light, (g) => {
      g.fillStyle = g.strokeStyle = light ? "#faffff" : "#10354b";
      g.font = "bold 318px Arial";
      g.textBaseline = "middle";
      g.textAlign = "center";
      if (label === "Enter") {
        g.scale(1, 2.025);
        g.font = "bold 103px Arial";
        g.fillText("Enter", 291, 199);
        g.lineWidth = 17;
        g.lineJoin = "round";
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(571, 146);
        g.lineTo(571, 210);
        g.lineTo(480, 210);
        g.moveTo(505, 180);
        g.lineTo(476, 210);
        g.lineTo(505, 240);
        g.stroke();
      } else if (label === ">_") {
        g.lineJoin = "round";
        g.lineCap = "round";
        g.lineWidth = 39;
        g.beginPath();
        g.moveTo(255, 298);
        g.lineTo(344, 379);
        g.lineTo(255, 464);
        g.moveTo(395, 466);
        g.lineTo(511, 466);
        g.stroke();
      } else g.fillText(label, 384, 413);
    });
  }
  function keys(t, x, y, act, palette) {
    const { dark, ink, hot: col, ice } = palette;

    const base = matrix(
      mv(0.11, -0.06 + 0.066 * sin(t * 1.55)),
      rx(-0.65 + 0.11 * y),
      ry(-0.32 + 0.115 * x + 0.05 * sin(0.84 * t)),
      rz(0.22 + 0.03 * sin(0.59 * t)),
    );
    const part = (...p) => mult(base, mv(...p));
    box(part(0, 0, -0.41), [5.81, 4.03, 0.51, 0.245], dark, 0.28);
    box(part(0, 0, -0.252), [5.78, 4.02, 0.16, 0.079], ice, 0.12);
    box(part(0, 0, -0.1), [5.82, 4.05, 0.34, 0.166], col, 0.41);
    box(part(0, 0, 0.03), [5.61, 3.83, 0.24, 0.115], ink, 0.14);
    const timer = act >= 0 ? act : (t + 2.7) % 4.8;
    const list = [
      [-1.765, 0.879, 1.67, "S"],
      [0, 0.879, 1.67, "Q"],
      [1.765, 0.879, 1.67, "L"],
      [-1.765, -0.879, 1.67, ">_"],
      [0.883, -0.879, 3.43, "Enter"],
    ];
    list.forEach(([a, b, w, s], i) => {
      const press = pulse(timer, [0.3, 0.65, 1, 1.83, 1.48][i], 0.142);
      const cap = (z) => part(a, b, z - press * 0.245);
      box(part(a, b, 0.163), [w - 0.05, 1.61, 0.14, 0.069], "#061522", 0.06);
      box(part(a, b, 0.215), [w - 0.45, 1.23, 0.26, 0.12], ice, 0.12);
      const finish = i === 3 ? dark : i === 4 ? col : "#d4e5ed";
      box(
        cap(0.669),
        [w, 1.669, 0.815, 0.209, 0.118],
        finish,
        i === 3 ? 0.22 : 0.055,
      );
      box(
        cap(0.995),
        [w * 0.893, 1.483, 0.291, 0.144],
        i === 3 ? ink : i === 4 ? col : "#f1f8fb",
        0.01,
        keytop(s, i > 2),
      );
    });
  }
  let knot;
  function makeKnot() {
    return tube(
      (f) => {
        const a = f * 2 * pi;
        return [
          0.775 * (sin(a) + 2 * sin(2 * a)),
          0.775 * (cos(a) - 2 * cos(2 * a)),
          0.88 * sin(3 * a),
        ];
      },
      0.403,
      260,
      40,
    );
  }
  function liquid(t, x, y, act, palette) {
    knot ??= makeKnot();
    const phase =
      act >= 0 ? pi * 2 * (0.5 - 0.5 * cos(pi * Math.min(1, act / 2.1))) : 0;
    const k = matrix(
      mv(0, -0.14 + 0.068 * cos(1.66 * t), 0),
      rx(-0.23 + 0.46 * y + 0.17 * cos(0.6 * t)),
      ry(0.24 + 0.54 * x + 0.34 * sin(t * 0.7) + phase),
      rz(0.48 + t * 0.125),
    );
    draw(knot, k, palette.hot, 0.95, null, true);
  }

  return function drawScene(kind, theme, time, x, y, action) {
    const palette = palettes[theme];
    const keyboard = kind === "keys";
    const width = gl.drawingBufferWidth,
      height = gl.drawingBufferHeight;
    const scale =
      Math.min(width / (keyboard ? 7.2 : 5.95), height / 5.934) *
      (keyboard ? 0.891 : 0.91);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(
      uniforms.projection,
      (2 * scale) / width,
      (2 * scale) / height,
    );
    gl.uniform3fv(uniforms.hot, rgb(palette.hot));
    gl.uniform3fv(uniforms.ice, rgb(palette.ice));
    const render = keyboard ? keys : liquid;
    render(time, x, y, action, palette);
  };
}

// Share one canvas between consecutive lessons. Only draw while the model is visible.
export function makeFigure() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", {
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  let scene = createScene(gl);
  let host, theme, kind, ready;
  let x = 0,
    y = 0,
    dx = 0,
    dy = 0,
    time = 0,
    action = -1;
  let handle = 0,
    last = 0,
    visible = false;
  function frame(now) {
    if (now - last > 32) {
      const dt = Math.min(0.09, (now - last) / 1000);
      last = now;
      x += (dx - x) * 0.18;
      y += (dy - y) * 0.18;
      time += dt;
      if (action >= 0) {
        action += dt;
        if (action > 2.1) action = -1;
      }
      scene(kind, theme, time, x, y, action);
    }
    handle = requestAnimationFrame(frame);
  }
  function refresh() {
    cancelAnimationFrame(handle);
    if (!host || document.hidden || !visible || gl.isContextLost()) return;
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(
      1152 / Math.max(w, h),
      Math.max(1.5, Math.min(window.devicePixelRatio, 2)),
    );
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    scene(kind, theme, time, x, y, action);
    last = performance.now();
    ready(true);
    handle = requestAnimationFrame(frame);
  }
  const size = new ResizeObserver(refresh);
  const view = new IntersectionObserver(([entry]) => {
    if (entry.target !== host) return;
    visible = entry.isIntersecting;
    refresh();
  });
  function point(event) {
    const rect = host.getBoundingClientRect();
    dx = (2 * (event.clientX - rect.x)) / rect.width - 1;
    dy = (2 * (event.clientY - rect.y)) / rect.height - 1;
  }
  function leave() {
    dx = dy = 0;
  }
  function play() {
    if (action < 0) action = 0;
  }
  function detach() {
    cancelAnimationFrame(handle);
    size.disconnect();
    view.disconnect();
    document.removeEventListener("visibilitychange", refresh);
    if (host) {
      host.removeEventListener("pointermove", point);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("click", play);
    }
    canvas.remove();
    ready = host = null;
    visible = false;
  }
  canvas.onwebglcontextlost = (e) => {
    e.preventDefault();
    cancelAnimationFrame(handle);
    ready?.(false);
  };
  canvas.onwebglcontextrestored = () => {
    scene = createScene(gl);
    refresh();
  };
  return {
    attach(node, model, color, onReady) {
      host = node;
      kind = model;
      theme = color;
      ready = onReady;
      time = x = y = dx = dy = 0;
      action = -1;
      host.append(canvas);
      host.addEventListener("pointermove", point);
      host.addEventListener("pointerleave", leave);
      host.addEventListener("click", play);
      document.addEventListener("visibilitychange", refresh);
      size.observe(host);
      view.observe(host);
    },
    detach,
    close() {
      detach();
      canvas.onwebglcontextlost = canvas.onwebglcontextrestored = null;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
