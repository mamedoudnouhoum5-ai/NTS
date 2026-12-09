/*
 * V6.1.1 progressive fallback.
 * Replaced by scripts/build-frontend.js with the bundled GSAP/ScrollTrigger/Three.js runtime.
 * This file intentionally contains no third-party implementation code.
 */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const revealObservers = [];

function initReveal() {
  document.documentElement.classList.add('nt-motion-fallback');
  const nodes = [...document.querySelectorAll('.nt-reveal')];
  if (reducedMotion.matches || !('IntersectionObserver' in window)) {
    nodes.forEach((node) => node.classList.add('is-visible'));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { threshold: .08 });
  nodes.forEach((node) => observer.observe(node));
  revealObservers.push(observer);
}

function playIntro(_layer, onComplete) {
  if (reducedMotion.matches) window.setTimeout(onComplete, 350);
  else window.setTimeout(onComplete, 2400);
}

function initScene(host) {
  host?.classList.add('nt-three-fallback');
  if (host) host.dataset.threeFallback = 'true';
}

function initPageTransitions() {
  // Native link navigation remains immediate in fallback mode.
}

window.NTMotion = { initReveal, playIntro, initPageTransitions, initScene };
export default window.NTMotion;
