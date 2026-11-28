/* V6.1.1 motion fallback. The compiled GSAP/Three.js bundle is loaded first when available. */
(function installMotionFallback() {
  const fallback = {
    initReveal() {
      if (typeof document === 'undefined') return;
      document.querySelectorAll('.nt-reveal').forEach((element) => element.classList.add('is-visible'));
    },
    playIntro(_layer, onComplete) {
      if (typeof onComplete === 'function') window.setTimeout(onComplete, 500);
    },
    initPageTransitions() {},
    initScene(host) {
      if (!host) return;
      host.classList.add('nt-three-fallback');
      host.dataset.threeFallback = 'true';
    }
  };
  window.NTMotion = fallback;
}());

export default window.NTMotion;
