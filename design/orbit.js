import * as T from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export function mount(host) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 80);
  camera.position.set(0, 4.2, 9);
  camera.lookAt(0, 0, 0);
  const pmrem = new T.PMREMGenerator(renderer),
    room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.73;
  room.dispose();
  pmrem.dispose();
  const assembly = new T.Group();
  scene.add(assembly);
  const metal = (color, metalness = 0.4, roughness = 0.24) =>
    new T.MeshStandardMaterial({ color, metalness, roughness });
  const ceramic = new T.MeshPhysicalMaterial({
    color: 0x7354ff,
    metalness: 0.53,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.2,
  });
  const accent = metal(0x9581ff, 0.52),
    dark = metal(0x1d125b, 0.74, 0.29),
    rim = metal(0xb7baff, 0.86, 0.18);
  const glow = new T.MeshBasicMaterial({ color: 0x91ffe6 }),
    milk = metal(0xf4f5ff, 0.22),
    bottom = metal(0x5144bb);
  function put(parent, geometry, mat, x = 0, y = 0, z = 0) {
    const object = new T.Mesh(geometry, mat);
    parent.add(object);
    object.position.set(x, y, z);
    return object;
  }
  function ring(parent, r, thickness, h, mat) {
    const orb = put(
      parent,
      new T.TorusGeometry(r, thickness, 10, 120),
      mat,
      0,
      h,
    );
    orb.rotation.x = Math.PI / 2;
    return orb;
  }
  function lamp(color, x, y, z, intensity) {
    const l = new T.DirectionalLight(color, intensity);
    l.position.set(x, y, z);
    scene.add(l);
  }
  lamp(0xc3baff, -5, 7, 3, 2.2);
  lamp(0x78edff, 3, 1, -2, 3.8);
  lamp(0xffabe7, -5, -1, -1, 3.1);
  const cylinder = (r, h) => new T.CylinderGeometry(r, r, h, 96);
  const layers = [];
  for (let i = 0; i < 3; i++) {
    const layer = new T.Group();
    assembly.add(layer);
    layers.push(layer);
    const section = [
      [0, -0.335],
      [1.56, -0.335],
      [1.63, -0.31],
      [1.68, -0.26],
      [1.7, -0.19],
      [1.7, 0.18],
      [1.685, 0.23],
      [1.65, 0.29],
      [1.6, 0.32],
      [1.53, 0.33],
      [0, 0.33],
    ];
    put(
      layer,
      new T.LatheGeometry(
        section.map(([x, y]) => new T.Vector2(x, y)),
        128,
      ),
      ceramic,
    );
    ring(layer, 1.684, 0.015, 0.218, rim);
    ring(layer, 1.68, 0.012, -0.245, accent);
    if (i < 2) {
      put(layer, cylinder(1.48, 0.46), dark, 0, 0.49);
      ring(layer, 1.475, 0.036, 0.485, glow);
      ring(layer, 1.46, 0.013, 0.59, rim);
    }
    for (const a of [-0.5, -0.34, -0.18]) {
      const light = put(
        layer,
        new T.SphereGeometry(0.055, 16, 12),
        a === -0.5 ? milk : glow,
        1.694 * Math.sin(a),
        0,
        1.694 * Math.cos(a),
      );
      light.scale.z = 0.66;
      light.rotation.y = a;
    }
    for (let j = 0; j < 7; j++) {
      const a = 0.43 + j * 0.052;
      const slot = put(
        layer,
        new T.BoxGeometry(0.033, 0.185, 0.021),
        dark,
        1.7 * Math.sin(a),
        0,
        1.7 * Math.cos(a),
      );
      slot.rotation.y = a;
    }
  }
  const cap = layers[2];
  put(cap, cylinder(1.48, 0.022), accent, 0, 0.333);
  ring(cap, 1.46, 0.014, 0.352, rim);
  put(cap, cylinder(1.37, 0.024), ceramic, 0, 0.349);
  for (let i = 0; i < 3; i++) {
    const tile = put(
      cap,
      new T.BoxGeometry(0.79, 0.055, 0.79),
      [bottom, glow, milk][i],
      0,
      0.394 + i * 0.042,
      0.35 - i * 0.35,
    );
    tile.rotation.y = Math.PI / 4;
  }
  const orbits = [];
  for (let i = 0; i < 2; i++) {
    const path = new T.Group();
    assembly.add(path);
    orbits.push(path);
    path.rotation.x = i ? 0.54 : -0.21;
    path.rotation.z = i ? 0.42 : -0.25;
    const r = i ? 2.77 : 3.05;
    ring(
      path,
      r,
      0.009,
      0,
      new T.MeshBasicMaterial({
        color: i ? 0x8be4fe : 0xb6acff,
        transparent: true,
        opacity: 0.46,
      }),
    );
    for (let j = 0; j < 3; j++) {
      const a = 2.094 * j + i * 1.6;
      put(
        path,
        new T.SphereGeometry([0.16, 0.093, 0.24][j], 32, 20),
        [i ? glow : accent, rim, i ? ceramic : milk][j],
        r * Math.cos(a),
        0,
        r * Math.sin(a),
      );
    }
  }
  let frame = 0,
    px = 0,
    py = 0,
    target = 0,
    previous = 0,
    on = true;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function draw(now) {
    if (!on) return;
    const t = reduced ? 0 : now / 1000;
    assembly.rotation.y +=
      (px * 0.53 + Math.sin(t * 0.45) * 0.13 - 0.05 - assembly.rotation.y) *
      0.085;
    assembly.rotation.z += (-0.15 + px * 0.095 - assembly.rotation.z) * 0.07;
    assembly.rotation.x += (0.08 + py * 0.26 - assembly.rotation.x) * 0.085;
    assembly.position.y = 0.095 * Math.sin(t * 1.45);
    for (const [i, l] of layers.entries()) {
      const y = (i - 1) * (0.98 + Math.sin(t * 1.3) * 0.035 + target * 0.17);
      l.position.y += (y - l.position.y) * (previous ? 0.09 : 1);
    }
    orbits[0].rotation.y = t * 0.23 + 0.45;
    orbits[1].rotation.y = -t * 0.32 + 0.72;
    renderer.render(scene, camera);
    previous = now || 1;
  }
  function loop(now) {
    if (!on || document.hidden || reduced) return;
    if (now - previous > 32) draw(now);
    frame = requestAnimationFrame(loop);
  }
  function visible() {
    cancelAnimationFrame(frame);
    loop(performance.now());
  }
  const ro = new ResizeObserver(() => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    const aspect = w / h,
      scale = Math.max(2.93, 3.52 / aspect);
    camera.top = scale;
    camera.bottom = -scale;
    camera.left = -scale * aspect;
    camera.right = scale * aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    draw(performance.now());
  });
  const point = (e) => {
    if (reduced) return;
    const rect = host.getBoundingClientRect();
    px = ((e.clientX - rect.x) / rect.width) * 2 - 1;
    py = ((e.clientY - rect.y) / rect.height) * 2 - 1;
    target = 1;
  };
  host.onpointermove = point;
  host.onpointerleave = host.onpointerup = () => {
    px = py = target = 0;
  };
  document.addEventListener("visibilitychange", visible);
  host.append(renderer.domElement);
  ro.observe(host);
  visible();
  return {
    color(key) {
      ceramic.color.set(
        { postgres: 0x7253ff, mysql: 0xfa7040, sqlite: 0x009dbb }[key],
      );
      accent.color.set(
        { postgres: 0xa69bff, mysql: 0xffbf57, sqlite: 0x87faff }[key],
      );
      glow.color.set(
        { postgres: 0x8affef, mysql: 0xffeb93, sqlite: 0xa8ffe9 }[key],
      );
      if (reduced) draw(0);
    },
    close() {
      on = false;
      ro.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", visible);
      scene.traverse((m) => {
        m.geometry?.dispose();
        m.material?.dispose();
      });
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      host.onpointermove = host.onpointerup = host.onpointerleave = null;
    },
  };
}
