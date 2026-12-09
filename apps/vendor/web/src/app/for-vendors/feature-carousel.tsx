"use client";

import { useId, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import styles from "./feature-carousel.module.css";

export type FeatureSlide = {
  label: string;
  title: ReactNode;
  description: string;
  eyebrow?: string;
  detail?: ReactNode;
  tone?: "cream" | "maroon";
  image: {
    file: string;
    alt: string;
    preview: [width: number, height: number];
    expanded: [width: number, height: number];
    crop?: CSSProperties;
  };
};

const control = "border border-[#cdbdab] bg-(--l-paper) text-(--l-maroon) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--l-maroon)";

function Screenshot({ image }: { image: FeatureSlide["image"] }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- shared local static export asset
    <img
      src={`/app/img/for-vendors/${image.file}.png`}
      alt={image.alt}
      className="pointer-events-none absolute inset-0 size-full max-w-none"
      style={image.crop}
      loading="lazy"
      decoding="async"
    />
  );
}

export function FeatureCarousel({
  label,
  slides,
  active,
  onChange,
}: {
  label: string;
  slides: FeatureSlide[];
  active: number;
  onChange: (index: number) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = slides[active];
  const [expandedWidth, expandedHeight] = current.image.expanded;
  const last = slides.length - 1;

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = (index + last) % slides.length;
        break;
      case "ArrowRight":
        next = (index + 1) % slides.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    onChange(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-center gap-3 px-(--l-pad) lg:min-h-14">
        <button
          type="button"
          aria-label="Previous feature"
          disabled={active === 0}
          className={`${control} order-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-2xl leading-none disabled:cursor-default disabled:opacity-35 sm:order-none`}
          onClick={() => onChange(active - 1)}
        >
          ‹
        </button>
        <div role="tablist" aria-label={label} className="flex w-full flex-wrap justify-center gap-2 sm:w-auto sm:gap-3">
          {slides.map((slide, index) => (
            <button
              key={slide.label}
              ref={(element) => { tabs.current[index] = element; }}
              id={`${id}-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-controls={`${id}-panel-${index}`}
              tabIndex={index === active ? 0 : -1}
              className={`${control} cursor-pointer whitespace-nowrap rounded-full px-4 py-3 text-[13px] leading-[normal] aria-selected:bg-(--l-maroon) aria-selected:text-(--l-ground) lg:px-[18px]`}
              onClick={() => onChange(index)}
              onKeyDown={(event) => handleTabKey(event, index)}
            >
              <span aria-hidden="true">0{index + 1}&nbsp; </span>{slide.label}<span aria-hidden="true">&nbsp; →</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Next feature"
          disabled={active === last}
          className={`${control} order-4 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-2xl leading-none disabled:cursor-default disabled:opacity-35 sm:order-none`}
          onClick={() => onChange(active + 1)}
        >
          ›
        </button>
        <p className="order-3 text-center text-xs text-(--l-ink-soft) sm:order-none" aria-live="polite">
          <span className="hidden lg:inline">Click side cards to browse · </span>
          <span className="lg:hidden">Select an image to enlarge · </span>
          <span className="hidden lg:inline">Click images to enlarge · </span>
          {active + 1} / {slides.length}
        </p>
      </div>

      <div className={styles.viewport}>
        <div className={styles.track} style={{ "--active-slide": active } as CSSProperties}>
          {slides.map((slide, index) => {
            const selected = index === active;
            const [width, height] = slide.image.preview;
            const tone = slide.tone === "maroon" ? "bg-(--l-maroon) text-(--l-blush)" :
              slide.tone === "cream" ? "bg-(--l-ground) text-(--l-ink-soft)" :
                "bg-(--l-paper) text-(--l-ink-soft)";
            return (
              <div key={slide.label} className={`relative overflow-hidden rounded-[10.5px] ${tone}`}>
                <div
                  id={`${id}-panel-${index}`}
                  role="tabpanel"
                  aria-labelledby={`${id}-tab-${index}`}
                  aria-hidden={!selected}
                  inert={!selected}
                  className={styles.slide}
                >
                  <div className="flex min-w-0 flex-col gap-[18px]">
                    {slide.eyebrow && (
                      <p className={`text-[11px] leading-4 ${slide.tone === "maroon" ? "text-(--l-gold-pale)" : "text-[#946620]"}`}>
                        {slide.eyebrow}
                      </p>
                    )}
                    <h3 className={`l-serif text-[32px] font-medium leading-[1.11] lg:text-[36px] ${slide.tone === "maroon" ? "text-(--l-ground)" : "text-(--l-maroon)"}`}>
                      {slide.title}
                    </h3>
                    <p className="text-base leading-6">{slide.description}</p>
                    {slide.detail}
                  </div>
                  <div className="grid min-w-0 place-items-center">
                    <button
                      type="button"
                      aria-label={`Enlarge ${slide.label} screenshot`}
                      aria-haspopup="dialog"
                      className={`relative cursor-zoom-in overflow-hidden rounded-[10px] border border-[#d3bfae] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--l-gold) ${styles.preview}`}
                      style={{ aspectRatio: `${width} / ${height}`, "--preview-width": `${width / 664 * 100}%` } as CSSProperties}
                      onClick={() => dialog.current?.showModal()}
                    >
                      <Screenshot image={slide.image} />
                    </button>
                  </div>
                </div>
                {Math.abs(index - active) === 1 && (
                  <button
                    type="button"
                    aria-hidden="true"
                    tabIndex={-1}
                    aria-label={`Show ${slide.label}`}
                    className="absolute inset-0 hidden cursor-pointer lg:block"
                    onClick={() => onChange(index)}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby={`${id}-image-title`}
        className={`overscroll-contain rounded-2xl bg-(--l-paper) text-(--l-maroon) ${styles.dialog}`}
        style={{ "--dialog-width": `${expandedWidth + 40}px`, "--image-ratio": expandedWidth / expandedHeight } as CSSProperties}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="flex flex-col gap-3 p-5 pt-3">
          <div className="flex items-center justify-between gap-3">
            <h4 id={`${id}-image-title`} className="l-serif text-[24px] font-medium leading-none sm:text-[30px]">
              {current.label}
            </h4>
            <button
              type="button"
              className={`${control} min-h-11 shrink-0 cursor-pointer rounded-full px-4 text-sm`}
              onClick={() => dialog.current?.close()}
            >
              Close ×
            </button>
          </div>
          <div className="relative overflow-hidden rounded-[10px] border border-[#d3bfae]" style={{ aspectRatio: `${expandedWidth} / ${expandedHeight}` }}>
            <Screenshot image={current.image} />
          </div>
        </div>
      </dialog>
    </div>
  );
}
