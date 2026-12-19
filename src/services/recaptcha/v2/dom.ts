// reCAPTCHA v2 widget DOM access.
//
// Part of the recaptcha service. The selectors here were verified against a
// live widget page in a browser and are the part of this module most likely to
// need adjusting again.
//
// Known DOM facts:
//   - the anchor iframe is  iframe[title="reCAPTCHA"]
//   - the challenge iframe is iframe[title^="recaptcha challenge"]
//   - the grid container is #rc-imageselect-target; there is no
//     .rc-imageselect-table element, the table is table.rc-imageselect-table-44
//   - the tiles are td.rc-imageselect-tile, and a tile counts as selected when
//     the tile's own class or its .rc-image-tile-wrapper class contains
//     "selected"
//   - the verify button is #recaptcha-verify-button
//
// Limits: readChallenge(frame) reads one snapshot of the challenge frame; it
// says nothing about whether the answer was right.

import { createHash } from 'node:crypto';
import type { Frame, FrameLocator, Page } from 'patchright';

export const ANCHOR_IFRAME = 'iframe[title="reCAPTCHA"]';
export const CHALLENGE_IFRAME = 'iframe[title^="recaptcha challenge"]';

// The grid container, with the class-based fallback for the 4x4 table.
export const GRID_TARGET = '#rc-imageselect-target';
export const GRID_TABLE = 'table[class*="rc-imageselect-table"]';
export const TILE = 'td.rc-imageselect-tile';
export const VERIFY_BUTTON = '#recaptcha-verify-button';
export const RELOAD_BUTTON = '#recaptcha-reload-button';
export const INSTRUCTIONS = '.rc-imageselect-instructions';
export const CAROUSEL = '.rc-imageselect-carousel-instructions';

// The visible error nodes. .rc-imageselect-error-message is kept as a harmless
// extra.
export const ERROR_NODES = [
  '.rc-imageselect-incorrect-response',
  '.rc-imageselect-error-select-more',
  '.rc-imageselect-error-dynamic-more',
  '.rc-imageselect-error-select-something',
  '.rc-imageselect-error-message'
].join(', ');

export interface TileBox {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Legacy shape, still used by the legacy page-level path.
export interface ChallengeState {
  target: string;
  grid: '3x3' | '4x4';
  dynamic: boolean;
  tiles: TileBox[];
  imageSrc: string | null;
}

// One snapshot of the live challenge frame.
export interface LiveChallengeState {
  hasTable: boolean;
  tableClass: string | null;
  target: string;
  carousel: boolean;
  tileCount: number;
  selected: boolean[];
  verifyLabel: string | null;
  errors: string[];
  bodyText: string;
}

export function anchorFrame(page: Page): FrameLocator {
  return page.frameLocator(ANCHOR_IFRAME);
}

export function challengeFrame(page: Page): FrameLocator {
  return page.frameLocator(CHALLENGE_IFRAME);
}

// The live challenge frame object, which is what the solve loop needs to read
// the DOM and to measure the tiles.
export function bframe(page: Page): Frame | undefined {
  return page.frames().find((frame) => frame.url().includes('/recaptcha/api2/bframe'));
}

export async function isSolved(page: Page): Promise<boolean> {
  const anchor = anchorFrame(page).locator('#recaptcha-anchor');
  if ((await anchor.count()) === 0) return false;
  return (await anchor.getAttribute('aria-checked')) === 'true';
}

// The token lives in the hidden textarea of the page that hosts the widget.
export async function readToken(page: Page): Promise<string> {
  // Read without an auto-waiting locator: the caller polls, and a locator would
  // block for its whole timeout on a scope that has no textarea.
  const read = async (scope: Page | Frame): Promise<string> =>
    scope
      .evaluate(() => {
        const el = document.querySelector('textarea[name="g-recaptcha-response"]');
        return el ? (el as HTMLTextAreaElement).value : '';
      })
      .catch(() => '');
  const inPage = await read(page);
  if (inPage) return inPage;
  for (const frame of page.frames()) {
    const value = await read(frame);
    if (value) return value;
  }
  return '';
}

// Legacy page-level read.
export async function readChallenge(page: Page): Promise<ChallengeState | null>;
// Live frame-level read, used by the solve loop.
export async function readChallenge(frame: Frame): Promise<LiveChallengeState>;
export async function readChallenge(source: Page | Frame): Promise<ChallengeState | LiveChallengeState | null> {
  if (isFrame(source)) return readLiveChallenge(source);
  return readLegacyChallenge(source);
}

function isFrame(source: Page | Frame): source is Frame {
  const probe = source as unknown as { evaluate?: unknown; frames?: unknown };
  return typeof probe.evaluate === 'function' && typeof probe.frames !== 'function';
}

// The live read. Everything happens inside the challenge frame, so the result
// describes exactly what the user sees.
async function readLiveChallenge(frame: Frame): Promise<LiveChallengeState> {
  return frame.evaluate(
    (opts: {
      gridTarget: string;
      gridTable: string;
      tileSelector: string;
      instructionsSelector: string;
      carouselSelector: string;
      verifySelector: string;
      errorSelector: string;
    }) => {
      const table = document.querySelector(opts.gridTarget) ?? document.querySelector(opts.gridTable);
      const instructions = document.querySelector(opts.instructionsSelector);
      const tiles = Array.from(document.querySelectorAll(opts.tileSelector));
      const visible = (el: Element | null): boolean =>
        !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
      const isSelected = (tile: Element): boolean =>
        tile.className.includes('selected') ||
        (tile.querySelector('.rc-image-tile-wrapper')?.className ?? '').includes('selected');
      const verify = document.querySelector(opts.verifySelector);
      const errors = Array.from(document.querySelectorAll(opts.errorSelector)).filter(visible);
      return {
        hasTable: !!table,
        tableClass: table ? table.getAttribute('class') : null,
        target: instructions ? ((instructions as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim() : '',
        carousel: !!document.querySelector(opts.carouselSelector),
        tileCount: tiles.length,
        selected: tiles.map(isSelected),
        verifyLabel: verify ? ((verify as HTMLElement).innerText ?? '').trim() : null,
        errors: errors.map((el) => ((el as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim()),
        bodyText: (document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 400)
      };
    },
    {
      gridTarget: GRID_TARGET,
      gridTable: GRID_TABLE,
      tileSelector: TILE,
      instructionsSelector: INSTRUCTIONS,
      carouselSelector: CAROUSEL,
      verifySelector: VERIFY_BUTTON,
      errorSelector: ERROR_NODES
    }
  );
}

// Legacy page-level read.
async function readLegacyChallenge(page: Page): Promise<ChallengeState | null> {
  const frame = challengeFrame(page);
  if ((await frame.locator(TILE).count()) === 0) return null;

  const instructions = frame.locator(INSTRUCTIONS);
  const raw = (await instructions.count()) > 0 ? await instructions.innerText() : '';
  const target = raw.replace(/\s+/g, ' ').trim();

  const tileLoc = frame.locator(TILE);
  const count = await tileLoc.count();
  if (count === 0) return null;

  const tiles: TileBox[] = [];
  for (let i = 0; i < count; i++) {
    const box = await tileLoc.nth(i).boundingBox();
    if (box) tiles.push({ index: i, x: box.x, y: box.y, width: box.width, height: box.height });
  }

  const img = frame.locator('img.rc-imageselect-image');
  const imageSrc = (await img.count()) > 0 ? await img.getAttribute('src') : null;

  return {
    target,
    grid: count > 9 ? '4x4' : '3x3',
    dynamic: /none left|until there are none/i.test(target),
    tiles,
    imageSrc
  };
}

// Everything a round needs for diagnostics, read in one evaluate: the
// per-tile selection state, the verify button label and disabled state, the
// grid table class, the payload image src and the visible error messages.
//
// Limits: the image src comes back raw so it can be hashed outside the
// browser; it is never recorded, only its hash is.
export interface RoundState {
  tileCount: number;
  selected: boolean[];
  verifyLabel: string | null;
  verifyDisabled: boolean | null;
  tableClass: string | null;
  imageSrc: string | null;
  // Where imageSrc came from: the grid's payload image, the first tile's own
  // image, or that tile's background image. A tile image is a fragment of the
  // grid, so the solve loop has to know which one it is holding.
  imageSource: 'payload' | 'tile' | 'background' | null;
  // One image src per tile, in tile order. Raw so it can be hashed outside the
  // browser; it is never recorded, only its hash is. This is what tells a pass
  // that the widget replaced the tiles it clicked.
  tileSrcs: string[];
  errors: string[];
  target: string;
  bodyText: string;
}

// The payload image of the challenge. Any one tile image is enough to tell
// whether the widget swapped the challenge.
export const PAYLOAD_IMAGE = 'img.rc-imageselect-image';

// One evaluate per read.
export async function readRoundState(frame: Frame): Promise<RoundState> {
  return frame.evaluate(
    (opts: {
      gridTarget: string;
      gridTable: string;
      tileSelector: string;
      instructionsSelector: string;
      verifySelector: string;
      errorSelector: string;
      imageSelector: string;
    }) => {
      const table = document.querySelector(opts.gridTarget) ?? document.querySelector(opts.gridTable);
      const instructions = document.querySelector(opts.instructionsSelector);
      const tiles = Array.from(document.querySelectorAll(opts.tileSelector));
      const visible = (el: Element | null): boolean =>
        !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
      const isSelected = (tile: Element): boolean =>
        tile.className.includes('selected') ||
        (tile.querySelector('.rc-image-tile-wrapper')?.className ?? '').includes('selected');
      const verify = document.querySelector(opts.verifySelector);
      const errors = Array.from(document.querySelectorAll(opts.errorSelector)).filter(visible);
      // The payload image. The 4x4 "squares" variant can carry the image on
      // the tiles instead of on one grid image, so fall back to the first
      // tile's img and then to its computed background image; without this the
      // hash would be null on the very variant it is needed for.
      const image = document.querySelector(opts.imageSelector);
      const firstTile = tiles[0] ?? null;
      const tileImage = firstTile ? firstTile.querySelector('img') : null;
      const tileBackground = firstTile
        ? getComputedStyle(firstTile.querySelector('.rc-image-tile-wrapper') ?? firstTile)
            .backgroundImage ?? ''
        : '';
      const backgroundUrl = /url\((['"]?)(.*?)\1\)/.exec(tileBackground)?.[2] ?? null;
      const disabled = (el: Element): boolean => {
        const button = el as HTMLButtonElement;
        return (
          el.hasAttribute('disabled') ||
          button.disabled === true ||
          el.getAttribute('aria-disabled') === 'true'
        );
      };
      // One src per tile: its own img, else the computed background image of
      // the tile wrapper. An empty string means the tile shows no image yet.
      const tileSrcs = tiles.map((tile) => {
        const img = tile.querySelector('img');
        const src = img ? img.getAttribute('src') : null;
        if (src) return src;
        const wrapper = tile.querySelector('.rc-image-tile-wrapper') ?? tile;
        const background = getComputedStyle(wrapper).backgroundImage ?? '';
        return /url\((['"]?)(.*?)\1\)/.exec(background)?.[2] ?? '';
      });
      return {
        tileCount: tiles.length,
        selected: tiles.map(isSelected),
        verifyLabel: verify ? ((verify as HTMLElement).innerText ?? '').trim() : null,
        verifyDisabled: verify ? disabled(verify) : null,
        tableClass: table ? table.getAttribute('class') : null,
        imageSrc: image
          ? image.getAttribute('src')
          : tileImage
            ? tileImage.getAttribute('src')
            : backgroundUrl,
        imageSource: image ? 'payload' : tileImage ? 'tile' : backgroundUrl ? 'background' : null,
        tileSrcs,
        errors: errors.map((el) => ((el as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim()),
        target: instructions ? ((instructions as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim() : '',
        bodyText: (document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 400)
      };
    },
    {
      gridTarget: GRID_TARGET,
      gridTable: GRID_TABLE,
      tileSelector: TILE,
      instructionsSelector: INSTRUCTIONS,
      verifySelector: VERIFY_BUTTON,
      errorSelector: ERROR_NODES,
      imageSelector: PAYLOAD_IMAGE
    }
  );
}

// The hash of a payload image src, used only to tell whether the widget
// replaced the image. The src itself is never stored.
export function hashImageSrc(src: string | null): string | null {
  if (!src) return null;
  return createHash('sha256').update(src).digest('hex').slice(0, 8);
}

// The hash of every tile image together, in tile order. Two reads with the
// same hash show the same tiles; a different hash means the widget replaced
// at least one of them. The srcs are never stored.
export function hashTiles(srcs: string[]): string | null {
  const joined = srcs.filter(Boolean).join('|');
  return joined ? createHash('sha256').update(joined).digest('hex').slice(0, 8) : null;
}

// The hash of the payload image src, read in one evaluate. The src stays in
// the browser; only its hash comes out. The fallback is the same one
// readRoundState uses, because the 4x4 variant can carry the image on the
// tiles instead of on one grid image.
export async function readPayloadImageHash(frame: Frame): Promise<string | null> {
  const src = await frame.evaluate(
    (opts: { imageSelector: string; tileSelector: string }) => {
      const image = document.querySelector(opts.imageSelector);
      const firstTile = document.querySelector(opts.tileSelector);
      const tileImage = firstTile ? firstTile.querySelector('img') : null;
      const tileBackground = firstTile
        ? getComputedStyle(firstTile.querySelector('.rc-image-tile-wrapper') ?? firstTile)
            .backgroundImage ?? ''
        : '';
      const backgroundUrl = /url\((['"]?)(.*?)\1\)/.exec(tileBackground)?.[2] ?? null;
      return image
        ? image.getAttribute('src')
        : tileImage
          ? tileImage.getAttribute('src')
          : backgroundUrl;
    },
    { imageSelector: PAYLOAD_IMAGE, tileSelector: TILE }
  );
  return hashImageSrc(src);
}

// The dynamic variant asks for the same target until no matching tile is left,
// so the widget keeps replacing the clicked tiles with fresh images.
export const DYNAMIC_TARGET = /none left|until there are none/i;

// The instruction text alone does not identify the variant, the grid size
// does: only a 3x3 grid can be dynamic. A 4x4 challenge keeps the
// single-pass behaviour whatever its instruction says.
export function isDynamicChallenge(target: string, tileCount: number): boolean {
  return tileCount <= 9 && DYNAMIC_TARGET.test(target);
}

// The bounding box of every tile, in main-frame viewport coordinates, so the
// caller can drive the mouse at them.
export async function tileBoxes(frame: Frame): Promise<TileBox[]> {
  const locator = frame.locator(TILE);
  const count = await locator.count();
  const boxes: TileBox[] = [];
  for (let i = 0; i < count; i++) {
    const box = await locator.nth(i).boundingBox();
    if (box) boxes.push({ index: i, x: box.x, y: box.y, width: box.width, height: box.height });
  }
  return boxes;
}

// The bounding box of the verify button, in main-frame viewport coordinates.
export async function verifyBox(
  frame: Frame
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return frame.locator(VERIFY_BUTTON).boundingBox();
}

export async function reloadBox(
  frame: Frame
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return frame.locator(RELOAD_BUTTON).boundingBox();
}

export async function pressReloadDom(frame: Frame): Promise<void> {
  await frame.evaluate((selector: string) => {
    const el = document.querySelector(selector);
    if (el instanceof HTMLElement) el.click();
  }, RELOAD_BUTTON);
}

// The grid as a PNG. This is an element screenshot of the grid container, so
// the grid lines are part of the image. The payload image is never fetched:
// the element screenshot is what the solve loop was proven with.
export async function cropGrid(frame: Frame, imagePath?: string): Promise<Buffer> {
  const target = frame.locator(GRID_TARGET);
  if ((await target.count()) > 0) {
    return target.screenshot(imagePath ? { path: imagePath } : {});
  }
  const table = frame.locator(GRID_TABLE);
  if ((await table.count()) > 0) {
    return table.screenshot(imagePath ? { path: imagePath } : {});
  }
  throw new Error('no grid container found in the challenge frame');
}

/**
 * One tile as the browser renders it, waiting for it to finish fading in.
 */
export async function cropTile(frame: Frame, index: number, timeoutMs = 2000): Promise<Buffer> {
  const tile = frame.locator(TILE).nth(index);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const ready = await tile
      .evaluate((el) => {
        const img = el.querySelector('img');
        const wrapper = el.querySelector('.rc-image-tile-wrapper') ?? el;
        const style = getComputedStyle(wrapper);
        const hasImage =
          img && img.getAttribute('src')
            ? img.complete === true && (img.naturalWidth ?? 0) > 0
            : /url\(/.test(style.backgroundImage ?? '');
        return !!hasImage && Number(style.opacity ?? '1') >= 0.99;
      })
      .catch(() => false);
    if (ready || Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  return tile.screenshot();
}

/** A tile img src can be relative to the challenge frame. */
export function resolveTileUrl(src: string, frameUrl: string): string {
  return new URL(src, frameUrl).href;
}

/**
 * A replaced tile's new image from its own url, so a half-faded tile is never
 * captured. Falls back to the screenshot when the fetch fails or is not ok.
 */
export async function fetchTileImage(
  page: Page,
  frame: Frame,
  index: number,
  src: string,
  timeoutMs = 10_000
): Promise<{ image: Buffer; source: 'tile' | 'crop' }> {
  try {
    const res = await page.request.get(resolveTileUrl(src, frame.url()), { timeout: timeoutMs });
    if (res.ok()) return { image: await res.body(), source: 'tile' };
  } catch {
    // fall through to the screenshot
  }
  return { image: await cropTile(frame, index), source: 'crop' };
}

// Legacy fetch of the challenge payload image. The solve loop does not use it
// and reads the grid from cropGrid instead.
export async function fetchChallengeImage(
  page: Page,
  state: ChallengeState
): Promise<{ base64: string; source: 'src' | 'screenshot' }> {
  if (state.imageSrc) {
    const res = await page.request.get(state.imageSrc);
    if (res.ok()) {
      const buf = await res.body();
      return { base64: buf.toString('base64'), source: 'src' };
    }
  }
  const buf = await challengeFrame(page).locator(TILE).first().screenshot({ type: 'png' });
  return { base64: buf.toString('base64'), source: 'screenshot' };
}

/** Whether the grid is fully drawn: every tile has a loaded image, is opaque,
 * and nothing in the grid is animating. */
export interface GridReadiness {
  tileCount: number;
  loadedTiles: number;
  opaqueTiles: number;
  emptyTiles: number;
  animating: number;
}

/** The readiness rule, kept pure so it can be tested without a browser.
 *
 * Images decoded and opaque is the whole rule. A running animation is reported
 * but does not block: the dynamic tiles keep CSS animations running for as long
 * as they are on screen, so treating any animation as "not drawn" stalls every
 * dynamic round until the cap.
 */
export function gridIsReady(readiness: GridReadiness): boolean {
  return (
    readiness.tileCount > 0 &&
    readiness.emptyTiles === 0 &&
    readiness.loadedTiles === readiness.tileCount &&
    readiness.opaqueTiles === readiness.tileCount
  );
}

/**
 * Reads whether the grid is really drawn, instead of guessing from elapsed
 * time. A tile counts as loaded when its own img has decoded (complete and a
 * non-zero natural width) or, for the variant that paints tiles as CSS
 * backgrounds, when a background url is set. A tile still fading has an
 * opacity below 1.
 *
 * The number of running animations is reported for diagnostics only: the
 * dynamic tiles animate for as long as they are on screen.
 */
export async function readGridReadiness(frame: Frame): Promise<GridReadiness> {
  return frame.evaluate(
    (opts: { gridTarget: string; gridTable: string; tileSelector: string }) => {
      const grid = document.querySelector(opts.gridTarget) ?? document.querySelector(opts.gridTable);
      const tiles = Array.from(document.querySelectorAll(opts.tileSelector));
      let loaded = 0;
      let opaque = 0;
      let empty = 0;
      for (const tile of tiles) {
        const img = tile.querySelector('img');
        const wrapper = tile.querySelector('.rc-image-tile-wrapper') ?? tile;
        const style = getComputedStyle(wrapper);
        const background = style.backgroundImage ?? '';
        const imgSrc = img ? img.getAttribute('src') : null;
        const hasImage =
          img && imgSrc
            ? img.complete === true && (img.naturalWidth ?? 0) > 0
            : /url\(/.test(background);
        if (!hasImage) {
          empty += 1;
          continue;
        }
        loaded += 1;
        if (Number(style.opacity ?? '1') >= 0.99) opaque += 1;
      }
      const animations =
        typeof document.getAnimations === 'function' ? document.getAnimations() : [];
      const animating = animations.filter((animation) => {
        const effect = animation.effect as { target?: Element | null } | null;
        const target = effect ? effect.target ?? null : null;
        return !!target && !!grid && grid.contains(target);
      }).length;
      return {
        tileCount: tiles.length,
        loadedTiles: loaded,
        opaqueTiles: opaque,
        emptyTiles: empty,
        animating
      };
    },
    { gridTarget: GRID_TARGET, gridTable: GRID_TABLE, tileSelector: TILE }
  );
}

/**
 * Waits until every tile has a decoded image and is fully opaque, so a crop
 * cannot catch a tile that is still fading in. Returns false when the wait runs
 * out; the caller crops anyway, because a late crop beats no answer.
 */
export async function waitForGridReady(frame: Frame, timeoutMs = 4000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const readiness = await readGridReadiness(frame).catch(() => null);
    if (readiness && gridIsReady(readiness)) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

export async function clickVerify(page: Page): Promise<void> {
  await challengeFrame(page).locator(VERIFY_BUTTON).click();
}

export async function readBlocked(page: Page): Promise<boolean> {
  const frame = challengeFrame(page);
  const msg = frame.locator('.rc-imageselect-error-message');
  if ((await msg.count()) === 0) return false;
  const text = (await msg.innerText()).toLowerCase();
  return text.includes('try again later');
}

// --- event-driven primitives -----------------------------------------------

/** What the dynamic loop needs to know about one tile. */
export interface TileState {
  index: number;
  /** The tile image url, or an empty string when it has none yet. */
  src: string;
  /** True when the widget marked the tile as one it will replace. */
  dynamicSelected: boolean;
}

/** Reads the image url and the dynamic marker of every tile. */
export async function readTileStates(frame: Frame): Promise<TileState[]> {
  return frame.evaluate((tileSelector: string) => {
    return Array.from(document.querySelectorAll(tileSelector)).map((tile, index) => {
      const img = tile.querySelector('img');
      const wrapper = tile.querySelector('.rc-image-tile-wrapper') ?? tile;
      const background = getComputedStyle(wrapper).backgroundImage ?? '';
      const src = img && img.getAttribute('src')
        ? img.getAttribute('src') ?? ''
        : /url\((['"]?)(.*?)\1\)/.exec(background)?.[2] ?? '';
      return {
        index,
        src,
        dynamicSelected: (tile.className || '').includes('rc-imageselect-dynamic-selected')
      };
    });
  }, TILE);
}

/** The same read for one tile, so a click can register it without waiting for
 * a whole-grid read. */
export async function readTileState(frame: Frame, index: number): Promise<TileState | null> {
  const states = await readTileStates(frame);
  return states.find((tile) => tile.index === index) ?? null;
}

/**
 * Puts a dynamic tile back to its plain state: no inline style and no class.
 * The widget toggles a tile on every click, so a tile left marked as selected
 * would be toggled off by the next click on it. A dynamic tile therefore reads
 * unselected after its click, by design.
 */
export async function resetDynamicTile(frame: Frame, index: number): Promise<void> {
  await frame.evaluate(
    (opts: { selector: string; index: number }) => {
      const tile = document.querySelectorAll(opts.selector)[opts.index];
      if (tile instanceof HTMLElement) {
        tile.style.cssText = '';
        tile.className = 'rc-imageselect-tile';
      }
    },
    { selector: TILE, index }
  );
}

/** Diagnostic: every tile's class and inline style, and the visible error and
 * button text, as the widget shows them right now. */
export async function readWidgetSnapshot(frame: Frame): Promise<{ tiles: string[]; errors: string[]; button: string }> {
  return frame.evaluate(
    (opts: { tile: string; error: string; verify: string }) => {
      const visible = (el: Element): boolean => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
      return {
        tiles: Array.from(document.querySelectorAll(opts.tile)).map((t) => {
          const el = t as HTMLElement;
          const img = el.querySelector('img');
          return el.className + (el.style.cssText ? ' {' + el.style.cssText + '}' : '') + (img ? ' img:' + (img.complete ? 'loaded' : 'loading') : ' img:none');
        }),
        errors: Array.from(document.querySelectorAll(opts.error)).filter(visible).map((e) => (e.textContent ?? '').trim()),
        button: (document.querySelector(opts.verify)?.className ?? '') + ' ' + (document.querySelector(opts.verify)?.textContent ?? '')
      };
    },
    { tile: TILE, error: ERROR_NODES, verify: VERIFY_BUTTON }
  );
}

/**
 * Presses the verify button by dispatching its click inside the frame. A
 * humanised mouse click is tried first; some pages ignore it, and this is what
 * reaches the widget's own handler.
 */
export async function pressButtonDom(frame: Frame): Promise<void> {
  await frame.evaluate((selector: string) => {
    const el = document.querySelector(selector);
    if (el instanceof HTMLElement) el.click();
  }, VERIFY_BUTTON);
}

/** Which button the widget is offering, from its label. */
export function buttonKind(label: string | null): 'verify' | 'next' | 'skip' | 'unknown' {
  if (!label) return 'unknown';
  const text = label.toLowerCase();
  if (/verify|verificar|verifizieren|vérifier/.test(text)) return 'verify';
  if (/next|próxim|proximo|weiter|suivant/.test(text)) return 'next';
  if (/skip|pular|überspringen|ignorer/.test(text)) return 'skip';
  return 'unknown';
}

/** Whether the frame handle is stale, which is how a replaced challenge shows. */
export function isFrameDetached(frame: Frame): boolean {
  return frame.isDetached();
}
