import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MAX_OBJECTS = 150;
const STATUS_Y = { pending: -2.4, 'in-progress': 0.25, completed: 3.1 };
const PRIORITY_SCALE = { low: 0.72, medium: 1.0, high: 1.38 };
const DEFAULT_CAM = new THREE.Vector3(0, 2.2, 13.5);
const DEFAULT_TARGET = new THREE.Vector3(0, 0.2, 0);

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (_) {
    return false;
  }
}

function hashCategory(cat) {
  const s = String(cat || 'General');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) % 360;
  const rad = (h * Math.PI) / 180;
  const dist = s === 'General' ? 0 : 4.2;
  return { x: Math.cos(rad) * dist, z: Math.sin(rad) * dist };
}

function isOverdue(t) {
  if (!t.dueDate || t.status === 'completed') return false;
  const today = new Date().toISOString().slice(0, 10);
  return String(t.dueDate).slice(0, 10) < today;
}

function makeLabelSprite(text, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = '600 22px Inter, Arial, sans-serif';
  ctx.fillStyle = colorHex;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 8, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.78 });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(4.5, 0.8, 1);
  return { sprite, tex, mat };
}

export function createScene3D(container, tooltipEl, callbacks) {
  if (!hasWebGL()) {
    return {
      supported: false,
      update() {},
      show() {},
      hide() {},
      resetCamera() {},
      focusOverdue() { return false; },
      setTheme() {},
      dispose() {},
    };
  }

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let darkMode = document.documentElement.getAttribute('data-theme') === 'dark';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(darkMode ? '#131316' : '#F4F4F6');

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.copy(DEFAULT_CAM);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 4.5;
  controls.maxDistance = 26;
  controls.target.copy(DEFAULT_TARGET);

  const hemi = new THREE.HemisphereLight('#FDFDFD', '#9E9EA8', 1.15);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight('#FDFDFD', 0.7);
  dir.position.set(6, 10, 7);
  scene.add(dir);

  const grid = new THREE.GridHelper(16, 16, '#D2D2D4', '#E7E7E7');
  grid.position.y = -3.8;
  scene.add(grid);

  // Horizontal zone rings & floating labels
  const zoneGroup = new THREE.Group();
  scene.add(zoneGroup);
  const zoneAssets = [];

  function buildZones() {
    while (zoneGroup.children.length) zoneGroup.remove(zoneGroup.children[0]);
    zoneAssets.forEach((a) => {
      if (a.geom) a.geom.dispose();
      if (a.mat) a.mat.dispose();
      if (a.tex) a.tex.dispose();
    });
    zoneAssets.length = 0;

    const ringColor = darkMode ? '#313139' : '#D2D2D4';
    const labelColor = darkMode ? '#9E9EA8' : '#66666C';
    const zones = [
      { y: STATUS_Y.completed, text: 'COMPLETED (FLOATING)' },
      { y: STATUS_Y['in-progress'], text: 'IN PROGRESS' },
      { y: STATUS_Y.pending, text: 'PENDING (GROUNDED)' },
    ];

    zones.forEach((z) => {
      const geom = new THREE.RingGeometry(6.35, 6.42, 64);
      const mat = new THREE.MeshBasicMaterial({ color: ringColor, side: THREE.DoubleSide, transparent: true, opacity: 0.7 });
      const ring = new THREE.Mesh(geom, mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = z.y;
      zoneGroup.add(ring);
      zoneAssets.push({ geom, mat });

      const lbl = makeLabelSprite(z.text, labelColor);
      lbl.sprite.position.set(-5.6, z.y + 0.45, 0);
      zoneGroup.add(lbl.sprite);
      zoneAssets.push({ tex: lbl.tex, mat: lbl.mat });
    });
  }
  buildZones();

  const group = new THREE.Group();
  scene.add(group);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2(-99, -99);
  const items = [];
  let active = false;
  let rafId = null;
  let hoveredMesh = null;
  const clockStart = performance.now();
  let camGoal = null;
  let targetGoal = null;

  function clearObjects() {
    while (group.children.length) {
      const m = group.children[0];
      group.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    items.length = 0;
    hoveredMesh = null;
    if (tooltipEl) tooltipEl.hidden = true;
  }

  function resize() {
    const w = container.clientWidth || 640;
    const h = container.clientHeight || 440;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function update(tasks) {
    clearObjects();
    const list = (tasks || []).slice(0, MAX_OBJECTS);

    list.forEach((t, idx) => {
      const cluster = hashCategory(t.category);
      const angle = (idx * 2.39996) % (Math.PI * 2);
      const spread = 0.7 + (idx % 5) * 0.42;
      const baseX = cluster.x + Math.cos(angle) * spread;
      const baseZ = cluster.z + Math.sin(angle) * spread;
      const targetY = (STATUS_Y[t.status] !== undefined ? STATUS_Y[t.status] : 0) + ((idx % 3) - 1) * 0.35;

      const scale = PRIORITY_SCALE[t.priority] || 1.0;
      let geom;
      if (t.type === 'avoid') {
        const h = Math.min(3.4, 0.55 + ((t.streak && t.streak.current) || 0) * 0.28);
        geom = new THREE.BoxGeometry(0.55 * scale, h, 0.55 * scale);
      } else {
        geom = new THREE.SphereGeometry(0.42 * scale, 22, 18);
      }

      let color = '#66666C';
      if (isOverdue(t)) color = '#FF634A';
      else if (t.status === 'completed') color = '#FDFDFD';
      else if (t.status === 'in-progress') color = darkMode ? '#9E9EA8' : '#17171A';
      else color = '#B8B8BE';

      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.72,
        metalness: 0.06,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(baseX, targetY, baseZ);
      mesh.userData = {
        task: t,
        baseX,
        baseZ,
        targetY,
        phase: idx * 0.7,
        overdue: isOverdue(t),
      };
      group.add(mesh);
      items.push(mesh);
    });
  }

  function tweenCamera(pos, tgt) {
    if (reducedMotion) {
      camera.position.copy(pos);
      controls.target.copy(tgt);
      controls.update();
      return;
    }
    camGoal = pos.clone();
    targetGoal = tgt.clone();
  }

  function resetCamera() {
    tweenCamera(DEFAULT_CAM, DEFAULT_TARGET);
  }

  function focusOverdue() {
    const first = items.find((m) => m.userData.overdue);
    if (!first) return false;
    const p = first.position;
    tweenCamera(new THREE.Vector3(p.x + 2.8, p.y + 1.4, p.z + 4.4), p);
    return true;
  }

  function setTheme(isDark) {
    darkMode = !!isDark;
    scene.background = new THREE.Color(darkMode ? '#131316' : '#F4F4F6');
    buildZones();
  }

  function onPointerMove(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(items, false);
    if (hits.length > 0) {
      const m = hits[0].object;
      hoveredMesh = m;
      const t = m.userData.task;
      if (tooltipEl) {
        const due = t.dueDate ? ` · Due ${String(t.dueDate).slice(0, 10)}` : '';
        tooltipEl.textContent = `${t.title} (${t.status}${due})`;
        tooltipEl.style.left = `${e.clientX - rect.left + 12}px`;
        tooltipEl.style.top = `${e.clientY - rect.top + 12}px`;
        tooltipEl.hidden = false;
      }
      renderer.domElement.style.cursor = 'pointer';
    } else {
      hoveredMesh = null;
      if (tooltipEl) tooltipEl.hidden = true;
      renderer.domElement.style.cursor = 'grab';
    }
  }

  function onClick() {
    if (hoveredMesh && callbacks && callbacks.onSelect) {
      callbacks.onSelect(hoveredMesh.userData.task);
    }
  }

  function onDblClick() {
    if (hoveredMesh && callbacks && callbacks.onComplete) {
      const t = hoveredMesh.userData.task;
      hoveredMesh.userData.targetY = STATUS_Y.completed;
      callbacks.onComplete(t);
    }
  }

  function animate(now) {
    if (!active || document.hidden) return;
    rafId = requestAnimationFrame(animate);

    if (camGoal && targetGoal) {
      camera.position.lerp(camGoal, 0.08);
      controls.target.lerp(targetGoal, 0.08);
      if (camera.position.distanceTo(camGoal) < 0.05) {
        camGoal = null;
        targetGoal = null;
      }
    }

    const tSec = (now - clockStart) / 1000;
    for (const m of items) {
      const u = m.userData;
      m.position.y += (u.targetY - m.position.y) * 0.08;

      if (!reducedMotion) {
        if (u.task.status === 'completed') {
          m.position.y += Math.sin(tSec * 0.9 + u.phase) * 0.004;
          m.position.x = u.baseX + Math.cos(tSec * 0.35 + u.phase) * 0.14;
        } else if (u.task.status === 'in-progress') {
          const pulse = 1 + Math.sin(tSec * 2.1 + u.phase) * 0.05;
          m.scale.setScalar(pulse);
        } else {
          m.position.x = u.baseX + Math.cos(tSec * 0.45 + u.phase) * 0.08;
          m.position.z = u.baseZ + Math.sin(tSec * 0.45 + u.phase) * 0.08;
        }
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  function startLoop() {
    if (!active || rafId || document.hidden) return;
    resize();
    rafId = requestAnimationFrame(animate);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  const onVisibility = () => {
    if (document.hidden) stopLoop();
    else if (active) startLoop();
  };

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibility);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('click', onClick);
  renderer.domElement.addEventListener('dblclick', onDblClick);

  return {
    supported: true,
    update,
    resetCamera,
    focusOverdue,
    setTheme,
    show() {
      active = true;
      startLoop();
    },
    hide() {
      active = false;
      stopLoop();
      clearObjects();
    },
    dispose() {
      stopLoop();
      clearObjects();
      zoneAssets.forEach((a) => {
        if (a.geom) a.geom.dispose();
        if (a.mat) a.mat.dispose();
        if (a.tex) a.tex.dispose();
      });
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('dblclick', onDblClick);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    },
  };
}
