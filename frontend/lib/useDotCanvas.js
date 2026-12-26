"use client";

import { useEffect, useRef } from "react";

/**
 * The 2D canvas behind a dot figure (Wave): sizing for the device's pixel ratio, a
 * time-based frame loop that stops off screen, and one still frame under prefers-reduced-motion.
 *
 * `create()` runs once in the browser and returns the figure:
 *  - `draw(ctx, width, height)` — one frame, in CSS pixels, on a cleared canvas;
 *  - `step(dt)` — advance the motion by dt seconds;
 *  - `pointer(event, canvas)` / `leave()` — optional; never called under reduced motion.
 */
export function useDotCanvas(create) {
  const canvasRef = useRef(null);
  const createRef = useRef(create);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const figure = createRef.current();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let frame = 0;
    let last = 0;

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      figure.draw(ctx, width, height);
      ctx.globalAlpha = 1;
    };

    const tick = (now) => {
      // Time-based so the motion feels the same at 60 Hz and 144 Hz; clamp after tab switches.
      const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 0;
      last = now;
      figure.step(dt);
      draw();
      frame = requestAnimationFrame(tick);
    };

    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    };

    // Fires once on observe, so this also draws the first frame.
    const ro = new ResizeObserver(() => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      draw();
    });
    ro.observe(canvas);

    // No frames while scrolled away. Several entries can arrive at once; the last one is current.
    const io = new IntersectionObserver((entries) => {
      const visible = entries.at(-1).isIntersecting;
      if (visible && !frame) frame = requestAnimationFrame(tick);
      else if (!visible && frame) stop();
    });

    const onPointer = (e) => figure.pointer?.(e, canvas);
    // Drift back to rest when the pointer leaves the window.
    const onLeave = () => figure.leave?.();

    if (!reduceMotion) {
      io.observe(canvas);
      window.addEventListener("pointermove", onPointer, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    }

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return canvasRef;
}
