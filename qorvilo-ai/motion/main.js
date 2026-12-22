import { gsap } from "gsap";
import Lenis from "lenis";

const prefersReducedMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)"
).matches;

let lenis = null;

if (!prefersReducedMotion) {
  lenis = new Lenis({
    autoRaf: false,
    smoothWheel: true,
    syncTouch: false,
    prevent: (node) => {
      if (
        node.closest(
          ".leaflet-container, .modal, .modal-overlay, [role='dialog'], [data-lenis-prevent], .feature-tabs"
        )
      ) {
        return true;
      }

      for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        const hasScrollableOverflow =
          (/(auto|scroll)/.test(style.overflowY) &&
            ancestor.scrollHeight > ancestor.clientHeight) ||
          (/(auto|scroll)/.test(style.overflowX) &&
            ancestor.scrollWidth > ancestor.clientWidth);

        if (hasScrollableOverflow) return true;
      }

      return false;
    }
  });

  gsap.ticker.add((time) => {
    lenis.raf(time * 1000);
  });

  gsap.ticker.lagSmoothing(0);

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

  const interactiveCards = document.querySelectorAll(
    ".main-content .stats-grid > .stat-card, .main-content .dashboard-grid > .panel"
  );

  interactiveCards.forEach((card) => {
    card.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;

      gsap.to(card, {
        duration: 0.3,
        borderColor: "rgba(184, 165, 255, 0.55)",
        boxShadow: "0 16px 42px rgba(110, 85, 220, 0.16)",
        ease: "power2.out",
        overwrite: "auto"
      });
    });

    card.addEventListener("pointerleave", () => {
      gsap.to(card, {
        duration: 0.4,
        borderColor: "",
        boxShadow: "",
        ease: "power2.out",
        overwrite: "auto"
      });
    });
  });

  const nav = document.querySelector(".feature-tabs");

  if (nav) {
    const updateIndicator = (animate = true) => {
      const activeTab = nav.querySelector(".feature-tab.active");
      if (!activeTab) return;

      const indicator = {
        "--tab-indicator-x": `${activeTab.offsetLeft}px`,
        "--tab-indicator-y": `${activeTab.offsetTop}px`,
        "--tab-indicator-width": `${activeTab.offsetWidth}px`,
        "--tab-indicator-height": `${activeTab.offsetHeight}px`
      };

      if (animate && nav.classList.contains("has-tab-indicator")) {
        gsap.to(nav, {
          ...indicator,
          duration: 0.32,
          ease: "power2.out",
          overwrite: "auto"
        });
      } else {
        gsap.set(nav, indicator);
        nav.classList.add("has-tab-indicator");
      }
    };

    updateIndicator(false);

    const navObserver = new MutationObserver(() => updateIndicator());
    navObserver.observe(nav, {
      attributes: true,
      attributeFilter: ["class"],
      subtree: true
    });

    window.addEventListener("resize", () => updateIndicator());
  }

  const panelSelector =
    "[data-tab-panel], #forecast, #recommendations, #assistant, #anomalies";
  const overviewSelector =
    ".stats-grid:not(.budget-summary-grid), .dashboard-grid, #recent-transactions-panel";
  const trackedPanels = new WeakMap();

  const isVisible = (panel) =>
    panel.isConnected &&
    !panel.hidden &&
    window.getComputedStyle(panel).display !== "none" &&
    panel.getClientRects().length > 0;

  const trackVisibility = (panel, animate = false) => {
    if (!(panel instanceof HTMLElement)) return;

    const visible = isVisible(panel);
    const wasVisible = trackedPanels.get(panel) || false;
    trackedPanels.set(panel, visible);

    if (!animate || !visible || wasVisible) return;

    const entranceItems = Array.from(
      panel.querySelectorAll(
        ".panel-header, .stat-card, .budget-cat-card, .qorvilo-auth-card, .recommendation-card, .anomaly-card"
      )
    ).filter((item) => item.getClientRects().length > 0);

    gsap.killTweensOf([panel, ...entranceItems]);
    gsap.fromTo(
      panel,
      { autoAlpha: 0, y: 14 },
      {
        autoAlpha: 1,
        y: 0,
        duration: 0.32,
        ease: "power2.out",
        clearProps: "opacity,visibility,transform",
        overwrite: "auto"
      }
    );

    if (entranceItems.length) {
      gsap.fromTo(
        entranceItems,
        { autoAlpha: 0, y: 10 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.28,
          stagger: 0.035,
          delay: 0.04,
          ease: "power2.out",
          clearProps: "opacity,visibility,transform",
          overwrite: "auto"
        }
      );
    }
  };

  const getPanels = (root) => {
    const panels = new Set();
    if (root instanceof Element && root.matches(`${panelSelector}, ${overviewSelector}`)) {
      panels.add(root);
    }
    root.querySelectorAll(`${panelSelector}, ${overviewSelector}`).forEach((panel) => {
      panels.add(panel);
    });
    return panels;
  };

  let exitingPanels = [];

  const cancelTabTransition = () => {
    if (!exitingPanels.length) return;
    gsap.killTweensOf(exitingPanels);
    gsap.set(exitingPanels, {
      clearProps: "opacity,visibility,transform"
    });
    exitingPanels = [];
  };

  const transitionTabContent = (onComplete) => {
    const visiblePanels = Array.from(getPanels(document)).filter(isVisible);
    gsap.killTweensOf(exitingPanels);
    exitingPanels = visiblePanels;

    if (!visiblePanels.length) {
      exitingPanels = [];
      onComplete();
      return;
    }

    gsap.to(visiblePanels, {
      autoAlpha: 0,
      y: -8,
      duration: 0.16,
      ease: "power2.in",
      overwrite: "auto",
      onComplete: () => {
        exitingPanels = [];
        onComplete();
      }
    });
  };

  document.querySelectorAll(`${panelSelector}, ${overviewSelector}`).forEach((panel) => {
    trackVisibility(panel);
  });

  const visibilityObserver = new MutationObserver((records) => {
    const changedPanels = new Set();

    records.forEach((record) => {
      if (record.type === "attributes") {
        const target = record.target;
        if (
          target instanceof Element &&
          target.matches(`${panelSelector}, ${overviewSelector}`)
        ) {
          changedPanels.add(target);
        }
      } else {
        record.addedNodes.forEach((node) => {
          if (node instanceof Element) {
            getPanels(node).forEach((panel) => changedPanels.add(panel));
          }
        });
      }
    });

    changedPanels.forEach((panel) => trackVisibility(panel, true));
  });

  visibilityObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ["hidden", "style"],
    childList: true,
    subtree: true
  });

  window.qorviloMotion = {
    gsap,
    lenis,
    cancelTabTransition,
    transitionTabContent
  };
} else {
  window.qorviloMotion = {
    gsap,
    lenis,
    cancelTabTransition: () => {},
    transitionTabContent: (onComplete) => onComplete()
  };
}

