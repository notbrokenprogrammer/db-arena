import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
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
  camera.position.set(0, 1.15, 10);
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
    color: 0x00bca9,
    metalness: 0.53,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.2,
  });
  const accent = metal(0x7affdd, 0.52),
    dark = metal(0x05162e, 0.35, 0.2),
    rim = metal(0xb7baff, 0.86, 0.18);
  const glow = new T.MeshBasicMaterial({ color: 0x91ffe6 }),
    milk = metal(0xf4f5ff, 0.22),
    bottom = metal(0x172846);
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

  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new T.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const box = (parent, w, h, d, r, mat, x, y, z) =>
    put(parent, new RoundedBoxGeometry(w, h, d, 5, r), mat, x, y, z);
  const ball = (parent, r, mat, x, y, z) =>
    put(parent, new T.SphereGeometry(r, 36, 22), mat, x, y, z);
  const tube = (parent, points, r, mat) =>
    put(
      parent,
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))),
        22,
        r,
        10,
        false,
      ),
      mat,
    );
  const bot = group(assembly, 0, -0.08);
  const head = group(bot, 0, 0.72);
  const eyes = [],
    arms = [];
  const lens = new T.MeshPhysicalMaterial({
    color: 0x061124,
    roughness: 0.24,
    metalness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.35,
  });
  box(head, 3.04, 2.14, 1.96, 0.79, milk, 0, 0, 0);
  box(head, 2.83, 1.82, 1.31, 0.64, ceramic, 0, 0.005, 0.4);
  box(head, 2.68, 1.66, 1.1, 0.55, lens, 0, 0.025, 0.59);
  for (const side of [-1, 1]) {
    let eye = ball(head, 0.22, glow, 0.54 * side, 0.1, 1.148);
    eye.scale.set(0.74, 1.52, 0.38);
    eyes.push(eye);
    for (let j = 0; j < 3; j++)
      box(
        head,
        0.045,
        0.112,
        0.024,
        0.021,
        accent,
        side * (0.68 + j * 0.102),
        -0.248,
        1.116 - j * 0.033,
      ).rotation.z = -0.34;
    const ear = group(head, 1.49 * side, -0.04, -0.04);
    ear.rotation.z = (-side * Math.PI) / 2;
    put(ear, new T.CylinderGeometry(0.49, 0.53, 0.26, 64), dark);
    put(ear, new T.CylinderGeometry(0.45, 0.48, 0.21, 64), ceramic, 0, 0.18);
    ring(ear, 0.32, 0.034, 0.287, glow);
    put(ear, new T.CylinderGeometry(0.23, 0.24, 0.055, 48), rim, 0, 0.29);
    let arm = group(bot, side * 1.03, -0.81);
    arms.push(arm);
    ball(arm, 0.29, dark, 0, 0, 0);
    box(arm, 0.65, 0.95, 0.75, 0.32, milk, 0, -0.32, 0);
    ring(arm, 0.31, 0.033, -0.44, ceramic).scale.y = 1.1;
    ball(arm, 0.32, ceramic, 0, -0.7, 0);
  }
  tube(
    head,
    [
      [-0.2, -0.18, 1.156],
      [0, -0.282, 1.158],
      [0.2, -0.18, 1.156],
    ],
    0.044,
    glow,
  );
  for (const x of [-0.2, 0.2]) ball(head, 0.044, glow, x, -0.18, 1.156);
  tube(
    head,
    [
      [0.38, 0.93, -0.18],
      [0.47, 1.27, -0.16],
      [0.73, 1.54, -0.14],
    ],
    0.057,
    rim,
  );
  ball(head, 0.19, ceramic, 0.75, 1.56, -0.14);
  ball(head, 0.09, glow, 0.74, 1.61, 0.012);
  put(bot, new T.CylinderGeometry(0.54, 0.56, 0.52, 48), bottom, 0, -0.45);
  box(bot, 1.8, 1.45, 1.42, 0.61, ceramic, 0, -1.15, 0);
  box(bot, 1.58, 1.22, 1.28, 0.49, milk, 0, -1.16, 0.13);
  box(bot, 1.05, 0.57, 0.3, 0.14, bottom, 0, -1.13, 0.669);
  // Two luminous SQL prompt glyphs inset into the breastplate.
  tube(
    bot,
    [
      [-0.29, -1.0, 0.824],
      [-0.12, -1.13, 0.824],
      [-0.29, -1.26, 0.824],
    ],
    0.044,
    glow,
  );
  box(bot, 0.28, 0.07, 0.05, 0.024, glow, 0.15, -1.24, 0.829);
  put(bot, new T.CylinderGeometry(0.58, 0.42, 0.23, 56), bottom, 0, -1.82);
  ring(bot, 0.43, 0.048, -1.93, glow);
  const jet = ring(bot, 0.28, 0.027, -2.14, accent);
  const path = group(assembly);
  path.rotation.z = 0.24;
  path.rotation.x = 0.39;
  ring(
    path,
    2.63,
    0.011,
    0,
    new T.MeshBasicMaterial({
      color: 0x9de6f3,
      transparent: true,
      opacity: 0.46,
    }),
  );
  for (let i = 0; i < 5; i++) {
    const t = i * Math.PI * 0.4;
    const cube = box(
      path,
      0.29,
      0.29,
      0.29,
      0.065,
      [accent, rim, ceramic, glow, milk][i],
      Math.cos(t) * 2.63,
      0,
      Math.sin(t) * 2.63,
    );
    cube.rotation.set(t, 0.5, t);
  }
  let frame = 0,
    px = 0,
    py = 0,
    target = 0,
    previous = 0,
    inView = true,
    on = true;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function draw(now) {
    if (!on) return;
    const t = reduced ? 0 : now / 1000;

    bot.rotation.y +=
      (0.22 + px * 0.57 + Math.sin(t * 0.8) * 0.16 - bot.rotation.y) * 0.085;
    head.rotation.x += (0.015 + py * 0.35 - head.rotation.x) * 0.1;
    head.rotation.z +=
      (-0.068 - px * 0.08 + Math.sin(t * 0.97) * 0.045 - head.rotation.z) * 0.1;
    const blink = Math.pow(Math.max(0, Math.sin(t * 1.35)), 110);
    for (const eye of eyes) eye.scale.y = 1.45 - 1.29 * blink;
    arms[0].rotation.z = -0.55 + Math.sin(t * 1.9) * 0.13;
    arms[1].rotation.z = 1.98 + Math.sin(t * 4.4) * 0.26 + target * 0.17;
    arms[1].rotation.x = -0.58;
    assembly.position.y = 0.12 * Math.sin(t * 1.7);
    jet.scale.setScalar(0.85 + 0.16 * Math.sin(t * 4));
    path.rotation.y = t * 0.27;
    renderer.render(scene, camera);
    previous = now || 1;
  }
  function loop(now) {
    if (!on || !inView || document.hidden || reduced) return;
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
      scale = Math.max(2.97, 3.1 / aspect);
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
  const io = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    visible();
  });
  const attach = (node) => {
    host = node;
    host.onpointermove = point;
    host.onpointerleave = host.onpointerup = () => {
      px = py = target = 0;
    };

    host.append(renderer.domElement);
    ro.observe(host);
    io.observe(host);
  };
  function detach() {
    ro.disconnect();
    io.disconnect();
    host.onpointermove = host.onpointerup = host.onpointerleave = null;
  }
  document.addEventListener("visibilitychange", visible);
  attach(host);
  visible();
  return {
    move(node) {
      detach();
      attach(node);
    },
    color(palette) {
      ceramic.color.set(palette[0]);
      accent.color.set(palette[1]);
      glow.color.set(palette[2]);
      if (reduced) draw(0);
    },
    close() {
      on = false;
      detach();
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
    },
  };
}
