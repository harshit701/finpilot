import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

interface Placement {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

const GAP = 6;
const EDGE = 8;

/**
 * A floating panel anchored under (or, when there is no room, over) an
 * element. It is rendered in a portal, so a dialog that scrolls or clips its
 * content never cuts it off.
 */
export function Popover({
  anchor,
  onClose,
  children,
  id,
  className,
  matchWidth = true,
  minWidth,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  id?: string;
  className?: string;
  matchWidth?: boolean;
  minWidth?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const a = anchor.current;
      const p = ref.current;
      if (!a || !p) return;
      const r = a.getBoundingClientRect();
      const width = Math.max(matchWidth ? r.width : 0, minWidth ?? 0);
      const natural = p.scrollHeight;
      const below = window.innerHeight - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const flip = natural > below && above > below;
      const maxHeight = Math.max(120, flip ? above : below);
      const height = Math.min(natural, maxHeight);
      const left = Math.min(Math.max(EDGE, r.left), Math.max(EDGE, window.innerWidth - width - EDGE));
      setPlace({
        top: flip ? r.top - GAP - height : r.bottom + GAP,
        left,
        width,
        maxHeight,
      });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [anchor, matchWidth, minWidth]);

  useLayoutEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      className={`popover ${className ?? ''}`}
      style={
        place
          ? { top: place.top, left: place.left, width: place.width, maxHeight: place.maxHeight }
          : { top: 0, left: 0, visibility: 'hidden' }
      }
      // A click here must not reach a dialog backdrop behind the portal.
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}
