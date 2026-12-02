"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export const actionMenuItemClass = "block w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-ink hover:bg-panel focus-visible:bg-panel focus-visible:outline-none aria-disabled:opacity-50";

export function ActionMenu({ label, menuLabel, children, triggerRef, className = "" }: {
  label: string;
  menuLabel: string;
  children: ReactNode;
  className?: string;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const ownTrigger = useRef<HTMLButtonElement>(null);
  const trigger = triggerRef ?? ownTrigger;
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const focusLast = useRef(false);

  function closeAndFocus() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    if (items?.length) items[focusLast.current ? items.length - 1 : 0].focus();

    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false);
    }

    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  return (
    <div
      ref={wrap}
      className={`relative shrink-0 ${className}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <div className="flex justify-end">
        <button
          ref={trigger}
          type="button"
          className="grid size-11 place-items-center rounded-full border border-card-edge text-ink hover:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => {
            focusLast.current = false;
            setOpen(!open);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && open) {
              event.preventDefault();
              closeAndFocus();
              return;
            }
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            focusLast.current = event.key === "ArrowUp";
            setOpen(true);
          }}
        >
          <span aria-hidden="true" className="text-xl leading-none">⋯</span>
        </button>
      </div>
      {open ? (
        <div
          id={menuId}
          ref={menu}
          role="menu"
          aria-label={menuLabel}
          className="absolute right-0 z-30 mt-2 max-h-[min(20rem,50dvh)] w-[min(16rem,calc(100vw-4rem))] overflow-y-auto rounded-xl border border-card-edge bg-card p-1.5 shadow-[0_16px_40px_rgba(42,12,25,0.16)]"
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("a[href], [data-dismiss-menu]")) closeAndFocus();
          }}
          onKeyDown={(event) => {
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
            const current = items.indexOf(document.activeElement as HTMLElement);
            if (event.key === "Escape" || (event.key === "Tab" && event.shiftKey)) {
              event.preventDefault();
              event.stopPropagation();
              closeAndFocus();
            } else if (event.key === "Home" || event.key === "End") {
              event.preventDefault();
              items[event.key === "Home" ? 0 : items.length - 1]?.focus();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const offset = event.key === "ArrowDown" ? 1 : -1;
              items[(current + offset + items.length) % items.length]?.focus();
            }
          }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
