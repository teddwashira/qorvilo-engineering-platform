import { gsap } from "gsap";
import Lenis from "lenis";

const prefersReducedMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)"
).matches;

if (!prefersReducedMotion) {
  // Smooth scrolling, while preserving native interactions in maps and modals.
  const lenis = new Lenis({
    autoRaf: false,
    smoothWheel: true,
    syncTouch: false,
    prevent: (node) =>
      Boolean(
        node.closest(
          ".leaflet-container, .modal, .modal-overlay, [data-lenis-prevent]"
        )
      )
  });

  // Synchronise Lenis with GSAP's animation clock.
  gsap.ticker.add((time) => {
    lenis.raf(time * 1000);
  });

  gsap.ticker.lagSmoothing(0);

  // Animate only elements that are currently visible.
  const topbar = document.querySelector(".topbar");
  const welcome = document.querySelector(".welcome-section");

  if (topbar) {
    gsap.from(topbar, {
      y: -14,
      opacity: 0,
      duration: 0.65,
      ease: "power3.out",
      clearProps: "transform,opacity"
    });
  }

  if (welcome && !welcome.hidden) {
    gsap.from(welcome, {
      y: 18,
      opacity: 0,
      duration: 0.8,
      delay: 0.08,
      ease: "power3.out",
      clearProps: "transform,opacity"
    });
  }

  const statCards = document.querySelectorAll(
    ".stats-grid:not([hidden]) .stat-card"
  );

  if (statCards.length) {
    gsap.from(statCards, {
      y: 22,
      opacity: 0,
      duration: 0.65,
      stagger: 0.09,
      delay: 0.15,
      ease: "power3.out",
      clearProps: "transform,opacity"
    });
  }

  const dashboardPanels = document.querySelectorAll(
    ".dashboard-grid:not([hidden]) > .panel:not([hidden])"
  );

  if (dashboardPanels.length) {
    gsap.from(dashboardPanels, {
      y: 18,
      opacity: 0,
      duration: 0.7,
      stagger: 0.1,
      delay: 0.25,
      ease: "power3.out",
      clearProps: "transform,opacity"
    });
  }

  // Keep a reference for future controlled animation features.
  window.qorviloMotion = { gsap, lenis };
}
