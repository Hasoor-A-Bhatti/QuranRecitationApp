import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

const TOUCH_SLOP_PX = 10;
const SCROLL_DELTA_PX = 6;
const SCROLL_COOLDOWN_MS = 140;

interface ScrollSnapshot {
  el: HTMLElement;
  top: number;
  left: number;
}

interface GestureState {
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
  wasScrolling: boolean;
  ancestors: ScrollSnapshot[];
}

const gestures = new WeakMap<EventTarget, GestureState>();
let lastScrollAt = -Infinity;
let scrollListenerAttached = false;

function ensureScrollListener() {
  if (scrollListenerAttached || typeof document === 'undefined') return;
  scrollListenerAttached = true;
  document.addEventListener(
    'scroll',
    () => {
      lastScrollAt = performance.now();
    },
    { capture: true, passive: true }
  );
}

function captureScrollAncestors(start: EventTarget | null): ScrollSnapshot[] {
  const out: ScrollSnapshot[] = [];
  let node = start instanceof HTMLElement ? start : null;
  while (node) {
    if (
      node.scrollHeight > node.clientHeight + 1 ||
      node.scrollWidth > node.clientWidth + 1
    ) {
      out.push({ el: node, top: node.scrollTop, left: node.scrollLeft });
    }
    node = node.parentElement;
  }
  return out;
}

function hasAncestorScrolled(ancestors: ScrollSnapshot[]): boolean {
  for (const snap of ancestors) {
    if (
      Math.abs(snap.el.scrollTop - snap.top) > SCROLL_DELTA_PX ||
      Math.abs(snap.el.scrollLeft - snap.left) > SCROLL_DELTA_PX
    ) {
      return true;
    }
  }
  return false;
}

export function recordTapPointerDown(e: ReactPointerEvent<HTMLElement>) {
  ensureScrollListener();
  const now = performance.now();
  gestures.set(e.currentTarget, {
    pointerId: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    moved: false,
    wasScrolling: now - lastScrollAt < SCROLL_COOLDOWN_MS,
    ancestors: captureScrollAncestors(e.currentTarget),
  });
}

export function recordTapPointerMove(e: ReactPointerEvent<HTMLElement>) {
  const state = gestures.get(e.currentTarget);
  if (!state || state.pointerId !== e.pointerId || state.moved) return;
  if (Math.hypot(e.clientX - state.x, e.clientY - state.y) > TOUCH_SLOP_PX) {
    state.moved = true;
  }
}

export function recordTapPointerCancel(e: ReactPointerEvent<HTMLElement>) {
  const state = gestures.get(e.currentTarget);
  if (!state || state.pointerId !== e.pointerId) return;
  state.moved = true;
}

export function shouldAllowTapClick(e: ReactMouseEvent<HTMLElement>): boolean {
  // Always allow keyboard activation (Enter/Space) for accessibility.
  if (e.detail === 0) {
    gestures.delete(e.currentTarget);
    return true;
  }

  const state = gestures.get(e.currentTarget);
  gestures.delete(e.currentTarget);

  if (!state) {
    // No pointerdown captured (e.g. synthetic click): still respect active scroll cooldown.
    return performance.now() - lastScrollAt >= SCROLL_COOLDOWN_MS;
  }

  if (
    state.moved ||
    state.wasScrolling ||
    Math.hypot(e.clientX - state.x, e.clientY - state.y) > TOUCH_SLOP_PX ||
    hasAncestorScrolled(state.ancestors)
  ) {
    return false;
  }

  return true;
}

export function tapGuardProps(
  handler: (e: ReactMouseEvent<HTMLElement>) => void,
  options?: { stopPropagation?: boolean }
) {
  return {
    onPointerDown: recordTapPointerDown,
    onPointerMove: recordTapPointerMove,
    onPointerCancel: recordTapPointerCancel,
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      if (options?.stopPropagation) {
        e.stopPropagation();
      }
      if (!shouldAllowTapClick(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      handler(e);
    },
  };
}
