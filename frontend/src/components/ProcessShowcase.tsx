import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import harvestImage from "../assets/images/process/harvest.webp";
import washSortImage from "../assets/images/process/wash-sort.webp";
import coldPressImage from "../assets/images/process/cold-press.webp";
import bottlingImage from "../assets/images/process/bottling.webp";

gsap.registerPlugin(ScrollTrigger);

const PROCESS_STEPS = [
  { step: "01", title: "HARVEST", image: harvestImage, alt: "Citrus harvest at first light" },
  { step: "02", title: "WASH & SORT", image: washSortImage, alt: "Citrus wash and sort conveyor" },
  { step: "03", title: "COLD PRESS", image: coldPressImage, alt: "Cold press orange juice production" },
  { step: "04", title: "BOTTLE", image: bottlingImage, alt: "Orange juice bottling line" },
] as const;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function ProcessShowcase() {
  const sectionRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);

  const getCards = () =>
    cardRefs.current.filter((card): card is HTMLButtonElement => Boolean(card));

  // Straight, front-facing entrance from left to right on scroll.
  useEffect(() => {
    const section = sectionRef.current;
    const row = rowRef.current;
    const cards = getCards();

    if (!section || !row || cards.length === 0) return;

    if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      gsap.set(cards, { opacity: 1, y: 0 });
      return;
    }

    const context = gsap.context(() => {
      gsap.fromTo(
        cards,
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 0.6,
          ease: "power3.out",
          stagger: 0.12,
          scrollTrigger: {
            trigger: row,
            start: "top 88%",
            once: true,
          },
        },
      );
    }, section);

    return () => context.revert();
  }, []);

  // Flat, straight-facing focus state. No rotation or Y-axis tilt at any point.
  useEffect(() => {
    if (!hasInteracted) return;

    const section = sectionRef.current;
    const cards = getCards();

    if (!section || cards.length === 0) return;

    if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      gsap.set(cards, { rotateY: 0, rotation: 0, scale: 1, y: 0, opacity: 1 });
      return;
    }

    const tweens = cards.map((item, index) => {
      if (activeIndex < 0) {
        return gsap.to(item, {
          rotateY: 0,
          rotation: 0,
          scale: 1,
          y: 0,
          opacity: 1,
          duration: 0.4,
          ease: "power2.out",
        });
      }

      const isSelected = index === activeIndex;
      return gsap.to(item, {
        rotateY: 0,
        rotation: 0,
        scale: isSelected ? 1.05 : 0.97,
        y: isSelected ? -10 : 0,
        opacity: isSelected ? 1 : 0.85,
        duration: 0.4,
        ease: "power2.out",
      });
    });

    return () => {
      tweens.forEach((tween) => tween.kill());
    };
  }, [activeIndex, hasInteracted]);

  const activate = (index: number) => {
    setHasInteracted(true);
    setActiveIndex(index);
  };

  return (
    <section ref={sectionRef} className="mt-20" aria-labelledby="process-showcase-title">
      <div className="mx-auto max-w-[1400px] px-6">
        <div className="mx-auto max-w-2xl text-center">
          <div className="eyebrow justify-center">
            <span className="eyebrow-light" />
            PRODUCTION PROCESS
          </div>
          <h2
            id="process-showcase-title"
            className="mt-3 font-display text-3xl font-bold tracking-tight text-[#111622] dark:text-[#F8FAFC] sm:text-4xl"
          >
            From harvest to bottle.
          </h2>
        </div>
      </div>

      <div
        ref={rowRef}
        className="mx-auto max-w-[1400px] overflow-x-auto px-6 py-24"
        onMouseLeave={() => {
          setHasInteracted(true);
          setActiveIndex(-1);
        }}
      >
        <div className="mx-auto flex w-max flex-row items-center justify-center gap-7">
          {PROCESS_STEPS.map((process, index) => (
            <button
              key={process.step}
              ref={(element) => {
                cardRefs.current[index] = element;
              }}
              type="button"
              className="process-card group relative flex aspect-[3/4] w-[280px] flex-none flex-col overflow-hidden rounded-2xl border border-[#222C40] bg-[#111622] text-left shadow-[0_22px_60px_-24px_rgba(0,0,0,0.65)] transition-colors duration-300 hover:border-[#EAB308]/70 focus-visible:border-[#EAB308] focus-visible:outline-none sm:w-[300px] lg:w-[320px]"
              onMouseEnter={() => activate(index)}
              onFocus={() => activate(index)}
              onClick={() => activate(index)}
              aria-pressed={activeIndex === index}
              aria-label={`${process.step} ${process.title}`}
            >
              <div className="relative h-[84%] w-full shrink-0 overflow-hidden rounded-t-2xl bg-[#090C12]">
                <img
                  src={process.image}
                  alt={process.alt}
                  loading="lazy"
                  className="h-full w-full scale-110 object-cover transition-transform duration-700 ease-out group-hover:scale-[1.14]"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090C12]/45 via-transparent to-transparent"
                />
              </div>

              <div className="flex h-[16%] shrink-0 items-center gap-3 border-t border-[#222C40] bg-[#111622] px-5">
                <span className="text-[11px] font-bold tracking-[0.2em] text-[#EAB308]">
                  {process.step}
                </span>
                <span aria-hidden="true" className="h-3.5 w-px bg-[#222C40]" />
                <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-[#F8FAFC]">
                  {process.title}
                </h3>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
