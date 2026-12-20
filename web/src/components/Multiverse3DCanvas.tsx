import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { api } from '../lib/api';
import type { Alert, Mission, Planet, Telemetry, UniverseDetail, UniverseSummary } from '../types';

export type MultiverseView = 'overview' | 'planet' | 'system' | 'universe';

interface Props {
  universes: UniverseSummary[];
  telemetry: Telemetry | null;
  activeAlert: Alert | null;
  activeMission: Mission | null;
  focusMode: MultiverseView;
  onSelectPlanet: (planet: Planet | null) => void;
}

const SPACE = 0x000000;
const CYAN = 0x34d399;
const SAFE = 0x34d399;
const AMBER = 0xf0cc5c;
const DANGER = 0xef4444;
const PURPLE = 0xb77aff;
const NEBULA_PALETTE = [0x7d83d8, 0xd99a42, 0x75b8c7, 0x9a75c7, 0x34d399, 0xb77c96];

function seeded(seedText: string): () => number {
  let seed = 0;
  for (const char of seedText) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeNebulaTexture(color: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const rgb = new THREE.Color(color);
  const red = Math.round(rgb.r * 255), green = Math.round(rgb.g * 255), blue = Math.round(rgb.b * 255);
  const gradient = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  gradient.addColorStop(0, `rgba(${red},${green},${blue},.44)`);
  gradient.addColorStop(.36, `rgba(${red},${green},${blue},.19)`);
  gradient.addColorStop(1, `rgba(${red},${green},${blue},0)`);
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 256, 256);
  ctx.save(); ctx.translate(128, 128); ctx.rotate(.4);
  for (let arm = 0; arm < 3; arm += 1) {
    ctx.rotate((Math.PI * 2) / 3);
    ctx.beginPath();
    for (let step = 0; step <= 120; step += 1) {
      const angle = step * .075;
      const radius = 5 + step * .72;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius * .58;
      if (step === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${red},${green},${blue},.24)`;
    ctx.lineWidth = 5; ctx.shadowColor = `rgb(${red},${green},${blue})`; ctx.shadowBlur = 12; ctx.stroke();
  }
  ctx.restore();
  return new THREE.CanvasTexture(canvas);
}

function makeLabelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = '700 36px Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#34d399'; ctx.shadowColor = '#34d399'; ctx.shadowBlur = 16;
  ctx.fillText(text, 256, 48);
  return new THREE.CanvasTexture(canvas);
}

function makePlanetTexture(biome: string): { texture: THREE.CanvasTexture; bump: THREE.CanvasTexture; roughness: THREE.CanvasTexture; emissive: THREE.CanvasTexture; tint: number; ring: boolean } {
  const name = biome.toLowerCase();
  const palettes: Record<string, { base: string; land: string; cloud: string; glow: number; ring: boolean }> = {
    oceanic: { base: '#08365c', land: '#2d9b76', cloud: '#e6f2ff', glow: 0x38baff, ring: false },
    temperate: { base: '#12446a', land: '#3f985e', cloud: '#e8f4ef', glow: 0x62dcff, ring: false },
    verdant: { base: '#0d4a43', land: '#74bd69', cloud: '#c7f8e9', glow: 0x53f0c9, ring: false },
    desert: { base: '#8e4e26', land: '#dca85e', cloud: '#ffd7a0', glow: 0xffb45f, ring: false },
    tundra: { base: '#426d91', land: '#c4e7f6', cloud: '#f5fcff', glow: 0x8de7ff, ring: false },
    crystalline: { base: '#282c69', land: '#8ac9ff', cloud: '#e1eaff', glow: 0x9a9cff, ring: true },
    volcanic: { base: '#211c2b', land: '#e84f2c', cloud: '#ff9b53', glow: 0xff623e, ring: false },
    radiant: { base: '#46336d', land: '#e6c875', cloud: '#f7e8ff', glow: 0xc78aff, ring: true },
  };
  const palette = palettes[name] ?? palettes.temperate;
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = palette.base; ctx.fillRect(0, 0, 512, 256);
  const random = seeded(biome);
  for (let index = 0; index < 80; index += 1) {
    const x = random() * 512, y = random() * 256;
    const width = 10 + random() * 78, height = 4 + random() * 30;
    ctx.beginPath(); ctx.ellipse(x, y, width, height, random() * Math.PI, 0, Math.PI * 2);
    ctx.fillStyle = index % 3 === 0 ? palette.cloud : palette.land;
    ctx.globalAlpha = .14 + random() * .3; ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (name.includes('ocean') || name.includes('temperate') || name.includes('verdant')) {
    for (let stripe = 0; stripe < 12; stripe += 1) {
      ctx.beginPath(); ctx.moveTo(0, stripe * 25); ctx.bezierCurveTo(140, stripe * 25 - 15, 300, stripe * 25 + 18, 512, stripe * 25 - 2);
      ctx.strokeStyle = palette.cloud; ctx.globalAlpha = .16; ctx.lineWidth = 4 + random() * 5; ctx.stroke();
    }
  } else if (name.includes('desert') || name.includes('tundra')) {
    for (let stripe = 0; stripe < 9; stripe += 1) {
      ctx.beginPath(); ctx.moveTo(0, stripe * 31); ctx.quadraticCurveTo(250, stripe * 31 + 18, 512, stripe * 31 - 8);
      ctx.strokeStyle = palette.cloud; ctx.globalAlpha = .19; ctx.lineWidth = 8; ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512; bumpCanvas.height = 256;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  bumpCtx.fillStyle = '#777777'; bumpCtx.fillRect(0, 0, 512, 256);
  const bumpRandom = seeded(`${biome}-surface-height`);
  for (let index = 0; index < 180; index += 1) {
    const x = bumpRandom() * 512, y = bumpRandom() * 256;
    bumpCtx.beginPath(); bumpCtx.ellipse(x, y, 3 + bumpRandom() * 24, 2 + bumpRandom() * 11, bumpRandom() * Math.PI, 0, Math.PI * 2);
    const level = Math.round(95 + bumpRandom() * 105);
    bumpCtx.fillStyle = `rgb(${level},${level},${level})`; bumpCtx.fill();
  }
  const bump = new THREE.CanvasTexture(bumpCanvas); bump.anisotropy = 8;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512; roughCanvas.height = 256;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughnessValue = name.includes('desert') || name.includes('volcanic') ? 218 : name.includes('ocean') ? 148 : 184;
  roughCtx.fillStyle = `rgb(${roughnessValue},${roughnessValue},${roughnessValue})`; roughCtx.fillRect(0, 0, 512, 256);
  const roughness = new THREE.CanvasTexture(roughCanvas); roughness.anisotropy = 8;

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = 512; emissiveCanvas.height = 256;
  const emissiveCtx = emissiveCanvas.getContext('2d')!;
  emissiveCtx.fillStyle = '#000000'; emissiveCtx.fillRect(0, 0, 512, 256);
  if (name.includes('volcanic')) {
    emissiveCtx.strokeStyle = '#e94d24'; emissiveCtx.lineWidth = 3;
    for (let index = 0; index < 23; index += 1) {
      const x = bumpRandom() * 512, y = bumpRandom() * 256;
      emissiveCtx.beginPath(); emissiveCtx.moveTo(x, y);
      emissiveCtx.lineTo(x + (bumpRandom() - .5) * 58, y + (bumpRandom() - .5) * 48); emissiveCtx.stroke();
    }
  } else if (name.includes('ocean') || name.includes('temperate')) {
    emissiveCtx.fillStyle = 'rgba(255,225,160,.72)';
    for (let index = 0; index < 65; index += 1) {
      const x = bumpRandom() * 512, y = bumpRandom() * 256;
      emissiveCtx.fillRect(x, y, 1.5 + bumpRandom() * 2.5, 1.5 + bumpRandom() * 2.5);
    }
  }
  const emissive = new THREE.CanvasTexture(emissiveCanvas);
  emissive.colorSpace = THREE.SRGBColorSpace; emissive.anisotropy = 8;
  return { texture, bump, roughness, emissive, tint: palette.glow, ring: palette.ring };
}

function appendSpiral(scene: THREE.Scene, position: THREE.Vector3, color: number): void {
  const points: number[] = [];
  const colors: number[] = [];
  const colorObject = new THREE.Color(color);
  for (let arm = 0; arm < 3; arm += 1) {
    for (let index = 0; index < 95; index += 1) {
      const t = index / 94;
      const angle = t * Math.PI * 5.1 + arm * Math.PI * 2 / 3;
      const radius = .35 + t * 4.6;
      points.push(position.x + Math.cos(angle) * radius, position.y + Math.sin(angle * 1.7) * .28, position.z + Math.sin(angle) * radius * .62);
      const fade = .25 + (1 - t) * .48;
      colors.push(colorObject.r * fade, colorObject.g * fade, colorObject.b * fade);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const cloud = new THREE.Points(geometry, new THREE.PointsMaterial({ size: .23, vertexColors: true, transparent: true, opacity: .52, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(cloud);
}

function atmosphereMaterial(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { glowColor: { value: new THREE.Color(color) }, intensity: { value: .72 } },
    vertexShader: `varying vec3 vNormal; varying vec3 vViewPosition;
      void main(){ vec4 mvPosition=modelViewMatrix*vec4(position,1.0); vNormal=normalize(normalMatrix*normal); vViewPosition=-mvPosition.xyz; gl_Position=projectionMatrix*mvPosition; }`,
    fragmentShader: `uniform vec3 glowColor; uniform float intensity; varying vec3 vNormal; varying vec3 vViewPosition;
      void main(){ vec3 viewDir=normalize(vViewPosition); float rim=pow(1.0-max(dot(normalize(vNormal),viewDir),0.0),2.25); gl_FragColor=vec4(glowColor, rim*intensity); }`,
    side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
}

function solarCoronaMaterial(color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { glowColor: { value: new THREE.Color(color) }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vNormal; varying vec3 vViewPosition;
      void main(){ vec4 mvPosition=modelViewMatrix*vec4(position,1.0); vNormal=normalize(normalMatrix*normal); vViewPosition=-mvPosition.xyz; gl_Position=projectionMatrix*mvPosition; }`,
    fragmentShader: `uniform vec3 glowColor; uniform float uTime; varying vec3 vNormal; varying vec3 vViewPosition;
      void main(){ float limb=1.0-abs(dot(normalize(vNormal),normalize(vViewPosition))); float pulse=.72+.28*sin(uTime*2.1+vNormal.y*8.0); float corona=pow(max(limb,0.0),1.55)*pulse; gl_FragColor=vec4(glowColor,corona*.72); }`,
    side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
}

function appendCrisisEffect(
  parent: THREE.Object3D, position: THREE.Vector3, hazard: string,
  animatables: { object: THREE.Object3D; kind: string; phase: number }[],
): void {
  const kind = hazard.toUpperCase();
  const addRing = (color: number, radius: number, rotation: THREE.Euler, label: string) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, .035, 6, 100),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .88 }),
    );
    ring.position.copy(position); ring.rotation.copy(rotation); parent.add(ring);
    animatables.push({ object: ring, kind: label, phase: animatables.length * .7 });
  };
  if (['QUANTUM_STORM', 'RADIATION_FLARE', 'PLASMA_SURGE'].includes(kind)) {
    [0, 1, 2].forEach((index) => addRing(index === 1 ? AMBER : CYAN, 1.55 + index * .32,
      new THREE.Euler(.45 + index * .7, .35 + index * .4, index * .55), 'storm-ring'));
    const lightningPoints: number[] = [];
    const random = seeded(kind + position.x);
    for (let arc = 0; arc < 10; arc += 1) {
      const angle = random() * Math.PI * 2;
      const radius = 1.25 + random() * .45;
      const start = new THREE.Vector3(position.x + Math.cos(angle) * radius, position.y + (random() - .5), position.z + Math.sin(angle) * radius);
      const middle = start.clone().add(new THREE.Vector3((random() - .5) * 1.2, (random() - .5) * 1.5, (random() - .5) * 1.2));
      const end = start.clone().add(new THREE.Vector3((random() - .5) * 2.0, (random() - .5) * 2.0, (random() - .5) * 2.0));
      lightningPoints.push(...start.toArray(), ...middle.toArray(), ...middle.toArray(), ...end.toArray());
    }
    const lightningGeometry = new THREE.BufferGeometry();
    lightningGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lightningPoints, 3));
    const lightning = new THREE.LineSegments(lightningGeometry, new THREE.LineBasicMaterial({ color: 0x9af3ff, transparent: true, opacity: .94 }));
    parent.add(lightning); animatables.push({ object: lightning, kind: 'lightning', phase: .4 });
  } else if (['VOID_RIFT', 'DIMENSIONAL_RIFT', 'INCURSION'].includes(kind)) {
    const tear = new THREE.Mesh(new THREE.TorusGeometry(1.2, .16, 10, 64),
      new THREE.MeshBasicMaterial({ color: PURPLE, transparent: true, opacity: .96 }));
    tear.position.copy(position).add(new THREE.Vector3(0, 1.8, 0)); tear.rotation.x = Math.PI / 2;
    tear.scale.set(.46, 1.8, 1); parent.add(tear); animatables.push({ object: tear, kind: 'rift', phase: .2 });
    const particles = new THREE.Group();
    const random = seeded(kind + 'particles');
    for (let index = 0; index < 160; index += 1) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(.035 + random() * .04, 6, 6),
        new THREE.MeshBasicMaterial({ color: index % 2 ? PURPLE : 0xff70d0 }));
      const angle = random() * Math.PI * 2, radius = 1.7 + random() * 1.3;
      dot.position.set(position.x + Math.cos(angle) * radius, position.y + (random() - .5) * 3, position.z + Math.sin(angle) * radius);
      particles.add(dot);
    }
    parent.add(particles); animatables.push({ object: particles, kind: 'rift-particles', phase: 1.1 });
  } else if (['THERMAL_COLLAPSE', 'SEISMIC_WARNING', 'VOLCANIC'].includes(kind)) {
    [0, 1, 2].forEach((index) => addRing(index === 0 ? 0xff5b32 : 0xffa34d, 1.45 + index * .42,
      new THREE.Euler(Math.PI / 2 + index * .22, index * .47, .5), 'shockwave'));
    const crackVertices: number[] = [];
    const random = seeded(kind + 'cracks');
    for (let crack = 0; crack < 14; crack += 1) {
      const angle = random() * Math.PI * 2;
      const start = new THREE.Vector3(position.x + Math.cos(angle) * .55, position.y + Math.sin(angle) * .55, position.z + .7);
      const kink = start.clone().add(new THREE.Vector3((random() - .5) * .7, (random() - .5) * .7, .15));
      const end = kink.clone().add(new THREE.Vector3((random() - .5) * .9, (random() - .5) * .9, -.55));
      crackVertices.push(...start.toArray(), ...kink.toArray(), ...kink.toArray(), ...end.toArray());
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(crackVertices, 3));
    const fissures = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xff6739, transparent: true, opacity: .98 }));
    parent.add(fissures); animatables.push({ object: fissures, kind: 'fissures', phase: .8 });
    const embers = new THREE.Group();
    for (let index = 0; index < 42; index += 1) {
      const ember = new THREE.Mesh(new THREE.SphereGeometry(.035 + random() * .035, 6, 6),
        new THREE.MeshBasicMaterial({ color: index % 3 === 0 ? 0xffe0a0 : 0xff6739, transparent: true, opacity: .9 }));
      const angle = random() * Math.PI * 2;
      ember.position.set(Math.cos(angle) * (1.2 + random()), -1.8 + random() * 3.6, Math.sin(angle) * (1.2 + random()));
      embers.add(ember);
    }
    parent.add(embers); animatables.push({ object: embers, kind: 'embers', phase: .4 });
  } else if (['ASTEROID_BARRAGE', 'ORBITAL_DEBRIS', 'METEOR_IMPACT'].includes(kind)) {
    const meteors = new THREE.Group();
    const random = seeded(kind + 'meteors');
    for (let index = 0; index < 16; index += 1) {
      const meteor = new THREE.Group();
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(.10 + random() * .13, 0),
        new THREE.MeshBasicMaterial({ color: index % 2 ? 0xffd18a : 0xff744e }));
      const trail = new THREE.Mesh(new THREE.ConeGeometry(.075, .92, 7),
        new THREE.MeshBasicMaterial({ color: index % 2 ? 0xff9b53 : 0xff572f, transparent: true, opacity: .68, depthWrite: false }));
      trail.position.y = -.46;
      meteor.add(core, trail);
      const angle = random() * Math.PI * 2;
      meteor.position.set(position.x + Math.cos(angle) * (2 + random()), position.y + 1.8 + random() * 2, position.z + Math.sin(angle) * (2 + random()));
      meteors.add(meteor);
    }
    parent.add(meteors); animatables.push({ object: meteors, kind: 'meteors', phase: 1.4 });

    const orbitingDebris = new THREE.Group();
    for (let index = 0; index < 11; index += 1) {
      const fragment = new THREE.Mesh(new THREE.DodecahedronGeometry(.08 + random() * .13, 0),
        new THREE.MeshStandardMaterial({ color: 0x534b46, emissive: 0x6b2a16, emissiveIntensity: .55, roughness: .92, metalness: .28 }));
      const angle = index / 11 * Math.PI * 2;
      const radius = 1.75 + random() * .48;
      fragment.position.set(Math.cos(angle) * radius, (random() - .5) * .5, Math.sin(angle) * radius);
      orbitingDebris.add(fragment);
    }
    parent.add(orbitingDebris); animatables.push({ object: orbitingDebris, kind: 'orbit-debris', phase: .7 });

    const impactFlashes = new THREE.Group();
    for (let index = 0; index < 4; index += 1) {
      const flash = new THREE.Mesh(new THREE.SphereGeometry(.38, 16, 12),
        new THREE.MeshBasicMaterial({ color: index % 2 ? 0xff8c43 : 0xfff0c0, transparent: true, opacity: 0, depthWrite: false }));
      const angle = index / 4 * Math.PI * 2;
      flash.position.set(Math.cos(angle) * .96, -.15 + (index % 2) * .32, Math.sin(angle) * .96);
      impactFlashes.add(flash);
    }
    parent.add(impactFlashes); animatables.push({ object: impactFlashes, kind: 'impact-flashes', phase: .25 });
    [0, 1].forEach((index) => addRing(AMBER, 1.8 + index * .6, new THREE.Euler(1.1, .4 + index, .2), 'impact-ring'));
  } else {
    [0, 1, 2].forEach((index) => addRing(0x71eea8, 1.5 + index * .35,
      new THREE.Euler(.4 + index * .5, .3, index * .6), 'toxic-ring'));
    const haze = new THREE.Group();
    const random = seeded(kind + 'haze');
    for (let index = 0; index < 24; index += 1) {
      const cloud = new THREE.Mesh(new THREE.SphereGeometry(.35 + random() * .62, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0x80ed83, transparent: true, opacity: .12, depthWrite: false }));
      cloud.position.set(position.x + (random() - .5) * 3, position.y + (random() - .5) * 2, position.z + (random() - .5) * 3);
      haze.add(cloud);
    }
    parent.add(haze); animatables.push({ object: haze, kind: 'toxic-haze', phase: .9 });
  }
}

export default function Multiverse3DCanvas({
  universes, telemetry, activeAlert, activeMission, focusMode, onSelectPlanet,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [detail, setDetail] = useState<UniverseDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;
  const missionRef = useRef(activeMission);
  missionRef.current = activeMission;

  useEffect(() => {
    if (focusMode === 'overview' || !activeAlert?.origin_universe) { setDetail(null); return; }
    let active = true;
    setLoading(true);
    void api.universe(activeAlert.origin_universe).then((response) => {
      if (active) setDetail(response);
    }).catch(() => { if (active) setDetail(null); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [focusMode, activeAlert?.origin_universe]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || universes.length === 0) return;
    const width = Math.max(1, mount.clientWidth);
    const height = Math.max(1, mount.clientHeight);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(SPACE);
    scene.fog = null;
    const camera = new THREE.PerspectiveCamera(44, width / height, .1, 2200);
    camera.position.set(0, 8, 132);
    const desiredCamera = new THREE.Vector3(0, 8, 132);
    const desiredTarget = new THREE.Vector3(0, 0, 0);
    let cameraTransitionActive = true;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.pointerEvents = 'auto';
    renderer.domElement.style.touchAction = 'none';
    mount.appendChild(renderer.domElement);
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), .52, .38, .72));

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = .06;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.rotateSpeed = .7;
    controls.zoomSpeed = .9;
    controls.panSpeed = .6;
    controls.minDistance = focusMode === 'planet' ? 4 : 10;
    controls.maxDistance = focusMode === 'overview' ? 240 : 160;
    controls.addEventListener('start', () => { cameraTransitionActive = false; });
    controls.enablePan = true;
    scene.add(new THREE.AmbientLight(0xc4d8c7, .68));
    const key = new THREE.PointLight(0xf0ccaa, 92, 270);
    key.position.set(24, 34, 58); scene.add(key);
    const fill = new THREE.PointLight(0x7a8fc0, 44, 240);
    fill.position.set(-42, -28, -35); scene.add(fill);

    const random = seeded('sanctuary-star-field');
    const starPositions: number[] = [];
    const starColors: number[] = [];
    for (let index = 0; index < 2200; index += 1) {
      starPositions.push((random() - .5) * 520, (random() - .5) * 360, (random() - .5) * 520);
      const color = new THREE.Color(index % 17 === 0 ? 0xf0cc8a : index % 9 === 0 ? 0x9bb7da : 0xcbd8d2);
      starColors.push(color.r, color.g, color.b);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('color', new THREE.Float32BufferAttribute(starColors, 3));
    const starMaterial = new THREE.PointsMaterial({ size: .36, vertexColors: true, transparent: true, opacity: .78, sizeAttenuation: true });
    const starField = new THREE.Points(starGeometry, starMaterial);
    scene.add(starField);

    const universePositions = new Map<string, THREE.Vector3>();
    universes.forEach((universe) => universePositions.set(universe.id,
      new THREE.Vector3(universe.x * .68, universe.y * .68, universe.z * .92)));

    let universeInstances: THREE.InstancedMesh | null = null;
    const clickable: THREE.Object3D[] = [];
    const planetMeshes = new Map<string, THREE.Mesh>();
    const planetPositions = new Map<string, THREE.Vector3>();
    const systemPositions = new Map<string, THREE.Vector3>();
    const orbitRecords: { mesh: THREE.Mesh; center: THREE.Vector3; radius: number; phase: number; speed: number }[] = [];
    const animatables: { object: THREE.Object3D; kind: string; phase: number }[] = [];
    let routeCurve: THREE.QuadraticBezierCurve3 | null = null;
    let routeGroup: THREE.Group | null = null;
    let routeDot: THREE.Mesh | null = null;
    let routeHalo: THREE.Mesh | null = null;
    let routeSignature = '';
    let safeZoneAnchor: THREE.Group | null = null;

    if (focusMode === 'overview' || !detail) {
      const geometry = new THREE.IcosahedronGeometry(1, 2);
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff, roughness: .3, metalness: .18, transparent: true, opacity: .76,
        emissive: 0x18243f, emissiveIntensity: .48, vertexColors: true,
      });
      universeInstances = new THREE.InstancedMesh(geometry, material, universes.length);
      universeInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const matrix = new THREE.Matrix4(), color = new THREE.Color();
      universes.forEach((universe, index) => {
        const position = universePositions.get(universe.id)!;
        const scale = (universe.dedicated_safe_zone ? 1.8 : 1.05) + (universe.quantum_stability / 100) * .35;
        matrix.compose(position, new THREE.Quaternion(), new THREE.Vector3(scale, scale, scale));
        universeInstances!.setMatrixAt(index, matrix);
        color.set(universe.dedicated_safe_zone ? SAFE : NEBULA_PALETTE[index % NEBULA_PALETTE.length]);
        universeInstances!.setColorAt(index, color);
      });
      universeInstances.instanceMatrix.needsUpdate = true;
      if (universeInstances.instanceColor) universeInstances.instanceColor.needsUpdate = true;
      scene.add(universeInstances);
      clickable.push(universeInstances);

      universes.forEach((universe, index) => {
        const position = universePositions.get(universe.id)!;
        const main = index < 18 || universe.dedicated_safe_zone;
        if (main) {
          const color = universe.dedicated_safe_zone ? SAFE : NEBULA_PALETTE[index % NEBULA_PALETTE.length];
          const cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeNebulaTexture(color), color, transparent: true, opacity: .76, depthWrite: false, blending: THREE.AdditiveBlending }));
          cloud.position.copy(position);
          cloud.scale.set(universe.dedicated_safe_zone ? 17 : 11, universe.dedicated_safe_zone ? 14 : 9, 1);
          scene.add(cloud);
          appendSpiral(scene, position, color);
        }
        if (universe.dedicated_safe_zone) {
          const shield = new THREE.Mesh(new THREE.SphereGeometry(3.3, 24, 18),
            new THREE.MeshBasicMaterial({ color: SAFE, wireframe: true, transparent: true, opacity: .24 }));
          shield.position.copy(position); scene.add(shield); animatables.push({ object: shield, kind: 'safe-shield', phase: index });
          const orbit = new THREE.Mesh(new THREE.TorusGeometry(4.0, .055, 6, 100),
            new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: .92 }));
          orbit.position.copy(position); orbit.rotation.x = Math.PI / 2.7; scene.add(orbit);
          const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLabelTexture('SAFE ZONE'), transparent: true, depthWrite: false }));
          label.position.copy(position).add(new THREE.Vector3(0, 6.0, 0));
          label.scale.set(9, 1.7, 1); scene.add(label);
        }
      });
      controls.target.set(0, 0, 0);
    }

    if (focusMode !== 'overview' && detail) {
      const interior = new THREE.Group(); scene.add(interior);
      const origin = new THREE.Vector3(0, 0, 0);
      const targetPlanetRecord = activeAlert
        ? detail.star_systems.flatMap((system) => system.planets).find((planet) => planet.id === activeAlert.source_planet_id)
        : undefined;
      const focusedSystems = focusMode === 'universe'
        ? detail.star_systems
        : detail.star_systems.filter((system) => system.id === targetPlanetRecord?.star_system_id);
      const systemCount = focusedSystems.length;
      focusedSystems.forEach((system, index) => {
        const angle = (index / Math.max(1, systemCount)) * Math.PI * 2;
        const radius = 11 + (index % 4) * 3.0;
        const center = new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle * 2.1) * 6, Math.sin(angle) * radius);
        systemPositions.set(system.id, center);
        const starColor = new THREE.Color(NEBULA_PALETTE[index % NEBULA_PALETTE.length]);
        const star = new THREE.Mesh(new THREE.SphereGeometry(.72, 24, 24),
          new THREE.MeshStandardMaterial({ color: index % 3 === 0 ? 0xfff1ba : 0xffe4a3, emissive: index % 3 === 0 ? 0xffc86a : 0xffa94d, emissiveIntensity: 2.1, roughness: .25, metalness: .08 }));
        star.position.copy(center); interior.add(star);
        const starLight = new THREE.PointLight(index % 3 === 0 ? 0xffdfaa : 0xffb96b, 13, 25);
        starLight.position.copy(center); interior.add(starLight);
        const corona = new THREE.Mesh(new THREE.SphereGeometry(1.55, 24, 24),
          new THREE.MeshBasicMaterial({ color: starColor, transparent: true, opacity: .18, side: THREE.BackSide, depthWrite: false }));
        corona.position.copy(center); interior.add(corona);
        const solarShellMaterial = solarCoronaMaterial(starColor.getHex());
        const solarShell = new THREE.Mesh(new THREE.SphereGeometry(1.92, 32, 24), solarShellMaterial);
        solarShell.position.copy(center); interior.add(solarShell);
        animatables.push({ object: solarShell, kind: 'star-corona', phase: index * .4 });
        for (let ring = 0; ring < 2; ring += 1) {
          const orbit = new THREE.Mesh(new THREE.TorusGeometry(2.7 + ring * 1.0, .022, 4, 76),
            new THREE.MeshBasicMaterial({ color: starColor, transparent: true, opacity: .38 }));
          orbit.position.copy(center); orbit.rotation.set(.42 + ring * .33, .2 + ring * .4, angle); interior.add(orbit);
        }
        const visiblePlanets = focusMode === 'planet' && activeAlert
          ? system.planets.filter((planet) => planet.id === activeAlert.source_planet_id)
          : system.planets;
        visiblePlanets.forEach((planet, planetIndex) => {
          const radiusOrbit = 2.2 + planetIndex * 1.2;
          const phase = planetIndex * 2.399 + index * .62;
          const planetScale = Math.max(.45, planet.planet_radius * .65);
          const textureData = makePlanetTexture(planet.biome);
          const planetMaterial = new THREE.MeshStandardMaterial({
            map: textureData.texture, bumpMap: textureData.bump, bumpScale: .095,
            roughnessMap: textureData.roughness, roughness: .78, metalness: .12,
            emissiveMap: textureData.emissive, emissive: textureData.tint,
            emissiveIntensity: planet.state === 'DESTROYED' ? .72 : .22,
          });
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(planetScale, 64, 64), planetMaterial);
          mesh.position.set(center.x + Math.cos(phase) * radiusOrbit, center.y + Math.sin(phase * 1.4) * .6, center.z + Math.sin(phase) * radiusOrbit);
          mesh.userData = { planet, systemId: system.id };
          interior.add(mesh); clickable.push(mesh); planetMeshes.set(planet.id, mesh);
          planetPositions.set(planet.id, mesh.position.clone());
          orbitRecords.push({ mesh, center: center.clone(), radius: radiusOrbit, phase, speed: Math.max(.018, Math.abs(planet.orbit_speed) * .5) });
          const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(planetScale * 1.085, 64, 48), atmosphereMaterial(textureData.tint));
          mesh.add(atmosphere);
          if (/ocean|temperate|verdant/i.test(planet.biome)) {
            const cloudShell = new THREE.Mesh(new THREE.SphereGeometry(planetScale * 1.025, 48, 40), new THREE.MeshStandardMaterial({ color: 0xd9eee8, transparent: true, opacity: .13, roughness: 1, depthWrite: false }));
            cloudShell.userData.cloudShell = true; mesh.add(cloudShell);
          }
          if (textureData.ring) {
            const rings = new THREE.Mesh(new THREE.TorusGeometry(planetScale * 1.55, .065, 5, 64),
              new THREE.MeshBasicMaterial({ color: textureData.tint, transparent: true, opacity: .6 }));
            rings.rotation.set(.35, .1, .55); mesh.add(rings);
          }
          if (planet.state === 'DESTROYED') {
            const core = new THREE.Mesh(new THREE.SphereGeometry(planetScale * .58, 16, 12),
              new THREE.MeshBasicMaterial({ color: 0x08090f }));
            mesh.add(core);
          }
        });
      });

      if (activeAlert) {
        const focusPlanet = planetMeshes.get(activeAlert.source_planet_id);
        if (focusPlanet) {
          if (activeAlert.status === 'RESOLVED') {
            const shield = new THREE.Mesh(new THREE.SphereGeometry(1.34, 32, 24),
              new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: .20, wireframe: true, depthWrite: false }));
            focusPlanet.add(shield);
            animatables.push({ object: shield, kind: 'stabilized-shield', phase: .2 });
            const pulseRing = new THREE.Mesh(new THREE.TorusGeometry(1.55, .055, 8, 96),
              new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: .86 }));
            pulseRing.rotation.x = Math.PI / 2; focusPlanet.add(pulseRing);
            animatables.push({ object: pulseRing, kind: 'stabilized-ring', phase: .6 });
          } else {
            appendCrisisEffect(focusPlanet, new THREE.Vector3(0, 0, 0), activeAlert.hazard_type, animatables);
          }
        }
      }

      const safeUniverse = universes.find((universe) => universe.id === activeMission?.destination_universe)
        ?? universes.find((universe) => universe.dedicated_safe_zone);
      if (safeUniverse) {
        safeZoneAnchor = new THREE.Group();
        const dome = new THREE.Mesh(new THREE.SphereGeometry(3.1, 22, 18),
          new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: .18, wireframe: true }));
        safeZoneAnchor.add(dome);
        const beacon = new THREE.Mesh(new THREE.TorusGeometry(3.8, .07, 6, 100),
          new THREE.MeshBasicMaterial({ color: SAFE, transparent: true, opacity: .9 }));
        beacon.rotation.x = Math.PI / 2.7; safeZoneAnchor.add(beacon);
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLabelTexture(activeMission?.destination_universe || safeUniverse.id), transparent: true, depthWrite: false }));
        label.position.set(0, 4.4, 0); label.scale.set(11, 2, 1); safeZoneAnchor.add(label);
        safeZoneAnchor.position.set(0, -8, -26);
        interior.add(safeZoneAnchor);
      }
      if (focusMode === 'planet' && activeAlert) {
        const targetMesh = planetMeshes.get(activeAlert.source_planet_id);
        if (targetMesh) {
          const target = targetMesh.position.clone();
          const planetRadius = (targetMesh.geometry as THREE.SphereGeometry).parameters.radius;
          desiredTarget.copy(target);
          desiredCamera.copy(target.clone().add(new THREE.Vector3(0, planetRadius * 1.1, planetRadius * 5.0)));
          controls.minDistance = Math.max(2.5, planetRadius * 2.7);
          controls.maxDistance = Math.max(30, planetRadius * 16);
        }
      } else if (focusMode === 'system' && activeAlert) {
        const targetPlanet = detail.star_systems.flatMap((system) => system.planets).find((planet) => planet.id === activeAlert.source_planet_id);
        const center = targetPlanet ? systemPositions.get(targetPlanet.star_system_id) : origin;
        desiredTarget.copy(center ?? origin);
        desiredCamera.copy((center ?? origin).clone().add(new THREE.Vector3(0, 16, 42)));
      } else {
        desiredTarget.copy(origin);
        desiredCamera.set(0, 38, 92);
      }
    }

    const createOrUpdateRoute = (convoy: NonNullable<Telemetry["active_convoy_positions"][number]> | undefined) => {
      if (!convoy) {
        if (routeGroup) { scene.remove(routeGroup); routeGroup = null; routeCurve = null; routeDot = null; routeHalo = null; routeSignature = ''; }
        return;
      }
      const currentMission = missionRef.current;
      const routePathSignature = (currentMission?.segments ?? []).map((segment) =>
        `${segment.planet_id ?? ''}>${segment.required_final_planet_id ?? ''}:${segment.status ?? ''}:${(segment.route_edges ?? []).join(',')}`
      ).join('|');
      const nextSignature = [
        convoy.mission_id, convoy.origin_planet_id ?? '', convoy.destination_planet_id ?? '',
        convoy.destination_universe_id ?? '', routePathSignature,
      ].join('::');
      if (routeGroup && routeSignature === nextSignature) return;
      if (routeGroup) {
        scene.remove(routeGroup);
        routeGroup.traverse((object) => {
          if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
            object.geometry.dispose();
            const material = object.material;
            if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
            else material.dispose();
          }
        });
      }
      routeSignature = nextSignature;
      routeGroup = new THREE.Group();
      scene.add(routeGroup);
      const fromUniverse = universePositions.get(currentMission?.origin_universe ?? activeAlert?.origin_universe ?? '');
      let start = fromUniverse?.clone() ?? new THREE.Vector3(-16, 0, 0);
      const destinationUniverseId = convoy.destination_universe_id
        ?? currentMission?.segments?.[0]?.destination_universe_id
        ?? currentMission?.destination_universe;
      let end = (destinationUniverseId ? universePositions.get(destinationUniverseId) : null)?.clone()
        ?? new THREE.Vector3(18, 1, -8);
      if (detail && focusMode !== 'overview') {
        const sourceInDetail = planetPositions.get(convoy.origin_planet_id ?? '');
        const targetInDetail = planetPositions.get(convoy.destination_planet_id ?? '');
        if (sourceInDetail) start = sourceInDetail.clone();
        if (targetInDetail) end = targetInDetail.clone();
        else if (safeZoneAnchor) end = safeZoneAnchor.position.clone();
        else end = new THREE.Vector3(0, -8, -26);
      }
      if (start.distanceTo(end) < 2) end = end.clone().add(new THREE.Vector3(16, 5, -8));
      const controlPoint = start.clone().lerp(end, .5).add(new THREE.Vector3(0, focusMode === 'overview' ? 18 : 10, 0));
      routeCurve = new THREE.QuadraticBezierCurve3(start, controlPoint, end);
      routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(routeCurve, 96, .085, 8, false),
        new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: .94 })));
      routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(routeCurve, 96, .3, 8, false),
        new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: .11, depthWrite: false })));
      routeHalo = new THREE.Mesh(new THREE.SphereGeometry(.72, 16, 12),
        new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: .18 }));
      routeDot = new THREE.Mesh(new THREE.SphereGeometry(.31, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xe9fdff }));
      routeGroup.add(routeHalo, routeDot);
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerOrigin: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => { pointerOrigin = { x: event.clientX, y: event.clientY }; };
    const onPointerUp = (event: PointerEvent) => {
      if (!pointerOrigin) return;
      const moved = Math.hypot(event.clientX - pointerOrigin.x, event.clientY - pointerOrigin.y);
      pointerOrigin = null;
      if (moved > 5) return; // A drag belongs exclusively to OrbitControls.
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const intersections = raycaster.intersectObjects(clickable, false);
      const hit = intersections[0];
      if (!hit || hit.object === universeInstances) return;
      const planet = hit.object.userData.planet as Planet | undefined;
      if (planet) onSelectPlanet(planet);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let frame = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.05);
      const frameScale = delta * 60;
      const now = clock.elapsedTime;
      starMaterial.opacity = .68 + Math.sin(now * 1.1) * .08;
      if (focusMode === 'overview' || !detail) {
        if (universeInstances) universeInstances.rotation.y = Math.sin(now * .08) * .025;
      }
      orbitRecords.forEach((record) => {
        const angle = record.phase + now * record.speed;
        record.mesh.position.set(record.center.x + Math.cos(angle) * record.radius,
          record.center.y + Math.sin(angle * 1.4) * .55, record.center.z + Math.sin(angle) * record.radius);
        record.mesh.rotation.y += .003 * frameScale;
        const planet = record.mesh.userData.planet as Planet;
        planetPositions.set(planet.id, record.mesh.position.clone());
      });
      animatables.forEach((entry) => {
        const t = now + entry.phase;
        if (entry.kind.includes('ring') || entry.kind === 'shockwave' || entry.kind === 'impact-ring' || entry.kind === 'toxic-ring') {
          entry.object.rotation.z += .0025 * frameScale;
          const pulse = .92 + Math.sin(t * 2.3) * .12;
          entry.object.scale.setScalar(pulse);
        } else if (entry.kind === 'star-corona') {
          const shader = (entry.object as THREE.Mesh).material as THREE.ShaderMaterial;
          shader.uniforms.uTime.value = t;
        } else if (entry.kind === 'stabilized-shield') {
          entry.object.rotation.y += .004 * frameScale;
          const pulse = .99 + Math.sin(t * 2.1) * .045;
          entry.object.scale.setScalar(pulse);
          const shieldMaterial = (entry.object as THREE.Mesh).material as THREE.MeshBasicMaterial;
          shieldMaterial.opacity = .12 + (Math.sin(t * 2.1) + 1) * .08;
        } else if (entry.kind === 'stabilized-ring') {
          entry.object.rotation.z += .012 * frameScale;
          const pulse = .88 + (Math.sin(t * 2.8) + 1) * .20;
          entry.object.scale.setScalar(pulse);
          ((entry.object as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = .35 + (Math.sin(t * 2.8) + 1) * .25;
        } else if (entry.kind === 'safe-shield') {
          entry.object.rotation.y += .0018 * frameScale;
          entry.object.scale.setScalar(1 + Math.sin(t * 1.4) * .018);
        } else if (entry.kind === 'lightning' || entry.kind === 'fissures') {
          const line = entry.object as THREE.LineSegments;
          const material = line.material as THREE.LineBasicMaterial;
          material.opacity = .48 + Math.abs(Math.sin(t * 7.5)) * .48;
          if (entry.kind === 'lightning' && now >= Number(line.userData.nextBoltAt ?? 0)) {
            const randomBolt = seeded(`storm-bolt-${Math.floor(now * 5)}-${entry.phase}`);
            const points: number[] = [];
            for (let arc = 0; arc < 12; arc += 1) {
              const angle = randomBolt() * Math.PI * 2;
              const radius = 1.2 + randomBolt() * .6;
              const start = new THREE.Vector3(Math.cos(angle) * radius, (randomBolt() - .5) * .8, Math.sin(angle) * radius);
              const mid = start.clone().add(new THREE.Vector3((randomBolt() - .5) * .9, (randomBolt() - .5) * 1.3, (randomBolt() - .5) * .9));
              const end = start.clone().add(new THREE.Vector3((randomBolt() - .5) * 1.7, (randomBolt() - .5) * 1.7, (randomBolt() - .5) * 1.7));
              points.push(...start.toArray(), ...mid.toArray(), ...mid.toArray(), ...end.toArray());
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
            line.geometry.dispose(); line.geometry = geometry; line.userData.nextBoltAt = now + .18;
          }
        } else if (entry.kind === 'meteors') {
          const group = entry.object as THREE.Group;
          group.children.forEach((meteor, index) => {
            meteor.position.multiplyScalar(Math.pow(.9975, frameScale));
            if (meteor.position.length() < 1.5) {
              const angle = (index / Math.max(1, group.children.length)) * Math.PI * 2 + now * .2;
              meteor.position.set(Math.cos(angle) * 3.6, 2.6 + (index % 4) * .32, Math.sin(angle) * 3.6);
            }
            meteor.rotation.x += .03 * frameScale; meteor.rotation.z += .02 * frameScale;
          });
          entry.object.rotation.y += .001 * frameScale;
        } else if (entry.kind === 'orbit-debris') {
          const group = entry.object as THREE.Group;
          group.rotation.y += .004 * frameScale;
          group.children.forEach((fragment, index) => {
            fragment.rotation.x += (.012 + index * .0005) * frameScale;
            fragment.rotation.z += .009 * frameScale;
          });
        } else if (entry.kind === 'impact-flashes') {
          const group = entry.object as THREE.Group;
          group.children.forEach((flash, index) => {
            const phase = (now * 1.8 + index * .31 + entry.phase) % 1;
            const intensity = Math.max(0, 1 - phase / .2);
            flash.scale.setScalar(.25 + intensity * 2.1);
            ((flash as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = intensity * .78;
          });
        } else if (entry.kind === 'rift' || entry.kind === 'rift-particles' || entry.kind === 'toxic-haze' || entry.kind === 'embers') {
          entry.object.rotation.y += (entry.kind === 'rift-particles' ? .009 : .004) * frameScale;
          entry.object.position.y += Math.sin(t * 1.8) * .002 * frameScale;
          if (entry.kind === 'embers') {
            (entry.object as THREE.Group).children.forEach((ember) => {
              ember.position.y += .012 * frameScale;
              if (ember.position.y > 2.8) ember.position.y = -1.8;
              ember.position.x += Math.sin(t + ember.position.y) * .003 * frameScale;
            });
          }
        }
      });
      const liveTelemetry = telemetryRef.current;
      const wantedMission = missionRef.current?.mission_id;
      const liveConvoy = liveTelemetry?.active_convoy_positions.find((item) => wantedMission
        ? item.mission_id === wantedMission : true);
      createOrUpdateRoute(liveConvoy);
      if (routeCurve && routeDot && routeHalo && liveConvoy) {
        const progress = Math.max(0, Math.min(.995, Number(liveConvoy.progress_pct ?? 0) / 100));
        const point = routeCurve.getPoint(progress);
        routeDot.position.copy(point);
        routeHalo.position.copy(point);
        routeHalo.scale.setScalar(1 + Math.sin(now * 4) * .12);
      }
      if (cameraTransitionActive) {
        const cameraLerp = 1 - Math.pow(1 - .055, frameScale);
        camera.position.lerp(desiredCamera, cameraLerp);
        controls.target.lerp(desiredTarget, cameraLerp);
        if (camera.position.distanceToSquared(desiredCamera) < .0025 && controls.target.distanceToSquared(desiredTarget) < .0025) cameraTransitionActive = false;
      }
      controls.update();
      composer.render();
    };
    animate();

    const resize = new ResizeObserver(() => {
      const nextWidth = Math.max(1, mount.clientWidth);
      const nextHeight = Math.max(1, mount.clientHeight);
      camera.aspect = nextWidth / nextHeight; camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
      composer.setSize(nextWidth, nextHeight);
    });
    resize.observe(mount);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      composer.passes.forEach((pass) => pass.dispose?.());
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
          object.geometry.dispose();
          const material = object.material;
          const materials = Array.isArray(material) ? material : [material];
          materials.forEach((item) => {
            const candidate = item as THREE.MeshStandardMaterial;
            for (const map of [candidate.map, candidate.bumpMap, candidate.normalMap, candidate.roughnessMap, candidate.metalnessMap, candidate.emissiveMap, candidate.alphaMap]) map?.dispose();
            item.dispose();
          });
        } else if (object instanceof THREE.Sprite) {
          object.material.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === mount) mount.removeChild(renderer.domElement);
    };
  }, [universes, activeAlert?.alert_id, activeAlert?.origin_universe, activeAlert?.source_planet_id,
    activeAlert?.hazard_type, activeAlert?.status, activeMission?.mission_id, focusMode, detail, onSelectPlanet]);

  return (
    <div className="universe-stage">
      <div className="mv-stage-toolbar">
        <div className="mv-breadcrumb">{focusMode.toUpperCase()} {activeAlert ? `· ${activeAlert.origin_universe}` : '· MULTIVERSE'}</div>
        <div className="mv-hint">{loading ? 'SYNCING CRISIS COORDINATES…' : 'DRAG TO ORBIT · SCROLL TO ZOOM'}</div>
      </div>
      <div ref={mountRef} className="three-mount" />
      <div className="mv-safe-legend"><span><i className="legend-safe" /> DEDICATED SAFE ZONES</span><span><i className="legend-risk" /> GENERAL UNIVERSES</span><span><i className="legend-danger" /> ACTIVE CRISIS</span></div>
    </div>
  );
}

function activeUniverseForPlanet(detail: UniverseDetail | null, planetId: string): string | undefined {
  return detail?.star_systems.some((system) => system.planets.some((planet) => planet.id === planetId))
    ? detail.id : undefined;
}
