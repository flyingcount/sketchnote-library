/**
 * White-paper cleanup for camera scans.
 *
 * Reuses paper estimation from the Icon Sniper so warm or uneven photographed
 * paper is lifted toward white while dark ink stays dark. Output stays opaque.
 */

import { estimatePaper, luminance, type PixelBuffer } from "./snip-cleanup";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampStrength(strength: number): number {
  if (!Number.isFinite(strength)) return 1;
  return clamp(strength, 0, 1);
}

/**
 * Normalise the paper background toward white and keep ink contrast.
 * `strength` 0 leaves the scan unchanged; 1 is the default scanner cleanup.
 */
export function whitenPaper(buf: PixelBuffer, strength = 1): PixelBuffer {
  const amount = clampStrength(strength);
  const out = new Uint8ClampedArray(buf.data.length);
  if (amount === 0) {
    out.set(buf.data);
    return { width: buf.width, height: buf.height, data: out };
  }

  const paper = estimatePaper(buf);
  for (let p = 0; p < buf.width * buf.height; p++) {
    const i = p * 4;
    const r = buf.data[i];
    const g = buf.data[i + 1];
    const b = buf.data[i + 2];
    const pr = Math.max(8, paper.map[p * 3]);
    const pg = Math.max(8, paper.map[p * 3 + 1]);
    const pb = Math.max(8, paper.map[p * 3 + 2]);
    // Flatten local paper toward white without blowing out already-bright pixels.
    let nr = (r / pr) * 255;
    let ng = (g / pg) * 255;
    let nb = (b / pb) * 255;
    const lum = luminance(nr, ng, nb);
    const paperLum = Math.max(1, luminance(pr, pg, pb));
    const ink = clamp((paperLum - luminance(r, g, b)) / paperLum, 0, 1);
    if (ink < 0.08) {
      // Paper: push remaining warmth and grey toward white.
      const lift = 0.55 + 0.45 * amount;
      nr = nr + (255 - nr) * lift;
      ng = ng + (255 - ng) * lift;
      nb = nb + (255 - nb) * lift;
    } else if (ink > 0.45) {
      // Dark ink: keep it dark, with a small contrast bump.
      const darken = 1 - 0.12 * amount;
      nr *= darken;
      ng *= darken;
      nb *= darken;
    } else {
      // Soft pencil / marker: keep mid-tones readable after the paper lift.
      const mid = lum;
      const target = mid < 210 ? mid * (1 - 0.06 * amount) : mid + (255 - mid) * 0.25 * amount;
      const scale = mid > 1 ? target / mid : 1;
      nr *= scale;
      ng *= scale;
      nb *= scale;
    }
    out[i] = r + (clamp(nr, 0, 255) - r) * amount;
    out[i + 1] = g + (clamp(ng, 0, 255) - g) * amount;
    out[i + 2] = b + (clamp(nb, 0, 255) - b) * amount;
    out[i + 3] = 255;
  }
  return { width: buf.width, height: buf.height, data: out };
}
