// Input humanisation, following the approach from the cf_clearance write-up:
// approach with a two-stage overshoot-and-settle move, pause, then click off-centre.
//
// Limits:
//   - the timings are randomised, not calibrated against a real human; they
//     slow a run down, they do not make a run undetectable
//   - synthetic input never moves the OS cursor, so a drawn red dot follows it
//     on the page (pointer-events: none, so clicks pass through). It eases to
//     each point instead of tracing every step

import type { Page } from 'patchright';
import { config } from './config.js';

export interface Box2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function randomDelay(minMs: number, maxMs: number): Promise<void> {
  const ms = minMs + Math.random() * (maxMs - minMs);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Click inside the middle band of the box, never dead centre.
export function randomPointInBox(box: Box2D): { x: number; y: number } {
  return {
    x: box.x + box.width * (0.35 + Math.random() * 0.3),
    y: box.y + box.height * (0.35 + Math.random() * 0.3)
  };
}

// Puts the drawn cursor, a red glowing dot centred on (x, y), creating it on
// first use; a click flares the glow for a moment.
async function drawCursor(page: Page, x: number, y: number, ms: number, click = false): Promise<void> {
  await page
    .evaluate(
      ({ x, y, ms, click }) => {
        const glow = '0 0 6px 2px rgba(255,40,40,.9),0 0 14px 6px rgba(255,0,0,.45)';
        let el = document.getElementById('captain-cursor');
        if (!el) {
          el = document.createElement('div');
          el.id = 'captain-cursor';
          el.style.cssText =
            'position:fixed;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;pointer-events:none;' +
            `z-index:2147483647;background:#ff2a2a;box-shadow:${glow}`;
          document.documentElement.appendChild(el);
        }
        el.style.transition = `transform ${ms}ms linear,box-shadow 150ms ease-out`;
        el.style.transform = `translate(${x}px,${y}px)`;
        if (click) {
          el.style.boxShadow = '0 0 10px 5px rgba(255,60,60,1),0 0 28px 14px rgba(255,0,0,.6)';
          setTimeout(() => (el!.style.boxShadow = glow), 150);
        }
      },
      { x, y, ms, click }
    )
    .catch(() => {}); // a page mid-navigation has no cursor to draw; the input still goes through
}

export async function moveMouseHuman(page: Page, targetX: number, targetY: number, pace = 1): Promise<void> {
  const preX = targetX + (Math.random() - 0.5) * config.overshootX;
  const preY = targetY + (Math.random() - 0.5) * config.overshootY;
  await drawCursor(page, preX, preY, 60);
  await page.mouse.move(preX, preY, { steps: 5 + Math.floor(Math.random() * 4) });
  await randomDelay(40 * pace, 120 * pace);
  await drawCursor(page, targetX, targetY, 100);
  await page.mouse.move(targetX, targetY, { steps: 8 + Math.floor(Math.random() * 6) });
}

export async function humanClickBox(page: Page, box: Box2D, pace = 1): Promise<{ x: number; y: number }> {
  const point = randomPointInBox(box);
  await moveMouseHuman(page, point.x, point.y, pace);
  await randomDelay(60 * pace, 180 * pace);
  await drawCursor(page, point.x, point.y, 0, true);
  await page.mouse.click(point.x, point.y);
  return point;
}

const rand = (min: number, max: number): number => min + Math.random() * (max - min);

/**
 * Drags from (x, y) by dx pixels: press, ease out past the target, settle
 * back onto it, release. The release lands exactly on x + dx; the path has a
 * small vertical wander and an overshoot of 2-6 px. A slider widget scores
 * the trajectory, so the motion is never a straight constant-speed line.
 */
export async function humanDrag(page: Page, x: number, y: number, dx: number, pace = 1): Promise<void> {
  await moveMouseHuman(page, x, y, pace);
  await randomDelay(80 * pace, 180 * pace);
  await page.mouse.down();
  const over = rand(2, 6);
  const total = dx + over;
  const steps = Math.round(rand(22, 32));
  let cx = x;
  let cy = y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    cx = x + total * (1 - Math.pow(1 - t, 3));
    cy = y + rand(-1.5, 1.5) + t * rand(0, 2);
    await page.mouse.move(cx, cy);
    if (i % 4 === 0) await drawCursor(page, cx, cy, 0);
    await randomDelay(8 * pace, 22 * pace);
  }
  await randomDelay(60 * pace, 140 * pace);
  for (let i = 1; i <= 4; i++) {
    cx = x + total - (over * i) / 4;
    await page.mouse.move(cx, y + rand(-1, 1));
    await randomDelay(20 * pace, 50 * pace);
  }
  await drawCursor(page, cx, y, 0);
  await randomDelay(80 * pace, 200 * pace);
  await page.mouse.up();
}
