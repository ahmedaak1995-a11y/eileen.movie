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
  '[role="slider"]:not([aria-disabled="true"])',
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
  return er.right > cr.left - 12 && er.left < cr.right + 12;
}

function collectCandidates(scope: HTMLElement): HTMLElement[] {
  const raw = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const unique = new Set<HTMLElement>();
  const result: HTMLElement[] = [];

  for (const el of raw) {
    if (unique.has(el)) continue;
    // Skip hidden player controls when auto-hidden during playback
    const playerUi = el.closest<HTMLElement>('[data-player-ui="true"]');
    if (playerUi && el.closest('[data-player-controls-active="false"]')) {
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
  dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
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

  if (dir === 'ArrowRight') {
    if (dx <= 6) return Number.POSITIVE_INFINITY;
    primary = dx;
    secondary = Math.abs(dy);
    if (overlapY > 6) overlapBonus = -260;
  } else if (dir === 'ArrowLeft') {
    if (dx >= -6) return Number.POSITIVE_INFINITY;
    primary = -dx;
    secondary = Math.abs(dy);
    if (overlapY > 6) overlapBonus = -260;
  } else if (dir === 'ArrowDown') {
    if (dy <= 6) return Number.POSITIVE_INFINITY;
    primary = dy;
    secondary = Math.abs(dx);
    if (overlapX > 6) overlapBonus = -200;
  } else {
    if (dy >= -6) return Number.POSITIVE_INFINITY;
    primary = -dy;
    secondary = Math.abs(dx);
    if (overlapX > 6) overlapBonus = -200;
  }

  return (
    primary +
    secondary * (dir === 'ArrowLeft' || dir === 'ArrowRight' ? 3.2 : 1.9) +
    overlapBonus
  );
}

function focusElementSmoothly(el: HTMLElement) {
  try {
    el.focus({preventScroll: true});
  } catch {
    el.focus();
  }

  // Smoothly center horizontally inside any horizontal carousel/row (RTL-safe)
  const row = el.closest<HTMLElement>('[data-tv-row="true"], .overflow-x-auto');
  if (row) {
    const rr = row.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const deltaX = er.left + er.width / 2 - (rr.left + rr.width / 2);
    if (Math.abs(deltaX) > 20) {
      row.scrollBy({left: deltaX, behavior: 'smooth'});
    }
  }

  // Keep element safely visible vertically away from header and bottom nav
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight;
  const topSafe = 88;
  const bottomSafe = 96;
  if (rect.top < topSafe || rect.bottom > vh - bottomSafe) {
    const targetTop = Math.max(
      0,
      window.scrollY + rect.top - Math.max(topSafe, (vh - rect.height) / 2),
    );
    window.scrollTo({top: targetTop, behavior: 'smooth'});
  }
}

function normalizeDirectionalKey(e: KeyboardEvent): 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | null {
  if (
    e.key === 'ArrowUp' ||
    e.key === 'ArrowDown' ||
    e.key === 'ArrowLeft' ||
    e.key === 'ArrowRight'
  ) {
    return e.key;
  }
  // Fallback for older Android TV / Google TV Box WebViews sending legacy keyCodes
  switch (e.keyCode) {
    case 19:
    case 38:
      return 'ArrowUp';
    case 20:
    case 40:
      return 'ArrowDown';
    case 21:
    case 37:
      return 'ArrowLeft';
    case 22:
    case 39:
      return 'ArrowRight';
    default:
      return null;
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

      // Support Android TV / Google TV / TV Box remote Back keys everywhere
      if (
        !isTextInput &&
        (e.key === 'BrowserBack' ||
          e.key === 'GoBack' ||
          e.key === 'XF86Back' ||
          e.key === 'Escape' ||
          e.key === 'Backspace' ||
          e.keyCode === 4)
      ) {
        // Don't swallow back if inside fullscreen player (player exits fullscreen first)
        if (document.fullscreenElement) return;
        if (onBack) {
          e.preventDefault();
          onBack();
        }
        return;
      }

      // Remote Search shortcut button (opens platform search instantly)
      if (!isTextInput && (e.key === 'Search' || e.keyCode === 84)) {
        const searchBtn = document.querySelector<HTMLElement>('[aria-label="بحث"]');
        if (searchBtn) {
          e.preventDefault();
          searchBtn.click();
          return;
        }
      }

      // Support TV remote OK / Center / Select / Accept on non-native interactive roles
      if (
        !isTextInput &&
        (e.key === 'Enter' ||
          e.key === 'Select' ||
          e.key === 'Accept' ||
          e.keyCode === 23 ||
          e.keyCode === 66) &&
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

      // ChannelUp / ChannelDown / PageUp / PageDown fast vertical scroll on TV remotes
      if (
        !isTextInput &&
        (e.key === 'ChannelUp' ||
          e.key === 'PageUp' ||
          e.key === 'ChannelDown' ||
          e.key === 'PageDown' ||
          e.keyCode === 166 ||
          e.keyCode === 167)
      ) {
        const dir =
          e.key === 'ChannelDown' || e.key === 'PageDown' || e.keyCode === 167 ? 1 : -1;
        window.scrollBy({top: dir * Math.round(window.innerHeight * 0.72), behavior: 'smooth'});
        e.preventDefault();
        return;
      }

      const dir = normalizeDirectionalKey(e);
      if (!dir) return;

      // Fullscreen player handles its own remote D-pad navigation cleanly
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
          (dir === 'ArrowLeft' || dir === 'ArrowRight')
        ) {
          return;
        }
      } else if (tag === 'TEXTAREA' || target?.isContentEditable) {
        return;
      } else if (tag === 'SELECT' && (dir === 'ArrowUp' || dir === 'ArrowDown')) {
        return;
      }

      // Let player handle direct seek when player container or scrubber slider is focused
      if (
        (target?.dataset.playerContainer === 'true' || target?.getAttribute('role') === 'slider') &&
        (dir === 'ArrowLeft' || dir === 'ArrowRight')
      ) {
        return;
      }

      const scope = getActiveScopeRoot();
      const focusables = collectCandidates(scope);
      if (focusables.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active || !scope.contains(active) || !focusables.includes(active)) {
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
      const isHorizontal = dir === 'ArrowLeft' || dir === 'ArrowRight';
      const activeRow = findScrollableRow(active);

      let bestCandidate: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      // PASS 1: Walk all items inside the current carousel/tab/nav row first
      if (isHorizontal && activeRow) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          if (!activeRow.contains(candidate)) continue;
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            dir,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      }

      // PASS 2: Full 2D spatial search across active scope (skip off-screen cards in other rows on vertical jumps)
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
            dir,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      }

      // PASS 3: Vertical fallback if Pass 2 filtered all candidates
      if (!bestCandidate && !isHorizontal) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            dir,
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
