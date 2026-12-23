import { useLayoutEffect, useRef } from 'react';
export function useCategoryAutoScroll(
  dragging: boolean,
  drag: { current: unknown },
  highlight: (id: string) => void,
) {
  const point = useRef({ clientX: 0, clientY: 0 });
  const listRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    if (!dragging || !listRef.current) return;
    const list = listRef.current;
    const parents: Element[] = [];
    for (let el: Element | null = list; el; el = el.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(el).overflowY)) parents.push(el);
    }
    const root = document.scrollingElement;
    if (root && !parents.includes(root)) parents.push(root);
    let frame = 0;
    let last = performance.now();
    function scroll(now: number) {
      if (!drag.current) return;
      const y = point.current.clientY;
      const delta = Math.min(32, now - last);
      last = now;
      for (const el of parents) {
        if (el.scrollHeight <= el.clientHeight) continue;
        const box = el.getBoundingClientRect();
        const top = el === root ? 0 : Math.max(0, box.top);
        const bottom = el === root ? innerHeight : Math.min(innerHeight, box.bottom);
        const edge = Math.min(76, (bottom - top) / 4);
        const speed = y > bottom - edge ? 1 : y < top + edge ? -1 : 0;
        if (!speed) continue;
        const before = el.scrollTop;
        el.scrollTop += speed * delta * 0.52;
        if (before !== el.scrollTop) {
          const row = document.elementFromPoint(point.current.clientX, y)?.closest<HTMLElement>('[data-category]');
          highlight(row && list.contains(row) ? (row.dataset.id ?? '') : '');
          break;
        }
      }
      frame = requestAnimationFrame(scroll);
    }
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [dragging, drag, highlight]);
  return { point, listRef };
}
