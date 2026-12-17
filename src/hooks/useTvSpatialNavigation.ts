import {useEffect} from 'react';

interface UseTvSpatialNavigationOptions {
  onBack?: () => void;
  disabled?: boolean;
}

function isElementVisible(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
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

export function useTvSpatialNavigation({onBack, disabled = false}: UseTvSpatialNavigationOptions) {
  useEffect(() => {
    if (disabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput =
        tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable === true;

      // Support Android TV / Smart TV remote Back keys (Backspace, BrowserBack, GoBack, XF86Back)
      if (
        !isTextInput &&
        (e.key === 'BrowserBack' ||
          e.key === 'GoBack' ||
          e.key === 'XF86Back' ||
          e.key === 'Backspace')
      ) {
        if (onBack) {
          e.preventDefault();
          onBack();
        }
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

      // Keep range sliders, seek bar & text inputs native on horizontal arrows
      if (tag === 'INPUT') {
        const inputType = (target as HTMLInputElement).type;
        if (inputType === 'range' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          return;
        }
      } else if (target?.dataset.seekBar === 'true' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        return;
      } else if (tag === 'TEXTAREA' || target?.isContentEditable) {
        return;
      }

      const scope = getActiveScopeRoot();
      const focusables = Array.from(scope.querySelectorAll<HTMLElement>('.tv-focusable')).filter(
        isElementVisible,
      );

      if (focusables.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active || !scope.contains(active) || !focusables.includes(active)) {
        e.preventDefault();
        focusables[0].focus({preventScroll: true});
        focusables[0].scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'smooth'});
        return;
      }

      const currentRect = active.getBoundingClientRect();
      const cx = currentRect.left + currentRect.width / 2;
      const cy = currentRect.top + currentRect.height / 2;

      let bestCandidate: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      for (const candidate of focusables) {
        if (candidate === active) continue;
        const rect = candidate.getBoundingClientRect();
        const nx = rect.left + rect.width / 2;
        const ny = rect.top + rect.height / 2;
        const dx = nx - cx;
        const dy = ny - cy;

        let primary = 0;
        let secondary = 0;

        if (e.key === 'ArrowRight') {
          if (dx <= 8) continue;
          primary = dx;
          secondary = Math.abs(dy);
        } else if (e.key === 'ArrowLeft') {
          if (dx >= -8) continue;
          primary = -dx;
          secondary = Math.abs(dy);
        } else if (e.key === 'ArrowDown') {
          if (dy <= 8) continue;
          primary = dy;
          secondary = Math.abs(dx);
        } else if (e.key === 'ArrowUp') {
          if (dy >= -8) continue;
          primary = -dy;
          secondary = Math.abs(dx);
        }

        // Strongly favor items aligned on the perpendicular axis (same row or column)
        const score = primary + secondary * 2.4;
        if (score < bestScore) {
          bestScore = score;
          bestCandidate = candidate;
        }
      }

      if (bestCandidate) {
        e.preventDefault();
        bestCandidate.focus({preventScroll: true});
        bestCandidate.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: 'smooth',
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack, disabled]);
}
