import * as T from "three";
import { buildCourtroom } from "./courtroomModel";

const views = [
  { eye: [9, 8, 13], at: [0, 1.2, 0], width: 17.4 },
  { eye: [7, 7, 11], at: [0, 1.35, -2.4], width: 12.1 },
  { eye: [5, 6.2, 11], at: [-0.5, 1, -0.2], width: 13.5 },
  { eye: [6, 5, 10], at: [-1.1, 1.3, -1.6], width: 14 },
  { eye: [8, 8.4, 13], at: [0, 1.1, 0], width: 17.4 },
];

export function mountCourtroom(
  host: HTMLDivElement,
  progress: () => number,
  paused: () => boolean,
) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.setClearColor(0, 0);
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.appendChild(renderer.domElement);
  const world = new T.Scene();
  const { scene: room, clip } = buildCourtroom();
  world.add(room, new T.HemisphereLight(0xfff5db, 0xb6adaa, 2.15));
  const light = new T.DirectionalLight(0xffe5c0, 2.75);
  light.position.set(-4, 10, 7);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  Object.assign(light.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
  light.shadow.normalBias = 0.022;
  world.add(light);
  const camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 80);
  const mixer = new T.AnimationMixer(room);
  mixer.clipAction(clip).play();
  const eye = new T.Vector3(),
    target = new T.Vector3(),
    next = new T.Vector3();
  let frame = 0,
    last = 0,
    visible = false,
    disposed = false;
  let aspect = 1;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  function draw(now: number) {
    frame = 0;
    if (disposed || !visible || document.hidden) return;
    const t = Math.min(4, Math.max(0, progress() * 4));
    const i = Math.floor(t),
      a = views[i]!,
      b = views[Math.min(i + 1, 4)]!;
    const u = reduced.matches ? 0 : T.MathUtils.smootherstep(t - i, 0, 1);
    eye.fromArray(a.eye).lerp(next.fromArray(b.eye), u);
    target.fromArray(a.at).lerp(next.fromArray(b.at), u);
    const width = Math.max(T.MathUtils.lerp(a.width, b.width, u), 11.4 * aspect);
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = width / (2 * aspect);
    camera.bottom = -camera.top;
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    if (!paused() && !reduced.matches) mixer.update(last ? Math.min((now - last) / 1000, 0.08) : 0);
    last = now;
    renderer.render(world, camera);
    host.dataset["ready"] = "true";
    if (!paused() && !reduced.matches) frame = requestAnimationFrame(draw);
  }
  function refresh() {
    if (!frame && visible && !disposed) frame = requestAnimationFrame(draw);
  }
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    aspect = w / h;
    renderer.setSize(w, h, false);
    refresh();
  });
  resize.observe(host);
  const observer = new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    last = 0;
    refresh();
  });
  observer.observe(host);
  reduced.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  return {
    refresh,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      document.removeEventListener("visibilitychange", refresh);
      reduced.removeEventListener("change", refresh);
      mixer.stopAllAction();
      mixer.uncacheRoot(room);
      const materials = new Set<T.Material>();
      room.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          materials.add(o.material);
        }
      });
      materials.forEach((m) => m.dispose());
      light.shadow.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      delete host.dataset["ready"];
    },
  };
}
