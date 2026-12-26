"use client";

import { useEffect, useRef } from "react";

/**
 * The hero figure: fog. Dots risen from a wave like the footer's, on their way to a knot they never quite tie; the
 * fog slowly thickens towards it and thins again, parts under the pointer, and on scroll settles back into the wave.
 * Without a graphics card and under prefers-reduced-motion it is one still frame; without WebGL there is no figure.
 *
 * Drawn by lib/fog.js in a worker; a browser that cannot hand a canvas to one runs the same code here. This
 * component only measures the page: the canvas is the whole hero, the slot (`.scene`) is where the fog gathers.
 */

/** Returns `send(type, value)` and `stop()`, whichever thread the fog is on. */
function connect(canvas, options) {
  if (canvas.transferControlToOffscreen && typeof Worker !== "undefined") {
    const worker = new Worker(new URL("../lib/fog.worker.js", import.meta.url), { type: "module" });
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({ type: "start", value: { canvas: offscreen, ...options } }, [offscreen]);
    return { send: (type, value) => worker.postMessage({ type, value }), stop: () => worker.terminate() };
  }
  let fog = null;
  let stopped = false;
  const early = []; // what the page said while the code was loading
  import("@/lib/fog").then(({ createFog }) => {
    if (stopped) return;
    fog = createFog(canvas, options);
    for (const [type, value] of early) fog?.[type](value);
  });
  return {
    send: (type, value) => (fog ? fog[type](value) : early.push([type, value])),
    stop: () => {
      stopped = true;
      fog?.dispose();
    },
  };
}

function startFog(slot) {
  const hero = slot.parentElement;
  const copy = hero.querySelector(".hero-copy");
  // Made here and not in the markup: a canvas can be handed to a worker only once.
  const canvas = document.createElement("canvas");
  canvas.className = "fog";
  canvas.setAttribute("aria-hidden", "true");
  hero.prepend(canvas);

  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = window.innerWidth < 820;
  const background = getComputedStyle(document.body)
    .backgroundColor.match(/[\d.]+/g)
    .slice(0, 3)
    .map((v) => v / 255);
  const { send, stop } = connect(canvas, { still, phone, background });

  let midX = 0; // middle of the canvas on the page
  let midY = 0;
  const layout = () => {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const s = slot.getBoundingClientRect();
    const t = copy.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    midX = x;
    midY = y + window.scrollY;
    send("scroll", window.scrollY);
    send("layout", {
      width: box.width,
      height: box.height,
      dpr: window.devicePixelRatio || 1,
      x: s.left + s.width / 2 - x,
      y: s.top + s.height / 2 - y,
      scale: Math.min(s.width, s.height) * (window.innerWidth < 820 ? 0.4 : 0.34),
      text: [t.left - x, t.top - y, t.right - x, t.bottom - y],
    });
  };
  const resize = new ResizeObserver(layout); // fires once on observe: the first frame
  for (const el of [canvas, slot, copy]) resize.observe(el);

  let visible = false;
  const seen = new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
    send("visible", visible);
  });
  const onScroll = () => visible && send("scroll", window.scrollY);
  const onPointer = (e) => visible && send("pointer", [e.clientX - midX, e.clientY + window.scrollY - midY]);
  if (!still) {
    seen.observe(canvas);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
  }

  return () => {
    resize.disconnect();
    seen.disconnect();
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("pointermove", onPointer);
    stop();
    canvas.remove();
  };
}

export default function Fog() {
  const slotRef = useRef(null);
  useEffect(() => startFog(slotRef.current), []);
  return <div ref={slotRef} className="scene" />;
}
