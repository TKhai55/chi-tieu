import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  onDelete: () => void;
  /** Called on a tap that was not part of a swipe. */
  onTap: () => void;
  /** Only one row stays open: the list passes which one. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ACTION_WIDTH = 84;
/** Dragging this far (fraction of the row width) deletes without tapping the button. */
const FULL_SWIPE = 0.6;
const DIRECTION_LOCK_PX = 8;

/**
 * iOS-style row: swipe left to reveal a red Delete button, or swipe all the way to delete.
 * Vertical drags are left to the page so scrolling keeps working.
 */
export default function SwipeRow({ children, onDelete, onTap, open, onOpenChange }: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    startX: number;
    startY: number;
    base: number;
    axis: 'x' | 'y' | null;
    moved: boolean;
  } | null>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!dragging) setOffset(open ? -ACTION_WIDTH : 0);
  }, [open, dragging]);

  function width() {
    return rowRef.current?.offsetWidth ?? 320;
  }

  function remove() {
    setRemoving(true);
    setOffset(-width());
    window.setTimeout(onDelete, 200);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = {
      startX: e.clientX,
      startY: e.clientY,
      base: open ? -ACTION_WIDTH : 0,
      axis: null,
      moved: false,
    };
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.axis === null) {
      if (Math.abs(dx) < DIRECTION_LOCK_PX && Math.abs(dy) < DIRECTION_LOCK_PX) return;
      d.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (d.axis === 'x') {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDragging(true);
      }
    }
    if (d.axis !== 'x') return;
    d.moved = true;
    // Follow the finger to the left; resist a little when pulling right past closed.
    const next = Math.min(d.base + dx, 0) + Math.max(d.base + dx, 0) * 0.2;
    setOffset(Math.max(next, -width()));
  }

  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (!d || d.axis !== 'x') return;
    setDragging(false);
    if (-offset > width() * FULL_SWIPE) remove();
    else onOpenChange(-offset > ACTION_WIDTH / 2);
  }

  function onClickCapture(e: React.MouseEvent) {
    // A swipe ends with a click event; don't treat it as a tap.
    if (dragging || drag.current?.moved || offset !== 0) {
      e.preventDefault();
      e.stopPropagation();
      if (!dragging && open) onOpenChange(false);
    }
  }

  const fullSwipe = -offset > width() * FULL_SWIPE;

  return (
    <div className={`swipe-row ${removing ? 'removing' : ''}`} ref={rowRef}>
      <button
        type="button"
        className={`swipe-action ${fullSwipe ? 'full' : ''}`}
        style={{ width: Math.max(-offset, ACTION_WIDTH) }}
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        onClick={remove}
      >
        <Trash2 size={20} aria-hidden="true" />
        <span>Xoá</span>
      </button>
      <div
        className={`swipe-content ${dragging ? 'dragging' : ''}`}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}
        onClick={onTap}
      >
        {children}
      </div>
    </div>
  );
}
