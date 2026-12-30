import React, { useEffect, useRef } from "react";
import * as THREE from "three";

function landscape(canvas, level) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-11, 11, 6, -6, 0.1, 100);
  camera.position.set(12, 10, 22);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const island = new THREE.Group(),
    heart = new THREE.Group();
  scene.add(island);
  island.add(heart);
  const cubes = [];
  const cube = (x, y, z, w, h, d, color, parent = island) =>
    cubes.push({ x, y, z, w, h, d, color, parent });
  let seed = 177;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grass = ["#6dbf64", "#5faf58", "#4ea85d", "#7ac85e", "#8bdb65"];
  for (let x = -6; x <= 6; x++)
    for (let z = -5; z <= 5; z++) {
      const dist = Math.hypot(x * 0.92, z * 1.09);
      if (dist > 5.7 + rand() * 0.66) continue;
      const y = -1.88 + Math.round((dist > 3 ? rand() * 0.85 : 0) * 2) * 0.32;
      const depth = Math.max(1, Math.round(5 - dist * 0.7 + rand() * 1.2));
      cube(x, y, z, 1.003, 0.52, 1.003, grass[Math.floor(rand() * 5)]);
      for (let k = 1; k <= depth; k++)
        cube(
          x,
          y + 0.15 - k * 0.8,
          z,
          1,
          0.83,
          1,
          ["#316a4f", "#2c5a48", "#244947", "#1a3a3a"][
            Math.min(k - 1 + Math.floor(rand() * 2), 3)
          ],
        );
      if (dist > 2 && rand() > 0.45) {
        const tint = rand() > 0.5 ? "#bdfa89" : "#80ce52";
        for (let j = 0; j < 3; j++)
          cube(
            x + rand() * 0.6 - 0.3,
            y + 0.39,
            z + rand() * 0.6 - 0.3,
            0.09,
            rand() * 0.5 + 0.17,
            0.1,
            tint,
          );
      }
      if (dist > 2 && rand() > 0.83)
        cube(
          x - 0.23,
          y + 0.56,
          z + 0.2,
          0.22,
          0.22,
          0.22,
          rand() > 0.6 ? "#ffc973" : "#e2ffad",
        );
    }
  function pine(x, z, b, s) {
    cube(x, b + 0.6 * s, z, 0.35 * s, 1.5 * s, 0.35 * s, "#684732");
    const tones = ["#125744", "#17714d", "#289559", "#43b95c", "#87d96f"];
    for (let i = 0; i < 5; i++) {
      const w = [1.85, 1.37, 1.52, 0.97, 0.48][i] * s;
      cube(x, b + (1.24 + i * 0.47) * s, z, w, 0.57 * s, w, tones[i]);
    }
  }
  pine(-4, -1.6, -1.5, 1.2);
  pine(-4.8, 0.3, -1.7, 0.8);
  pine(-2.9, 1.7, -1.45, 0.65);
  pine(3, -3.1, -1.45, 1.23);
  pine(4.45, -1.7, -1.24, 0.86);
  pine(4.55, 0.92, -1.26, 0.56);
  pine(-1.8, -3.8, -1.45, 0.58);
  for (const [x, z] of [
    [-1, 3.7],
    [2.6, 2.7],
    [3.35, 2.1],
    [-4, 2.4],
    [0.3, 4.2],
  ]) {
    cube(x, -1.12, z, 0.7, 0.62, 0.78, "#799484");
    cube(x + 0.44, -1.23, z + 0.21, 0.36, 0.41, 0.4, "#a3b49b");
  }
  for (const [x, z, w] of [
    [-7, 1, 1.2],
    [6, -4, 1.3],
    [8, 0, 0.7],
    [-7, -4, 0.67],
    [5, 4, 0.84],
    [-5, 4.6, 0.6],
  ]) {
    const y = -1.3 - rand() * 2;
    cube(x, y, z, w, w, w, "#224846");
    cube(x, y + w * 0.55, z, w, 0.25, w, "#83db63");
  }
  cube(0, -1.31, 0, 3.6, 0.42, 3.6, "#1e433c");
  cube(0, -1.05, 0, 3.24, 0.19, 3.24, "#a1ff8f");
  cube(0, -0.85, 0, 3.03, 0.29, 3.03, "#295049");
  cube(0, -0.67, 0, 2.45, 0.14, 2.45, "#62e98c");
  cube(0, -0.55, 0, 1.88, 0.11, 1.88, "#ccff95");
  const hue = level < 10 ? "#ff7049" : level < 21 ? "#ffbb45" : "#aaff54";
  const grid = [
    "0111001110",
    "1111111111",
    "1111111111",
    "1111111111",
    "0111111110",
    "0011111100",
    "0001111000",
    "0000110000",
  ];
  grid.forEach((line, j) =>
    [...line].forEach((v, i) => {
      if (v === "0") return;
      const x = (i - 4.5) * 0.426,
        y = (3.5 - j) * 0.426;
      cube(
        x,
        y,
        0,
        0.428,
        0.428,
        0.78,
        new THREE.Color(hue).multiplyScalar(0.54),
        heart,
      );
      cube(
        x,
        y,
        0.414,
        0.428,
        0.428,
        0.074,
        (i === 1 && j === 2) || (j === 1 && i === 2) ? "#f4ffe0" : hue,
        heart,
      );
    }),
  );

  for (let i = 0; i < 42; i++) {
    const x = rand() * 18 - 9,
      y = rand() * 8 - 3,
      z = rand() * 7 - 4;
    const w = rand() * 0.085 + 0.034;

    cube(x, y, z, w, w, w, i % 2 ? "#c5ff87" : "#66dc98");
  }
  const geometry = new THREE.BoxGeometry(),
    mat = new THREE.MeshLambertMaterial();
  const lightMat = new THREE.MeshLambertMaterial({
    emissive: hue,
    emissiveIntensity: 0.33,
  });
  const sky = new THREE.HemisphereLight(0xffffff, 0x627280, 1.66);
  const sun = new THREE.DirectionalLight(0xfffbea, 2.04);
  sun.position.set(-6, 10, 6);
  scene.add(sky, sun);
  const glow = new THREE.PointLight(hue, 20, 6);
  glow.position.set(0, 1, 0);
  island.add(glow);
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  let renderer;
  if (context) {
    renderer = new THREE.WebGLRenderer({
      canvas,
      context,
      alpha: true,
      antialias: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    for (const parent of [island, heart]) {
      const set = cubes.filter((c) => c.parent === parent);
      const mesh = new THREE.InstancedMesh(
        geometry,
        parent === heart ? lightMat : mat,
        set.length,
      );
      set.forEach((c, i) => {
        mesh.setMatrixAt(
          i,
          new THREE.Matrix4()
            .makeScale(c.w, c.h, c.d)
            .setPosition(c.x, c.y, c.z),
        );
        mesh.setColorAt(i, new THREE.Color(c.color));
      });
      parent.add(mesh);
    }
  }
  function fallback() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = 1100;
    canvas.height = 600;
    scene.updateMatrixWorld();
    const project = (c, x, y, z) =>
      new THREE.Vector3(
        c.x + (x * c.w) / 2,
        c.y + (y * c.h) / 2,
        c.z + (z * c.d) / 2,
      )
        .applyMatrix4(c.parent.matrixWorld)
        .project(camera);
    const faces = [];
    for (const c of cubes) {
      const points = [
        [-1, 1, 1],
        [1, 1, 1],
        [1, 1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [1, -1, -1],
      ].map((p) => project(c, ...p));
      for (const [ix, factor] of [
        [[0, 1, 2, 3], 1.22],
        [[0, 1, 5, 4], 1],
        [[1, 2, 6, 5], 0.48],
      ]) {
        const pts = ix.map((k) => points[k]);
        faces.push({
          pts,
          depth: pts.reduce((n, p) => n + p.z, 0),
          color: new THREE.Color(c.color).multiplyScalar(factor).getStyle(),
        });
      }
    }
    for (const f of faces.sort((a, b) => b.depth - a.depth)) {
      ctx.fillStyle = ctx.strokeStyle = f.color;
      ctx.beginPath();
      f.pts.forEach((p) => ctx.lineTo((p.x + 1) * 550, (1 - p.y) * 300));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let target = 0,
    last = -1,
    active = true,
    raf;
  const parent = canvas.closest("section");
  const move = (e) => {
    const r = parent.getBoundingClientRect();
    target = ((e.clientX - r.left) / r.width - 0.5) * 0.32;
  };
  const leave = () => (target = 0);
  function draw(t) {
    if (renderer && active && !reduce.matches)
      raf = requestAnimationFrame(draw);
    if (t && t - last < 32) return;
    last = t;
    const time = reduce.matches ? 0 : t * 0.001;
    island.rotation.y +=
      ((reduce.matches ? 0 : target) - island.rotation.y) * 0.13;
    heart.position.y = 2.45 + Math.sin(time * 1.6) * 0.16;
    heart.rotation.y = 0.14 + Math.sin(time * 0.7) * 0.16;
    if (renderer) renderer.render(scene, camera);
    else fallback();
  }
  function refresh() {
    cancelAnimationFrame(raf);
    if (renderer)
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    draw(0);
  }
  const observer = new IntersectionObserver(([e]) => {
    active = e.isIntersecting;
    refresh();
  });
  const resize = new ResizeObserver(refresh);
  observer.observe(canvas);
  resize.observe(canvas);
  parent.addEventListener("pointermove", move);
  parent.addEventListener("pointerleave", leave);
  reduce.addEventListener("change", refresh);
  canvas.dataset.mode = renderer ? "webgl" : "projected";
  return () => {
    observer.disconnect();
    resize.disconnect();
    cancelAnimationFrame(raf);
    reduce.removeEventListener("change", refresh);
    parent.removeEventListener("pointermove", move);
    parent.removeEventListener("pointerleave", leave);
    scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
    lightMat.dispose();
    geometry.dispose();
    mat.dispose();
    renderer?.dispose();
  };
}
export default function Island({ level = 60 }) {
  const el = useRef();
  useEffect(() => landscape(el.current, level), [level]);
  return <canvas className="island" ref={el} aria-hidden="true" />;
}
