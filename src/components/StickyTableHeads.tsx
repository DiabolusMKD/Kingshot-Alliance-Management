'use client';

import { useEffect } from 'react';

/**
 * Tables scroll inside their own box with a sticky header. The box's scrollbar would normally
 * run the full height, leaving an empty strip beside the header. This marks every such box with
 * `data-sticky-head` and gives it the header's height and color, so globals.css can start the
 * scrollbar below the header and paint the strip beside it in the header's color.
 */

const ATTRIBUTE = 'data-sticky-head';

const scrollBoxOf = (table: HTMLElement): HTMLElement | null => {
  for (let el = table.parentElement; el && el !== document.body; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === 'auto' || overflowY === 'scroll') return el;
  }
  return null;
};

const update = () => {
  document.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
    const thead = table.tHead;
    const box = scrollBoxOf(table);
    if (!thead || !box) return;
    const th = thead.querySelector('th');
    if (!th) return;
    const sticky = getComputedStyle(th).position === 'sticky' || getComputedStyle(thead).position === 'sticky';
    if (!sticky) return;

    const height = `${thead.getBoundingClientRect().height}px`;
    const cellBg = getComputedStyle(th).backgroundColor;
    const bg = cellBg === 'rgba(0, 0, 0, 0)' || cellBg === 'transparent'
      ? getComputedStyle(thead).backgroundColor
      : cellBg;

    if (box.style.getPropertyValue('--thead-height') !== height) box.style.setProperty('--thead-height', height);
    if (box.style.getPropertyValue('--thead-bg') !== bg) box.style.setProperty('--thead-bg', bg);
    if (!box.hasAttribute(ATTRIBUTE)) box.setAttribute(ATTRIBUTE, '');
  });
};

export function StickyTableHeads() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    schedule();
    // Tables appear and change as pages load data, filter and switch views
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);

    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return null;
}
