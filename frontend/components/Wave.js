"use client";

import { useDotCanvas } from "@/lib/useDotCanvas";

/**
 * The upper edge of the footer: a halftone sea. Dots grow from nothing at the top until they merge into the
 * footer's solid colour at the bottom, so the wave is the footer surfacing from the dark page. Swells under the
 * pointer. Decorative only.
 */

/** Same as --paper in globals.css: the last row has to disappear into the footer. */
const PAPER = "#ececee";
const GAP = 13;
const ROW = GAP * 0.866; // hexagonal packing
const MERGED = GAP * 0.62; // radius at which neighbours leave no hole (GAP / √3, and a little)

/** Three crossing waves, about -1..1, in world units: x across, z away from the reader. */
function surface(x, z, t) {
  return (
    0.52 * Math.sin(x * 1.5 + z * 1.1 + t * 0.55) +
    0.3 * Math.sin(x * -0.9 + z * 2.6 + t * 0.8) +
    0.18 * Math.sin(x * 3.2 + z * 1.6 - t * 0.65)
  );
}

function createWave() {
  let t = 0;
  // Where the pointer is (CSS pixels) and how much it lifts the water, all eased.
  const swell = { x: 0, y: 0, lift: 0, tx: 0, ty: 0, target: 0 };

  return {
    step(dt) {
      t += dt;
      const k = 1 - Math.exp(-4 * dt);
      swell.x += (swell.tx - swell.x) * k;
      swell.y += (swell.ty - swell.y) * k;
      swell.lift += (swell.target - swell.lift) * k;
    },
    pointer(e, canvas) {
      const rect = canvas.getBoundingClientRect();
      const y = e.clientY - rect.top;
      swell.target = y > 0 && y < rect.height ? 1 : 0;
      if (!swell.target) return;
      swell.tx = e.clientX - rect.left;
      swell.ty = y;
    },
    leave() {
      swell.target = 0;
    },
    draw(ctx, width, height) {
      const rows = Math.ceil(height / ROW) + 1;
      const cols = Math.ceil(width / GAP) + 1;
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      for (let row = 0; row < rows; row++) {
        // Counted from the bottom edge, so that edge is always a full row whatever the height.
        const y = height - row * ROW;
        const v = Math.max(0, y / height);
        const z = 1 / (0.22 + 0.9 * v); // rows higher up are further away
        const base = Math.pow(v, 1.7);
        const play = 4 * v * (1 - v); // the waves only move what lies between the two edges
        for (let col = 0; col < cols; col++) {
          const x = (col + (row % 2) / 2) * GAP;
          let h = surface(((x - width / 2) / 420) * z, z * 1.6, t) * 0.34;
          if (swell.lift > 0.01) {
            const dx = (x - swell.x) / 130;
            const dy = (y - swell.y) / 80;
            h += swell.lift * 0.4 * Math.exp(-(dx * dx + dy * dy));
          }
          const r = MERGED * Math.min(1, base + h * play);
          if (r < 0.4) continue;
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    },
  };
}

export default function Wave() {
  const canvasRef = useDotCanvas(createWave);
  return <canvas ref={canvasRef} className="wave" aria-hidden="true" />;
}
