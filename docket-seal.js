/**
 * Docket Seal: a bevelled judicial ledger tray with a raised front seal press
 * holding seven ruled case folios. At rest the fourth docket stands slightly
 * proud with the bright edge; hovering sweeps across the resting tops to lift
 * the chosen docket while fanning neighbours apart, staggered outwards.
 */
const {
  Cam, clamp, facing, fillet, fit, hull, open, poly, proj, rad, ringAt, rrect, run, seg,
  tdone, tset, tval, tween, disposer, mk, place, pointer, put, reflect, register, solid,
} = HL;

const N = 7, W = 82, H = 50, G = 12.5, TW = 20, TH = 6.5, TABS = [7, 31, 55], TK = 1.4;
const REST = -15, BACK = -24, FWD = 18, LIFT = 16, STEP_Z = 5.5, STEP_TH = -4;
const X0 = -6, X1 = W + 6, Y0 = -10, Y1 = (N - 1) * G + 29, WH = 18, WR = 6, WT = 2.4;
const SEAL_Y = (N - 1) * G + 17.5, SEAL_R = 8.5, CAP_R = 4.2, REST_IDX = 3;

const LR = (pts) => (pts[0][0] <= pts[pts.length - 1][0] ? pts : pts.slice().reverse());

function taperedCap(P, front, parent, cx, cy, r0, r1, b, z0, z1) {
  const foot = rrect(cx - r0, cy - r0, cx + r0, cy + r0, r0, 12);
  const top = rrect(cx - r1, cy - r1, cx + r1, cy + r1, r1, 12);
  const inner = rrect(cx - r1 + b, cy - r1 + b, cx + r1 - b, cy + r1 - b, Math.max(0.4, r1 - b), 12);
  const sil = poly(hull(ringAt(P, foot, z0).concat(ringAt(P, top, z1))));
  const crease = open(ringAt(P, run(inner, front), z1));
  put(solid(parent), { sil, crease });
}

function buildTray(P, front, outer, inner) {
  const far = [
    [poly(hull(ringAt(P, outer, 0).concat(ringAt(P, outer, WH)))), "sil"],
    [poly(ringAt(P, inner, WH)), "nf"],
    [open(ringAt(P, run(inner, (q) => !front(q)), 2.5)), "nf lo"],
  ];
  const iF = LR(ringAt(P, run(inner, front), WH));
  const oT = LR(ringAt(P, run(outer, front), WH));
  const oB = LR(ringAt(P, run(outer, front), 0));
  const near = [
    [poly([...iF, oT[oT.length - 1], ...oB.slice().reverse(), oT[0]]), "fo"],
    [open(oT), "nf lo"],
    [open(iF), "nf"],
    [open([oT[0], ...oB, oT[oT.length - 1]]), "nf sil"],
  ];
  return { far, near };
}

function docketSpec(i) {
  const n = N - i, t0 = TABS[(N - 1 - i) % 3];
  const shape = fillet(
    [[0, 0], [W, 0], [W, H], [t0 + TW, H], [t0 + TW, H + TH], [t0, H + TH], [t0, H], [0, H]],
    [1, 1, 3, 1.8, 2.2, 2.2, 1.8, 3],
  );
  return { n, t0, shape };
}

function pose(P, i, t0, shape, th, lift) {
  const yb = i * G, s = Math.sin(rad(th)), c = Math.cos(rad(th));
  const w = (u, v) => P(u, yb + v * s, v * c + lift);
  const wb = (u, v) => P(u, yb + v * s - TK * c, v * c + TK * s + lift);
  const punch = [];
  for (let k = 0; k < 8; k++) {
    punch.push(w(t0 + TW / 2 + ((k % 4) - 1.5) * 3.3, H + TH / 2 + (0.5 - Math.floor(k / 4)) * 2.5));
  }
  return {
    back: poly(shape.map((p) => wb(p[0], p[1]))),
    face: poly(shape.map((p) => w(p[0], p[1]))),
    head: seg(w(6, H - 10), w(W - 6, H - 10)),
    rules: [H - 17, H - 24, H - 31, H - 38].map((v) => seg(w(6, v), w(W - 6, v))).join(""),
    punch,
  };
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const C = Cam(45, 0.5, 1.54);
  fit(C, [
    [X0, Y0, 0], [X1, Y1, -8], [X1, Y0, 0], [X0, Y1, 0],
    [X0, Y0, H + TH + LIFT], [X1, Y0, H + TH + LIFT],
  ], 200, 166);
  const P = proj(C), front = facing(C);
  const outer = rrect(X0, Y0, X1, Y1, WR, 6);
  const inner = rrect(X0 + WT, Y0 + WT, X1 - WT, Y1 - WT, WR - WT, 6);
  const tray = buildTray(P, front, outer, inner);

  const g = mk("g", {}, svg);
  reflect(svg, g, P, front, outer, 0, 14);
  for (const [d, cls] of tray.far) mk("path", { d, class: cls }, g);

  const cards = [];
  for (let i = 0; i < N; i++) {
    const spec = docketSpec(i), grp = mk("g", {}, g);
    const back = mk("path", { class: "lo" }, grp);
    const face = mk("path", { class: i === REST_IDX ? "sil hi" : "sil" }, grp);
    const head = mk("path", { class: i === REST_IDX ? "nf hi" : "nf" }, grp);
    const rules = mk("path", { class: "nf lo" }, grp);
    const punch = [];
    for (let k = 0; k < 8; k++) {
      const cls = k === spec.n - 1 ? (i === REST_IDX ? "dot" : "dot m") : "dot off";
      punch.push(mk("circle", { r: 1.0, class: cls }, grp));
    }
    const rTh = i === REST_IDX ? STEP_TH : REST, rZ = i === REST_IDX ? STEP_Z : 0;
    cards.push({ ...spec, rTh, rZ, back, face, head, rules, punch, a: tween(rTh), z: tween(rZ) });
  }

  for (const [d, cls] of tray.near) mk("path", { d, class: cls }, g);

  const cx = (X0 + X1) / 2;
  taperedCap(P, front, g, cx, SEAL_Y, SEAL_R, SEAL_R - 1.2, 1.1, WH, WH + 4);
  taperedCap(P, front, g, cx, SEAL_Y, CAP_R, CAP_R - 0.8, 0.8, WH + 4, WH + 10);
  const sealRim = open(ringAt(P, rrect(cx - SEAL_R + 2.4, SEAL_Y - SEAL_R + 2.4, cx + SEAL_R - 2.4, SEAL_Y + SEAL_R - 2.4, SEAL_R - 2.4, 10), WH + 4));
  mk("path", { d: sealRim, class: "nf lo" }, g);

  const top = (i) => P(W / 2, i * G + H * Math.sin(rad(REST)), H * Math.cos(rad(REST)));
  const c0 = top(0), c1 = top(1), dv = [c1[0] - c0[0], c1[1] - c0[1]];
  const px0 = P(0, 0, 0), px1 = P(1, 0, 0), ex = [px1[0] - px0[0], px1[1] - px0[1]];
  const HALF = W / 2 + 6, det = dv[0] * ex[1] - dv[1] * ex[0];

  function hit([x, y]) {
    const qx = x - c0[0], qy = y - c0[1];
    const s = (qx * ex[1] - qy * ex[0]) / det, r = (dv[0] * qy - dv[1] * qx) / det;
    if (Math.abs(r) > HALF || s < -0.5 || s > N + 0.5) return -1;
    return clamp(Math.round(s), 0, N - 1);
  }

  function draw(i, th, lift) {
    const cd = cards[i], q = pose(P, i, cd.t0, cd.shape, th, lift);
    cd.back.setAttribute("d", q.back);
    cd.face.setAttribute("d", q.face);
    cd.head.setAttribute("d", q.head);
    cd.rules.setAttribute("d", q.rules);
    cd.punch.forEach((el, k) => place(el, q.punch[k]));
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    cards.forEach((cd, i) => {
      draw(i, tval(cd.a, now), tval(cd.z, now));
      if (!tdone(cd.a, now) || !tdone(cd.z, now)) moving = true;
    });
    return moving;
  });
  bag.add(B.unregister);

  let act = -1;
  const caption = (a) => (a < 0 ? "rest" : `doc ${String(N - a).padStart(2, "0")}`);
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act;
    act = a;
    cards.forEach((cd, i) => {
      const delay = Math.abs(i - from) * stag;
      const th = a < 0 ? cd.rTh : i < a ? BACK : i > a ? FWD : 0;
      const z = a < 0 ? cd.rZ : i === a ? LIFT : 0;
      const hi = a < 0 ? i === REST_IDX : i === a;
      tset(cd.a, th, now, delay);
      tset(cd.z, z, now, delay);
      cd.face.classList.toggle("hi", hi);
      cd.head.classList.toggle("hi", hi);
      cd.punch[cd.n - 1].classList.toggle("dot", hi);
      cd.punch[cd.n - 1].classList.toggle("m", !hi);
    });
    read.textContent = caption(a);
    B.wake();
  }

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());
  read.textContent = "rest";
  return { set: (v) => { stag = v; }, destroy: bag.dispose };
}

hairline({
  name: "docket-seal",
  means: "Judicial ledger folios rising from a bevelled tray anchored by a front case seal.",
  rules: [1, 2, 4, 5, 8],
  range: [20, 45, 70],
  tour: [[202, 130], [180, 146], [234, 108], null],
  mount,
});
