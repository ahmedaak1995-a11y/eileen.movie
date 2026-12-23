import {useEffect} from 'react';

interface UseTvSpatialNavigationOptions {
  onBack?: () => void;
  disabled?: boolean;
}

const FOCUSABLE_SELECTOR = [
  '.tv-focusable',
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  '[role="menuitem"]:not([aria-disabled="true"])',
  '[role="link"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isElementVisible(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
  if (el.tabIndex < 0 && !el.classList.contains('tv-focusable')) return false;

  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.opacity === '0' ||
    style.pointerEvents === 'none'
  ) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  return rect.width >= 6 && rect.height >= 6;
}

function getActiveScopeRoot(): HTMLElement {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
  ).filter(isElementVisible);
  if (dialogs.length > 0) {
    return dialogs[dialogs.length - 1];
  }
  return document.body;
}

function findScrollableRow(el: HTMLElement): HTMLElement | null {
  return el.closest<HTMLElement>('[data-tv-row="true"], nav, header, [data-tv-group="true"]');
}

function isHorizontallyInContainerView(el: HTMLElement, container: HTMLElement): boolean {
  const cr = container.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  // Allow slight peek margin so cards just off the edge can still be discovered
  return er.right > cr.left - 8 && er.left < cr.right + 8;
}

function collectCandidates(scope: HTMLElement): HTMLElement[] {
  const raw = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const unique = new Set<HTMLElement>();
  const result: HTMLElement[] = [];

  for (const el of raw) {
    if (unique.has(el)) continue;
    // Skip elements inside Artplayer internals unless player is fullscreen
    if (el.closest('.art-video-player') && !el.closest('[data-tv-allow="true"]')) {
      continue;
    }
    if (!isElementVisible(el)) continue;
    unique.add(el);
    result.push(el);
  }
  return result;
}

function scoreDirectionalCandidate(
  activeRect: DOMRect,
  candidateRect: DOMRect,
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): number {
  const cx = activeRect.left + activeRect.width / 2;
  const cy = activeRect.top + activeRect.height / 2;
  const nx = candidateRect.left + candidateRect.width / 2;
  const ny = candidateRect.top + candidateRect.height / 2;
  const dx = nx - cx;
  const dy = ny - cy;

  const overlapX =
    Math.min(activeRect.right, candidateRect.right) -
    Math.max(activeRect.left, candidateRect.left);
  const overlapY =
    Math.min(activeRect.bottom, candidateRect.bottom) -
    Math.max(activeRect.top, candidateRect.top);

  let primary = 0;
  let secondary = 0;
  let overlapBonus = 0;

  if (key === 'ArrowRight') {
    if (dx <= 6) return Number.POSITIVE_INFINITY;
    primary = dx;
    secondary = Math.abs(dy);
    if (overlapY > 6) overlapBonus = -220;
  } else if (key === 'ArrowLeft') {
    if (dx >= -6) return Number.POSITIVE_INFINITY;
    primary = -dx;
    secondary = Math.abs(dy);
    if (overlapY > 6) overlapBonus = -220;
  } else if (key === 'ArrowDown') {
    if (dy <= 6) return Number.POSITIVE_INFINITY;
    primary = dy;
    secondary = Math.abs(dx);
    if (overlapX > 6) overlapBonus = -180;
  } else {
    if (dy >= -6) return Number.POSITIVE_INFINITY;
    primary = -dy;
    secondary = Math.abs(dx);
    if (overlapX > 6) overlapBonus = -180;
  }

  return primary + secondary * (key === 'ArrowLeft' || key === 'ArrowRight' ? 3.2 : 1.9) + overlapBonus;
}

function focusElementSmoothly(el: HTMLElement) {
  try {
    el.focus({preventScroll: true});
  } catch {
    el.focus();
  }

  // Smoothly center horizontally inside any horizontal carousel/row (RTL-safe!)
  const row = el.closest<HTMLElement>('[data-tv-row="true"], .overflow-x-auto');
  if (row) {
    const rr = row.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const deltaX = er.left + er.width / 2 - (rr.left + rr.width / 2);
    if (Math.abs(deltaX) > 24) {
      row.scrollBy({left: deltaX, behavior: 'smooth'});
    }
  }

  // Smoothly keep element comfortably visible vertically with safe top header margin
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight;
  const topSafe = 88;
  const bottomSafe = 96;
  if (rect.top < topSafe || rect.bottom > vh - bottomSafe) {
    const targetTop = Math.max(0, window.scrollY + rect.top - Math.max(topSafe, (vh - rect.height) / 2));
    window.scrollTo({top: targetTop, behavior: 'smooth'});
  }
}

export function useTvSpatialNavigation({onBack, disabled = false}: UseTvSpatialNavigationOptions) {
  useEffect(() => {
    if (disabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput =
        tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable === true;

      // Support Android TV / TV Box / Smart TV remote Back keys everywhere
      if (
        !isTextInput &&
        (e.key === 'BrowserBack' ||
          e.key === 'GoBack' ||
          e.key === 'XF86Back' ||
          e.key === 'Backspace')
      ) {
        // Don't swallow back if inside active fullscreen player (player handles exiting fullscreen first)
        if (document.fullscreenElement) return;
        if (onBack) {
          e.preventDefault();
          onBack();
        }
        return;
      }

      // Support TV remote OK / Select / Accept on non-native interactive roles
      if (
        !isTextInput &&
        (e.key === 'Enter' || e.key === 'Select' || e.key === 'Accept') &&
        target &&
        tag !== 'BUTTON' &&
        tag !== 'A' &&
        tag !== 'SELECT' &&
        tag !== 'SUMMARY' &&
        (target.getAttribute('role') === 'button' ||
          target.getAttribute('role') === 'tab' ||
          target.getAttribute('role') === 'menuitem' ||
          target.getAttribute('role') === 'link')
      ) {
        e.preventDefault();
        target.click();
        return;
      }

      // ChannelUp / ChannelDown / PageUp / PageDown fast scroll jump on TV remote
      if (
        !isTextInput &&
        (e.key === 'ChannelUp' ||
          e.key === 'PageUp' ||
          e.key === 'ChannelDown' ||
          e.key === 'PageDown')
      ) {
        const dir = e.key === 'ChannelDown' || e.key === 'PageDown' ? 1 : -1;
        window.scrollBy({top: dir * Math.round(window.innerHeight * 0.72), behavior: 'smooth'});
        e.preventDefault();
        return;
      }

      if (
        e.key !== 'ArrowUp' &&
        e.key !== 'ArrowDown' &&
        e.key !== 'ArrowLeft' &&
        e.key !== 'ArrowRight'
      ) {
        return;
      }

      // Don't fight native controls inside fullscreen video player
      if (document.fullscreenElement) return;

      // Preserve native cursor/slider movement inside inputs, textareas & range sliders
      if (tag === 'INPUT') {
        const inputType = (target as HTMLInputElement).type;
        if (inputType === 'range') return;
        if (
          (inputType === 'text' ||
            inputType === 'search' ||
            inputType === 'url' ||
            inputType === 'email' ||
            inputType === 'password' ||
            !inputType) &&
          (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          return;
        }
      } else if (tag === 'TEXTAREA' || target?.isContentEditable) {
        return;
      } else if (
        tag === 'SELECT' &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        return;
      }

      // If focus is currently inside a horizontal player seeking context, let player handle horizontal arrows
      if (
        target?.dataset.playerContainer === 'true' &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        return;
      }

      const scope = getActiveScopeRoot();
      const focusables = collectCandidates(scope);
      if (focusables.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active || !scope.contains(active) || !focusables.includes(active)) {
        // Choose the first element comfortably inside the viewport, or the first overall
        const inView =
          focusables.find((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.top < window.innerHeight * 0.8;
          }) || focusables[0];
        e.preventDefault();
        focusElementSmoothly(inView);
        return;
      }

      const activeRect = active.getBoundingClientRect();
      const key = e.key;
      const isHorizontal = key === 'ArrowLeft' || key === 'ArrowRight';
      const activeRow = findScrollableRow(active);

      let bestCandidate: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      // PASS 1: For horizontal arrows inside a carousel/nav row, walk EVERY item in that row first!
      if (isHorizontal && activeRow) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          if (!activeRow.contains(candidate)) continue;
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            key,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      }

      // PASS 2: Full 2D spatial search across the entire active scope (skipping off-screen cards in OTHER carousels on vertical jumps)
      if (!bestCandidate) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          if (!isHorizontal) {
            const candRow = candidate.closest<HTMLElement>('[data-tv-row="true"]');
            if (candRow && candRow !== activeRow && !isHorizontallyInContainerView(candidate, candRow)) {
              continue;
            }
          }
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            key,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      }

      // PASS 3: Fallback if Pass 2 filtered everything out
      if (!bestCandidate && !isHorizontal) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            key,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      }

      if (bestCandidate) {
        e.preventDefault();
        focusElementSmoothly(bestCandidate);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack, disabled]);
}
