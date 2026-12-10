/**
 * Procedural 3D Miniature Robotic Automaton ("Anavaya Archivist Sentinel").
 *
 * Orientation convention in XY tree-table world (+Z is UP):
 *   - Local +X: Forward direction of travel / gaze
 *   - Local +Y: Left shoulder axis (lateral pitch axis for limbs & head nod)
 *   - Local +Z: Vertical axis (yaw axis for body turn & horizontal head shake)
 */

import * as THREE from "three";

export interface SentinelPoseInput {
  position: THREE.Vector3;
  bodyYaw: number;
  speedRatio: number; // 0 (idle) .. 1 (full walk)
  headYawOffset: number;
  headPitchOffset: number;
  opacity: number;
  clockTime: number; // continuous time for idle breathing / stride integration
}

function makeRadialShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(24, 24, 28, 0.36)");
    grad.addColorStop(0.55, "rgba(24, 24, 28, 0.14)");
    grad.addColorStop(1, "rgba(24, 24, 28, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SentinelCharacter {
  public readonly root = new THREE.Group();
  private readonly bodyPivot = new THREE.Group();
  private readonly chestGroup = new THREE.Group();
  private readonly headYawPivot = new THREE.Group();
  private readonly headPitchPivot = new THREE.Group();
  private readonly leftHip = new THREE.Group();
  private readonly rightHip = new THREE.Group();
  private readonly leftShoulder = new THREE.Group();
  private readonly rightShoulder = new THREE.Group();
  private readonly shadowDisc: THREE.Mesh;

  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly textures: THREE.Texture[] = [];

  private walkPhase = 0;
  private lastClock = 0;

  constructor(scale = 0.34) {
    this.root.name = "anavaya-sentinel";

    const ivoryMat = new THREE.MeshStandardMaterial({
      color: 0xfaf7f0,
      roughness: 0.34,
      metalness: 0.08,
      transparent: true,
    });
    const satinIvoryMat = new THREE.MeshStandardMaterial({
      color: 0xece6da,
      roughness: 0.44,
      metalness: 0.1,
      transparent: true,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xb0822d,
      roughness: 0.28,
      metalness: 0.72,
      emissive: 0x3b2809,
      emissiveIntensity: 0.2,
      transparent: true,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x1e2024,
      roughness: 0.2,
      metalness: 0.35,
      transparent: true,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xf4e3bd,
      emissive: 0xd9a84e,
      emissiveIntensity: 0.75,
      roughness: 0.2,
      transparent: true,
    });

    this.materials.push(ivoryMat, satinIvoryMat, goldMat, visorMat, eyeMat);

    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    // Soft contact shadow directly underneath feet
    const shadowTex = makeRadialShadowTexture();
    this.textures.push(shadowTex);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    this.materials.push(shadowMat);
    this.shadowDisc = new THREE.Mesh(track(new THREE.PlaneGeometry(0.92 * scale, 0.92 * scale)), shadowMat);
    this.shadowDisc.position.set(0, 0, 0.005);
    this.root.add(this.shadowDisc);

    // Character articulated rig scaled crisply
    this.bodyPivot.scale.setScalar(scale);
    this.root.add(this.bodyPivot);

    // Pelvis base
    const pelvisGeo = track(new THREE.CylinderGeometry(0.21, 0.17, 0.14, 18));
    pelvisGeo.rotateX(Math.PI / 2); // Align cylinder height along +Z
    const pelvis = new THREE.Mesh(pelvisGeo, goldMat);
    pelvis.position.set(0, 0, 0.56);
    pelvis.castShadow = true;
    this.bodyPivot.add(pelvis);

    // Legs (hinged at hips z = 0.52, feet reach z = 0)
    const buildLeg = (sideY: number, hipGroup: THREE.Group) => {
      hipGroup.position.set(0, sideY, 0.52);
      const thighGeo = track(new THREE.CapsuleGeometry(0.072, 0.18, 6, 12));
      thighGeo.rotateX(Math.PI / 2);
      const thigh = new THREE.Mesh(thighGeo, satinIvoryMat);
      thigh.position.set(0, 0, -0.15);
      thigh.castShadow = true;
      hipGroup.add(thigh);

      const kneeGeo = track(new THREE.SphereGeometry(0.075, 12, 12));
      const knee = new THREE.Mesh(kneeGeo, goldMat);
      knee.position.set(0, 0, -0.28);
      hipGroup.add(knee);

      const shinGeo = track(new THREE.CylinderGeometry(0.068, 0.088, 0.2, 14));
      shinGeo.rotateX(Math.PI / 2);
      const shin = new THREE.Mesh(shinGeo, ivoryMat);
      shin.position.set(0, 0, -0.39);
      shin.castShadow = true;
      hipGroup.add(shin);

      const footGeo = track(new THREE.BoxGeometry(0.22, 0.13, 0.07));
      const foot = new THREE.Mesh(footGeo, goldMat);
      foot.position.set(0.035, 0, -0.49);
      foot.castShadow = true;
      hipGroup.add(foot);

      this.bodyPivot.add(hipGroup);
    };
    buildLeg(0.14, this.leftHip);
    buildLeg(-0.14, this.rightHip);

    // Torso & Chest (z = 0.64 .. 1.05)
    this.chestGroup.position.set(0, 0, 0.64);
    this.bodyPivot.add(this.chestGroup);

    const torsoGeo = track(new THREE.CylinderGeometry(0.27, 0.2, 0.42, 22));
    torsoGeo.rotateX(Math.PI / 2);
    const torso = new THREE.Mesh(torsoGeo, ivoryMat);
    torso.position.set(0, 0, 0.21);
    torso.castShadow = true;
    this.chestGroup.add(torso);

    // Antique gold collar bezel + subtle chest medallion
    const collarGeo = track(new THREE.TorusGeometry(0.22, 0.032, 10, 24));
    const collar = new THREE.Mesh(collarGeo, goldMat);
    collar.position.set(0, 0, 0.42);
    this.chestGroup.add(collar);

    const crestGeo = track(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 16));
    crestGeo.rotateZ(Math.PI / 2);
    const crest = new THREE.Mesh(crestGeo, goldMat);
    crest.position.set(0.24, 0, 0.24);
    this.chestGroup.add(crest);

    // Articulated arms
    const buildArm = (sideY: number, shoulderGroup: THREE.Group) => {
      shoulderGroup.position.set(0, sideY, 0.38);
      const pauldron = new THREE.Mesh(track(new THREE.SphereGeometry(0.092, 14, 14)), goldMat);
      shoulderGroup.add(pauldron);

      const armGeo = track(new THREE.CapsuleGeometry(0.056, 0.26, 6, 12));
      armGeo.rotateX(Math.PI / 2);
      const arm = new THREE.Mesh(armGeo, ivoryMat);
      arm.position.set(0.01, 0, -0.18);
      arm.castShadow = true;
      shoulderGroup.add(arm);

      const cuff = new THREE.Mesh(track(new THREE.SphereGeometry(0.055, 10, 10)), goldMat);
      cuff.position.set(0.02, 0, -0.34);
      shoulderGroup.add(cuff);
      this.chestGroup.add(shoulderGroup);
    };
    buildArm(0.32, this.leftShoulder);
    buildArm(-0.32, this.rightShoulder);

    // Articulated Head (dual gimbal: yaw then pitch) mounted on collar
    this.headYawPivot.position.set(0, 0, 0.48);
    this.chestGroup.add(this.headYawPivot);
    this.headYawPivot.add(this.headPitchPivot);

    const neckGeo = track(new THREE.CylinderGeometry(0.08, 0.1, 0.1, 14));
    neckGeo.rotateX(Math.PI / 2);
    const neck = new THREE.Mesh(neckGeo, goldMat);
    neck.position.set(0, 0, 0.02);
    this.headYawPivot.add(neck);

    // Sculpted Head Dome / Crania
    const headGeo = track(new THREE.SphereGeometry(0.23, 22, 18));
    headGeo.scale(1.06, 0.96, 0.88);
    const headShell = new THREE.Mesh(headGeo, ivoryMat);
    headShell.position.set(0.02, 0, 0.21);
    headShell.castShadow = true;
    this.headPitchPivot.add(headShell);

    // Antique gold ear sensors & sagittal crest band
    const earGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.48, 12));
    const earBand = new THREE.Mesh(earGeo, goldMat);
    earBand.position.set(0, 0, 0.2);
    this.headPitchPivot.add(earBand);

    // Expressive front visor facing +X
    const visorGeo = track(new THREE.CylinderGeometry(0.205, 0.205, 0.13, 20, 1, false, -0.82, 1.64));
    visorGeo.rotateX(Math.PI / 2);
    visorGeo.rotateZ(-Math.PI / 2); // Center curved arc toward +X
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0.055, 0, 0.205);
    this.headPitchPivot.add(visor);

    // Subtle warm ivory eyes inside visor
    const eyeGeo = track(new THREE.CapsuleGeometry(0.02, 0.032, 4, 8));
    eyeGeo.rotateX(Math.PI / 2);
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(0.245, 0.072, 0.215);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.245, -0.072, 0.215);
    this.headPitchPivot.add(leftEye, rightEye);
  }

  public updatePose(pose: SentinelPoseInput): void {
    const dt = Math.max(0, Math.min(0.08, pose.clockTime - this.lastClock));
    this.lastClock = pose.clockTime;
    const speed = Math.max(0, Math.min(1, pose.speedRatio));
    this.walkPhase += dt * (speed * 9.5);

    this.root.position.copy(pose.position);
    this.root.rotation.z = pose.bodyYaw;

    // Stride kinematics & natural acceleration forward lean
    const stride = Math.sin(this.walkPhase) * 0.56 * speed;
    const stepLift = Math.abs(Math.sin(this.walkPhase)) * 0.055 * speed;
    const breathe = Math.sin(pose.clockTime * 2.1) * 0.015 * (1 - speed * 0.6);

    this.leftHip.rotation.y = stride;
    this.rightHip.rotation.y = -stride;
    this.leftShoulder.rotation.y = -stride * 0.72 + Math.sin(pose.clockTime * 1.4) * 0.03;
    this.rightShoulder.rotation.y = stride * 0.72 - Math.sin(pose.clockTime * 1.4) * 0.03;

    // Lean torso gently forward during motion; idle chest expansion
    this.chestGroup.rotation.y = speed * 0.14 + breathe * 0.4;
    this.bodyPivot.position.z = stepLift + Math.max(0, breathe);

    // Dual-axis independent head articulation
    this.headYawPivot.rotation.z = pose.headYawOffset;
    this.headPitchPivot.rotation.y = -pose.headPitchOffset + breathe * 0.6;

    // Shadow subtly softens when step rises
    const sScale = 1 - stepLift * 1.2;
    this.shadowDisc.scale.set(sScale, sScale, 1);

    const alpha = Math.max(0, Math.min(1, pose.opacity));
    this.root.visible = alpha > 0.01;
    for (const mat of this.materials) {
      if (mat instanceof THREE.MeshBasicMaterial && mat.map) {
        mat.opacity = 0.88 * alpha;
      } else {
        mat.opacity = alpha;
      }
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
  }
}
