import * as T from "three";
import { buildCourtroom } from "./courtroomModel";

export function mountCourtroom(
  host: HTMLDivElement,
  paused: () => boolean,
) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.setClearColor(0, 0);
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.appendChild(renderer.domElement);
  const world = new T.Scene();
  const { scene: room, clip } = buildCourtroom();

  const hemi = new T.HemisphereLight(0xfcf1dc, 0x2f2a25, 1.85);
  const light = new T.DirectionalLight(0xffe6bf, 2.55);
  light.position.set(5.5, 11.5, 7);
  light.castShadow = true;
  light.shadow.mapSize.set(1536, 1536);
  Object.assign(light.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
  light.shadow.normalBias = 0.02;
  light.shadow.radius = 3;

  const rim = new T.DirectionalLight(0xd9e0eb, 0.52);
  rim.position.set(-6.5, 6, -4.5);

  // Subtle ground shadow catcher beneath the oak plinth
  const shadowGeo = new T.CircleGeometry(9.2, 48);
  const shadowMat = new T.ShadowMaterial({ opacity: 0.32, transparent: true });
  const shadowFloor = new T.Mesh(shadowGeo, shadowMat);
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.y = -0.02;
  shadowFloor.receiveShadow = true;

  world.add(room, shadowFloor, hemi, light, rim);
  const camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 80);
  const mixer = new T.AnimationMixer(room);
  mixer.clipAction(clip).play();
  let frame = 0,
    last = 0,
    visible = false,
    disposed = false;
  let aspect = 1;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  function draw(now: number) {
    frame = 0;
    if (disposed || !visible || document.hidden) return;
    if (!paused() && !reduced.matches) mixer.update(last ? Math.min((now - last) / 1000, 0.08) : 0);
    const phase = reduced.matches ? 0 : mixer.time * (2 * Math.PI / 32);
    const yaw = 0.60 + 0.10 * Math.sin(phase);
    const width = Math.max(15.2, 10.2 * aspect);
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = width / (2 * aspect);
    camera.bottom = -camera.top;
    camera.position.set(15.2 * Math.sin(yaw), 7.8, 15.2 * Math.cos(yaw));
    camera.lookAt(0, 1.05, 0);
    camera.updateProjectionMatrix();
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
      shadowGeo.dispose();
      shadowMat.dispose();
      light.shadow.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      delete host.dataset["ready"];
    },
  };
}
