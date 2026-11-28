import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import * as THREE from 'three';

gsap.registerPlugin(ScrollTrigger);

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const scenes = new WeakMap();

function initReveal() {
  if (reducedMotion.matches) return;
  const media = gsap.matchMedia();
  media.add('(prefers-reduced-motion: no-preference)', () => {
    gsap.utils.toArray('.nt-reveal').forEach((element) => {
      gsap.fromTo(element, { autoAlpha: 0, y: 26 }, {
        autoAlpha: 1, y: 0, duration: .72, ease: 'power2.out',
        scrollTrigger: { trigger: element, start: 'top 88%', once: true }
      });
    });
  });
  return () => media.revert();
}

function playIntro(layer, onComplete) {
  if (reducedMotion.matches) {
    window.setTimeout(onComplete, 500);
    return;
  }
  const emblem = layer.querySelector('.nt-intro-emblem');
  const logo = layer.querySelector('.nt-intro-logo');
  const title = layer.querySelector('.nt-intro-title');
  const subtitle = layer.querySelector('.nt-intro-subtitle');
  const timeline = gsap.timeline({ onComplete });
  timeline.fromTo(emblem, { autoAlpha: 0, scale: .68, rotateY: -18, rotateZ: -7 }, { autoAlpha: 1, scale: 1, rotateY: 0, rotateZ: 0, duration: 1.05, ease: 'back.out(1.45)' })
    .fromTo(logo, { scale: .88, filter: 'drop-shadow(0 0 0 rgba(38,220,133,0))' }, { scale: 1, filter: 'drop-shadow(0 12px 35px rgba(38,220,133,.28))', duration: .75, ease: 'power2.out' }, '-=.68')
    .fromTo(title, { autoAlpha: 0, y: 20, letterSpacing: '.4em' }, { autoAlpha: 1, y: 0, letterSpacing: '.14em', duration: .65 }, '-=.25')
    .fromTo(subtitle, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: .5 }, '-=.2')
    .to({}, { duration: .65 });
  return () => timeline.kill();
}


function initPageTransitions() {
  if (reducedMotion.matches) return;
  const onClick = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target.closest('a[href]');
    if (!anchor || anchor.target || anchor.hasAttribute('download') || anchor.dataset.noTransition !== undefined) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin || url.pathname === window.location.pathname && url.hash) return;
    if (url.pathname.startsWith('/api/')) return;
    event.preventDefault();
    gsap.to(document.body, { autoAlpha: .78, duration: .16, ease: 'power1.out', onComplete: () => window.location.assign(url.href) });
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}

function initScene(host) {
  if (!host || scenes.has(host)) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'nt-three-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);

  let renderer;
  try {
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
    if (!context) throw new Error('WebGL 2 indisponible');
    renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch (error) {
    host.classList.add('nt-three-fallback');
    host.dataset.threeFallback = 'true';
    canvas.remove();
    return;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, .1, 100);
  camera.position.z = 8;
  const count = Math.min(420, Math.max(160, Math.floor((host.clientWidth || 800) / 2)));
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - .5) * 10;
    positions[i * 3 + 1] = (Math.random() - .5) * 5.5;
    positions[i * 3 + 2] = (Math.random() - .5) * 4;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#176b4e', size: .035, transparent: true, opacity: .62, depthWrite: false });
  const onAccentChange = (event) => { if (event.detail?.accentColor) material.color.set(event.detail.accentColor); };
  document.addEventListener('nt:accentchange', onAccentChange);
  const points = new THREE.Points(geometry, material);
  scene.add(points);

  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();

  let visible = true;
  let running = false;
  const render = () => {
    if (!visible || document.hidden) return;
    if (!reducedMotion.matches) points.rotation.y += .0007;
    renderer.render(scene, camera);
  };
  const start = () => {
    if (running || reducedMotion.matches || document.hidden || !visible) return;
    running = true;
    renderer.setAnimationLoop(render);
  };
  const stop = () => {
    if (running) renderer.setAnimationLoop(null);
    running = false;
    renderer.render(scene, camera);
  };
  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) start(); else stop();
  }, { threshold: .05 }) : { observe() {}, disconnect() {} };
  observer.observe(host);
  const onVisibility = () => {
    if (document.hidden) stop();
    else if (visible) start();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', resize, { passive: true });
  if (!reducedMotion.matches) start(); else renderer.render(scene, camera);

  const dispose = () => {
    observer.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('nt:accentchange', onAccentChange);
    window.removeEventListener('resize', resize);
    if (running) renderer.setAnimationLoop(null);
    running = false;
    geometry.dispose();
    material.dispose();
    scene.clear();
    renderer.dispose();
    canvas.remove();
    scenes.delete(host);
  };
  window.addEventListener('pagehide', dispose, { once: true });
  scenes.set(host, { dispose, renderer, scene, camera });
}

window.NTMotion = { initReveal, playIntro, initPageTransitions, initScene };
export default window.NTMotion;
