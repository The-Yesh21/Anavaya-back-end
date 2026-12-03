import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type Part = T.Object3D;
type Point = [number, number, number];
const palette = {
  oak: "#875336",
  edge: "#b47d53",
  dark: "#472f29",
  desk: "#633c2d",
  stone: "#d2bda2",
  brass: "#d8ad63",
  plaster: "#ecdbc0",
  glass: "#9dbbb5",
  felt: "#356261",
  robe: "#29303a",
  linen: "#f7ebd7",
  ink: "#20232c",
  burgundy: "#703843",
};
type Paint = keyof typeof palette | `#${string}`;

export function buildCourtroom() {
  const scene = new T.Group();
  scene.name = "AnavayaCourtroom";
  const materials = new Map<Paint, T.MeshStandardMaterial>();
  const box = new T.BoxGeometry();
  const egg = new T.SphereGeometry(1, 12, 10);
  const tube = new T.CylinderGeometry(1, 1, 1, 16);
  const taper = new T.CylinderGeometry(0.74, 1, 1, 12);
  const clips: T.KeyframeTrack[] = [];
  const joints: T.Group[] = [];

  function group(parent: Part, pos: Point, yaw = 0) {
    const g = new T.Group();
    g.position.set(...pos);
    g.rotation.y = yaw;
    parent.add(g);
    return g;
  }
  function shape(parent: Part, geo: T.BufferGeometry, paint: Paint, pos: Point, size: Point) {
    if (!materials.has(paint))
      materials.set(
        paint,
        new T.MeshStandardMaterial({
          color: palette[paint as keyof typeof palette] ?? paint,
          roughness: paint === "brass" ? 0.4 : 0.84,
          metalness: paint === "brass" ? 0.45 : 0,
        }),
      );
    const m = new T.Mesh(geo, materials.get(paint)!);
    m.position.set(...pos);
    m.scale.set(...size);
    parent.add(m);
    return m;
  }
  function beam(parent: Part, a: Point, b: Point, radius: number, paint: Paint) {
    const v = new T.Vector3(...b).sub(new T.Vector3(...a));
    const mid = new T.Vector3(...a).addScaledVector(v, 0.5);
    const m = shape(parent, tube, paint, mid.toArray() as Point, [radius, v.length(), radius]);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
  }
  function animate(g: T.Group, name: string, axis: "x" | "y", times: number[], angles: number[]) {
    g.name = name;
    joints.push(g);
    const direction = axis === "x" ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
    const rotations = angles.flatMap((angle) =>
      new T.Quaternion().setFromAxisAngle(direction, angle).toArray(),
    );
    clips.push(new T.QuaternionKeyframeTrack(name + ".quaternion", times, rotations));
  }
  function panel(x: number, y: number, z: number, w: number, h: number) {
    shape(scene, box, "desk", [x, y, z], [w, h, 0.13]);
    shape(scene, box, "edge", [x, y, z + 0.08], [w - 0.13, h - 0.12, 0.06]);
    shape(scene, box, "oak", [x, y, z + 0.12], [w - 0.22, h - 0.22, 0.055]);
  }
  function desk(x: number, z: number, w: number, base = 0) {
    shape(scene, box, "desk", [x, base + 0.57, z], [w, 1.14, 0.88]);
    shape(scene, box, "edge", [x, base + 1.18, z], [w + 0.18, 0.13, 1.03]);
    shape(scene, box, "felt", [x, base + 1.254, z], [w * 0.73, 0.017, 0.56]);
    for (const n of [-1, 0, 1]) panel(x + n * w * 0.31, base + 0.6, z + 0.46, w * 0.28, 0.85);
  }
  function chair(x: number, y: number, z: number, yaw: number) {
    const c = group(scene, [x, y, z], yaw);
    shape(c, box, "felt", [0, 0.49, 0], [0.63, 0.13, 0.58]);
    shape(c, box, "oak", [0, 0.91, -0.26], [0.65, 0.87, 0.11]);
    shape(c, box, "felt", [0, 0.95, -0.19], [0.52, 0.64, 0.06]);
    for (const dx of [-0.24, 0.24])
      for (const dz of [-0.21, 0.21]) shape(c, box, "dark", [dx, 0.23, dz], [0.075, 0.46, 0.075]);
  }
  // Cutaway plinth, parquet floor and a central aisle.
  shape(scene, box, "dark", [0, -0.37, 0], [11.9, 0.62, 9.6]);
  shape(scene, box, "brass", [0, -0.16, 0], [11.95, 0.045, 9.65]);
  for (let n = 0; n < 24; n++) {
    const x = (n - 11.5) * 0.48;
    shape(
      scene,
      box,
      ["#ac805d", "#bc916b", "#b78c65"][n % 3] as Paint,
      [x, -0.026, 0],
      [0.472, 0.07, 9.32],
    );
  }
  shape(scene, box, "felt", [0, 0.023, 1.5], [1.36, 0.028, 6.05]);
  for (const x of [-0.61, 0.61]) shape(scene, box, "brass", [x, 0.043, 1.5], [0.023, 0.012, 6]);
  shape(scene, box, "plaster", [0, 2.0, -4.57], [11.65, 4.06, 0.2]);
  shape(scene, box, "desk", [0, 0.65, -4.42], [11.62, 1.3, 0.15]);
  for (const y of [1.31, 3.94, 4.09])
    shape(scene, box, y === 3.94 ? "brass" : "edge", [0, y, -4.44], [11.82, 0.12, 0.36]);
  for (const x of [-5.55, -3.42, -1.58, 1.58, 3.42, 5.55]) {
    shape(scene, box, "stone", [x, 2.01, -4.32], [0.22, 3.8, 0.22]);
    for (const y of [0.18, 3.78]) shape(scene, box, "plaster", [x, y, -4.26], [0.42, 0.23, 0.33]);
  }
  for (const x of [-4.47, -2.51, 2.51, 4.47]) {
    shape(scene, box, "dark", [x, 2.56, -4.4], [1.33, 1.99, 0.09]);
    shape(scene, box, "glass", [x, 2.56, -4.33], [1.16, 1.81, 0.06]);
    shape(scene, box, "edge", [x, 2.53, -4.27], [0.055, 1.85, 0.045]);
    for (const y of [2.3, 2.94]) shape(scene, box, "edge", [x, y, -4.27], [1.21, 0.055, 0.045]);
  }
  // Brass balance of justice on the panel behind the bench.
  shape(scene, box, "felt", [0, 2.79, -4.3], [2.52, 1.88, 0.13]);
  beam(scene, [0, 2.19, -4.15], [0, 3.43, -4.15], 0.045, "brass");
  beam(scene, [-0.79, 3.19, -4.15], [0.79, 3.19, -4.15], 0.04, "brass");
  for (const x of [-0.63, 0.63]) {
    for (const d of [-0.24, 0.24])
      beam(scene, [x, 3.2, -4.15], [x + d, 2.73, -4.15], 0.015, "brass");
    shape(scene, egg, "brass", [x, 2.7, -4.15], [0.28, 0.065, 0.15]);
  }
  shape(scene, box, "oak", [0, 0.24, -3.42], [5.3, 0.48, 2.11]);
  desk(0, -2.69, 4.5, 0.46);
  desk(-1.88, 0.16, 2.2);
  desk(1.74, 0.16, 2.2);
  desk(3.57, -2.02, 1.38);
  for (const x of [-1.83, 1.82, 3.55]) {
    const z = x > 3 ? -2.04 : 0.1;
    const page = shape(scene, box, "linen", [x, 1.275, z], [0.39, 0.023, 0.31]);
    page.rotation.y = 0.12 * x;
    for (let k = 0; k < 3; k++)
      shape(scene, box, "ink", [x - 0.01, 1.29, z - 0.07 + 0.05 * k], [0.21, 0.008, 0.009]);
  }
  // Jury box on the left, with raised rear seating.
  shape(scene, box, "oak", [-4.67, 0.16, -1.55], [1.65, 0.32, 3.55]);
  shape(scene, box, "desk", [-3.76, 0.46, -1.55], [0.14, 0.92, 3.68]);
  shape(scene, box, "edge", [-3.76, 0.97, -1.55], [0.24, 0.11, 3.75]);
  for (const x of [-2.76, 2.76])
    for (const z of [2.34, 3.76]) {
      shape(scene, box, "edge", [x, 0.48, z], [3.68, 0.14, 0.57]);
      shape(scene, box, "desk", [x, 0.91, z + 0.24], [3.7, 0.79, 0.105]);
      for (const dx of [-1.42, 1.42])
        shape(scene, box, "dark", [x + dx, 0.23, z], [0.14, 0.46, 0.49]);
    }
  // Articulated figures use local joint coordinates; hats, faces and collars turn together.
  const skins: Paint[] = ["#aa7051", "#d29a72", "#87563f", "#c98e6d", "#82513b"];
  function person(
    x: number,
    y: number,
    z: number,
    yaw: number,
    i: number,
    coat: Paint,
    role = "seated",
  ) {
    const p = group(scene, [x, y, z], yaw);
    const standing = role === "witness" || role === "lawyer";
    const hip = standing ? 0.91 : 0.61,
      skin = skins[i % skins.length]!;
    for (const side of [-1, 1]) {
      const sx = side * 0.13;
      const knee: Point = [sx, standing ? 0.47 : 0.52, standing ? 0.045 : 0.32];
      beam(p, [sx, hip, 0], knee, 0.103, "ink");
      beam(p, knee, [sx, 0.11, standing ? 0.025 : 0.3], 0.079, "ink");
      shape(p, egg, "dark", [sx, 0.079, standing ? 0.093 : 0.38], [0.104, 0.077, 0.175]);
    }
    shape(p, taper, coat, [0, hip + 0.28, 0], [0.34, 0.67, 0.235]);
    shape(p, egg, coat, [0, hip + 0.53, 0], [0.325, 0.137, 0.186]);
    shape(p, box, "linen", [0, hip + 0.5, 0.17], [0.13, 0.15, 0.045]);
    shape(p, tube, skin, [0, hip + 0.66, 0], [0.09, 0.16, 0.09]);
    const head = group(p, [0, hip + 0.84, 0]);
    shape(head, egg, skin, [0, 0, 0.012], [0.197, 0.24, 0.183]);
    shape(head, egg, i % 5 === 3 ? "#796354" : "ink", [0, 0.115, -0.028], [0.202, 0.15, 0.184]);
    shape(head, egg, skin, [0, -0.008, 0.184], [0.047, 0.048, 0.045]);
    for (const dx of [-0.074, 0.074])
      shape(head, egg, "ink", [dx, 0.05, 0.168], [0.019, 0.014, 0.012]);
    if (i % 4 === 2) shape(head, egg, "dark", [0, 0.01, -0.18], [0.121, 0.11, 0.1]);
    if (role === "jury")
      animate(
        head,
        "Juror" + i,
        "y",
        [0, 1.2, 2.35, 3.7, 5, 6],
        [0, 0.19, i % 2 ? 0.56 : -0.47, i % 2 ? 0.46 : -0.38, 0.07, 0],
      );
    if (role === "witness")
      animate(
        head,
        "Speaker",
        "x",
        [0, 0.6, 1.1, 1.7, 2.1, 3.6, 5, 6],
        [0, 0.12, -0.04, 0.09, 0, 0.11, -0.04, 0],
      );
    for (const side of [-1, 1]) {
      const arm = group(p, [side * 0.285, hip + 0.51, 0.02]);
      const gavel = role === "judge" && side === -1;
      const gestures = role === "witness" && side === 1;
      const elbow: Point = [side * 0.068, -0.255, 0.065];
      const hand: Point = [
        side * 0.058,
        gavel ? 0.015 : gestures ? -0.05 : -0.25,
        gavel ? 0.5 : 0.33,
      ];
      beam(arm, [0, 0, 0], elbow, 0.094, coat);
      beam(arm, elbow, hand, 0.074, coat);
      shape(arm, egg, skin, hand, [0.083, 0.075, 0.084]);
      if (gavel) {
        beam(arm, hand, [hand[0], hand[1] + 0.16, hand[2] + 0.26], 0.033, "edge");
        beam(
          arm,
          [hand[0] - 0.136, hand[1] + 0.16, hand[2] + 0.26],
          [hand[0] + 0.136, hand[1] + 0.16, hand[2] + 0.26],
          0.091,
          "dark",
        );
        animate(
          arm,
          "GavelArm",
          "x",
          [0, 1.1, 1.83, 2.04, 2.16, 2.34, 3.7, 6],
          [-0.12, -0.12, -0.9, 0.16, -0.09, 0.02, -0.12, -0.12],
        );
      }
      if (gestures)
        animate(
          arm,
          "WitnessGesture",
          "x",
          [0, 1, 1.65, 2.4, 3.45, 4.5, 6],
          [0, -0.62, -0.48, -0.71, -0.2, -0.4, 0],
        );
    }
    return p;
  }
  chair(0, 0.48, -3.44, 0);
  person(0, 0.48, -3.44, 0, 0, "robe", "judge");
  shape(scene, tube, "dark", [-0.345, 1.745, -2.65], [0.22, 0.05, 0.22]);
  for (const [x, yaw, i] of [
    [-1.85, Math.PI + 0.19, 1],
    [1.73, Math.PI - 0.28, 2],
  ] as const)
    person(x, 0, 0.86, yaw, i, "robe", "lawyer");
  person(3.56, 0, -2.56, -0.29, 4, "burgundy", "witness");
  for (let i = 0; i < 6; i++) {
    const x = -4.36 - Math.floor(i / 3) * 0.77,
      z = -2.66 + (i % 3) * 1.03;
    chair(x, 0.32, z, 1.47);
    person(x, 0.32, z, 1.47, i + 5, i % 2 ? "felt" : "#685449", "jury");
  }
  for (let i = 0; i < 12; i++) {
    const x = (i % 2 === 0 ? -2.76 : 2.76) + ((Math.floor(i / 2) % 3) - 1) * 1.0;
    person(
      x,
      0,
      i < 6 ? 2.34 : 3.76,
      Math.PI + 0.055 * Math.sin(i),
      i + 12,
      (["#696c72", "#405056", "#976854", "#535869", "#656b4c"] as Paint[])[i % 5]!,
    );
  }
  // Batch rigid meshes by material while retaining the joints used by the animation.
  scene.updateMatrixWorld(true);
  const animated = new Set<T.Object3D>(joints);
  for (const root of [scene, ...joints]) {
    const batches = new Map<T.Material, T.BufferGeometry[]>();
    const inverse = root.matrixWorld.clone().invert();
    function visit(node: T.Object3D) {
      for (const child of [...node.children]) {
        if (animated.has(child)) continue;
        if (child instanceof T.Mesh) {
          const mat = child.material as T.Material;
          const g = child.geometry
            .clone()
            .applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, child.matrixWorld));
          if (!batches.has(mat)) batches.set(mat, []);
          batches.get(mat)!.push(g);
          node.remove(child);
        } else visit(child);
      }
    }
    visit(root);
    for (const [mat, geos] of batches) {
      const merged = mergeGeometries(geos)!;
      const mesh = new T.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      geos.forEach((g) => g.dispose());
    }
  }
  for (const geo of [box, egg, tube, taper]) geo.dispose();
  return { scene, clip: new T.AnimationClip("Hearing", 6, clips) };
}
