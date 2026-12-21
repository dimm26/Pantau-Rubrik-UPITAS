import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  animate,
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { useFinePointer } from './useFinePointer.ts';

const SMOOTH_EASE = [0.16, 1, 0.3, 1] as const;

interface GedungIsolaShowcaseProps {
  src: string;
  alt: string;
  title: string;
  subtitle: string;
  imgFailed: boolean;
  onImgError: () => void;
}

/**
 * Gedung Isola hero showcase with:
 * - Page-load gentle zoom-out (1.1 -> 1.0)
 * - Scroll-linked vertical parallax (photo moves slower than page)
 * - Cursor-reactive 3D tilt (max 8 deg) with smooth spring return
 * - Opposing cursor parallax on the photo (~15px) inside an oversized frame (no blank edges)
 * - Same-direction cursor parallax on the caption for depth separation
 * - Moving gold light glare tracking the cursor
 * All cursor effects are disabled on touch devices and when prefers-reduced-motion is active.
 */
export function GedungIsolaShowcase({
  src,
  alt,
  title,
  subtitle,
  imgFailed,
  onImgError,
}: GedungIsolaShowcaseProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const finePointer = useFinePointer();
  const reducedMotion = useReducedMotion();
  const enableCursor = finePointer && !reducedMotion;

  // Scroll parallax: photo drifts gently downward as user scrolls past the hero
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end start'],
  });
  const scrollImgY = useTransform(scrollYProgress, [0, 1], [0, 44]);

  // Pointer-driven motion values (normalized -0.5 to 0.5)
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const glareRawX = useMotionValue(50);
  const glareRawY = useMotionValue(50);
  const glareOpacityRaw = useMotionValue(0);

  const springConfig = { stiffness: 180, damping: 20, mass: 0.6 };
  const sX = useSpring(rawX, springConfig);
  const sY = useSpring(rawY, springConfig);
  const glareX = useSpring(glareRawX, { stiffness: 220, damping: 26 });
  const glareY = useSpring(glareRawY, { stiffness: 220, damping: 26 });
  const glareOpacity = useSpring(glareOpacityRaw, { stiffness: 240, damping: 28 });

  // 3D tilt (max 8 degrees)
  const rotateY = useTransform(sX, [-0.5, 0.5], [-8, 8]);
  const rotateX = useTransform(sY, [-0.5, 0.5], [8, -8]);

  // Photo parallax opposite to cursor (~15px)
  const imgX = useTransform(sX, [-0.5, 0.5], [15, -15]);
  const imgY = useTransform(sY, [-0.5, 0.5], [15, -15]);

  // Caption parallax in the same direction as cursor (~10px / 8px)
  const captionX = useTransform(sX, [-0.5, 0.5], [-10, 10]);
  const captionY = useTransform(sY, [-0.5, 0.5], [-8, 8]);

  // Gold reflection tracking cursor
  const glareBackground = useMotionTemplate`radial-gradient(420px circle at ${glareX}% ${glareY}%, rgba(255, 224, 130, 0.44), rgba(212, 160, 23, 0.22) 34%, rgba(185, 28, 28, 0.08) 58%, transparent 76%)`;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enableCursor || e.pointerType !== 'mouse') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

    rawX.set(px - 0.5);
    rawY.set(py - 0.5);
    glareRawX.set(px * 100);
    glareRawY.set(py * 100);
    glareOpacityRaw.set(1);
  };

  const handlePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
    glareOpacityRaw.set(0);
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="h-full min-h-[280px] [perspective:1100px] lg:min-h-full"
    >
      <motion.div
        style={
          enableCursor
            ? {
                rotateX,
                rotateY,
                transformStyle: 'preserve-3d',
              }
            : undefined
        }
        className="relative h-full min-h-[280px] w-full overflow-hidden rounded-2xl border border-[#E6DDD8] bg-white shadow-[0_18px_45px_-22px_rgba(142,21,21,0.28)] dark:border-[#31262A] dark:bg-[#1A1416] dark:shadow-[0_20px_50px_-22px_rgba(0,0,0,0.7)] lg:min-h-full"
      >
        {/* Oversized photo layer so cursor + scroll parallax never expose blank edges */}
        <motion.div
          style={
            reducedMotion
              ? undefined
              : {
                  x: enableCursor ? imgX : 0,
                  y: scrollImgY,
                }
          }
          className="absolute -inset-[12%] h-[124%] w-[124%]"
        >
          <motion.div
            style={enableCursor ? { y: imgY } : undefined}
            className="h-full w-full"
          >
            {!imgFailed ? (
              <motion.img
                src={src}
                alt={alt}
                referrerPolicy="no-referrer"
                onError={onImgError}
                initial={reducedMotion ? false : { scale: 1.1 }}
                animate={{ scale: 1 }}
                transition={{ duration: 1.15, ease: SMOOTH_EASE }}
                className="h-full w-full object-cover will-change-transform"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#8E1515] via-[#B91C1C] to-[#B8860B] p-8 text-white">
                <div className="text-center">
                  <p className="font-display text-2xl font-bold">Gedung Bumi Siliwangi</p>
                  <p className="mt-1 text-sm text-white/85">Universitas Pendidikan Indonesia</p>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>

        {/* Gold light reflection tracking the cursor over the photo */}
        {enableCursor && (
          <motion.div
            aria-hidden="true"
            style={{
              background: glareBackground,
              opacity: glareOpacity,
            }}
            className="pointer-events-none absolute inset-0 z-10 mix-blend-screen"
          />
        )}

        {/* Measured contrast scrim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-32 bg-gradient-to-t from-[#120A0B]/85 via-[#120A0B]/40 to-transparent"
        />

        {/* Gold corner accent line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] bg-gradient-to-r from-[#B91C1C] via-[#D4A017] to-[#B91C1C]"
        />

        {/* Caption shifting in the same direction as the cursor */}
        <motion.div
          style={enableCursor ? { x: captionX, y: captionY } : undefined}
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-5 text-white"
        >
          <p className="font-display text-sm font-bold tracking-tight">{title}</p>
          <p className="mt-0.5 text-xs text-white/80">{subtitle}</p>
        </motion.div>
      </motion.div>
    </div>
  );
}

interface CourtyardShowcaseProps {
  src: string;
  alt: string;
  title: string;
  subtitle: string;
  imgFailed: boolean;
  onImgError: () => void;
}

/**
 * Secondary campus photo card with subtle scroll parallax, gentle 3D tilt, and gold sheen.
 */
export function CourtyardShowcase({
  src,
  alt,
  title,
  subtitle,
  imgFailed,
  onImgError,
}: CourtyardShowcaseProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const finePointer = useFinePointer();
  const reducedMotion = useReducedMotion();
  const enableCursor = finePointer && !reducedMotion;

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'end start'],
  });
  const scrollImgY = useTransform(scrollYProgress, [0, 1], [-18, 18]);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const glareRawX = useMotionValue(50);
  const glareRawY = useMotionValue(50);
  const glareOpacityRaw = useMotionValue(0);

  const springCfg = { stiffness: 180, damping: 22, mass: 0.6 };
  const sX = useSpring(rawX, springCfg);
  const sY = useSpring(rawY, springCfg);
  const glareX = useSpring(glareRawX, { stiffness: 220, damping: 26 });
  const glareY = useSpring(glareRawY, { stiffness: 220, damping: 26 });
  const glareOpacity = useSpring(glareOpacityRaw, { stiffness: 240, damping: 28 });

  const rotateY = useTransform(sX, [-0.5, 0.5], [-5, 5]);
  const rotateX = useTransform(sY, [-0.5, 0.5], [5, -5]);
  const glareBackground = useMotionTemplate`radial-gradient(300px circle at ${glareX}% ${glareY}%, rgba(255, 224, 130, 0.34), rgba(212, 160, 23, 0.14) 40%, transparent 74%)`;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enableCursor || e.pointerType !== 'mouse') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    rawX.set(px - 0.5);
    rawY.set(py - 0.5);
    glareRawX.set(px * 100);
    glareRawY.set(py * 100);
    glareOpacityRaw.set(1);
  };

  const handlePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
    glareOpacityRaw.set(0);
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="h-full min-h-[208px] [perspective:1000px]"
    >
      <motion.div
        style={enableCursor ? { rotateX, rotateY, transformStyle: 'preserve-3d' } : undefined}
        className="relative h-full min-h-[208px] w-full overflow-hidden rounded-xl border border-[#E6DDD8] bg-white dark:border-[#31262A] dark:bg-[#1A1416]"
      >
        <motion.div
          style={reducedMotion ? undefined : { y: scrollImgY }}
          className="absolute -inset-[10%] h-[120%] w-[120%]"
        >
          {!imgFailed ? (
            <img
              src={src}
              alt={alt}
              referrerPolicy="no-referrer"
              onError={onImgError}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#B8860B] to-[#8E1515] p-6 text-white">
              <span className="font-display text-lg font-bold">Kampus Bumi Siliwangi</span>
            </div>
          )}
        </motion.div>

        {enableCursor && (
          <motion.div
            aria-hidden="true"
            style={{ background: glareBackground, opacity: glareOpacity }}
            className="pointer-events-none absolute inset-0 z-10 mix-blend-screen"
          />
        )}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-24 bg-gradient-to-t from-[#120A0B]/80 to-transparent"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-4 text-white">
          <p className="text-xs font-semibold">{title}</p>
          <p className="mt-0.5 text-[11px] text-white/80">{subtitle}</p>
        </div>
      </motion.div>
    </div>
  );
}

interface HeroWordRevealProps {
  text: string;
  className?: string;
}

/**
 * Splits headline into words that slide up smoothly one by one on page load.
 */
export function HeroWordReveal({ text, className = '' }: HeroWordRevealProps) {
  const reducedMotion = useReducedMotion();
  const words = text.split(' ');

  return (
    <h1 className={className} aria-label={text}>
      {words.map((word, idx) => (
        <span
          key={`${word}-${idx}`}
          className="mr-[0.26em] inline-block overflow-hidden pb-[0.06em] align-top last:mr-0"
          aria-hidden="true"
        >
          <motion.span
            className="inline-block will-change-transform"
            initial={reducedMotion ? false : { opacity: 0, y: '105%' }}
            animate={{ opacity: 1, y: '0%' }}
            transition={{
              duration: 0.56,
              delay: 0.06 + idx * 0.065,
              ease: SMOOTH_EASE,
            }}
          >
            {word}
          </motion.span>
        </span>
      ))}
    </h1>
  );
}

interface MagneticButtonProps {
  children: ReactNode;
  disabled?: boolean;
  className?: string;
}

/**
 * Magnetic wrapper that softly attracts the primary CTA button toward the cursor.
 * Disabled on mobile/touch devices, when disabled, and under prefers-reduced-motion.
 */
export function MagneticButton({
  children,
  disabled = false,
  className = '',
}: MagneticButtonProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const finePointer = useFinePointer();
  const reducedMotion = useReducedMotion();
  const enabled = finePointer && !reducedMotion && !disabled;

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, { stiffness: 260, damping: 18, mass: 0.4 });
  const y = useSpring(rawY, { stiffness: 260, damping: 18, mass: 0.4 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    rawX.set(Math.max(-9, Math.min(9, dx * 0.28)));
    rawY.set(Math.max(-7, Math.min(7, dy * 0.34)));
  };

  const handlePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <motion.div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={enabled ? { x, y } : undefined}
      className={`inline-flex ${className}`}
    >
      {children}
    </motion.div>
  );
}

interface CountUpNumberProps {
  value: number;
  className?: string;
  duration?: number;
}

/**
 * Counts up smoothly from 0 to target value when visible and when async stats resolve.
 */
export function CountUpNumber({
  value,
  className = '',
  duration = 1.0,
}: CountUpNumberProps) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const isInView = useInView(ref, { once: true, amount: 'some' });
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (reducedMotion) {
      setDisplay(value);
      return;
    }
    if (!isInView) return;
    const controls = animate(0, value, {
      duration,
      ease: SMOOTH_EASE,
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [value, isInView, reducedMotion, duration]);

  return (
    <p ref={ref} className={className} aria-label={String(value)}>
      {reducedMotion ? value : display}
    </p>
  );
}

interface RevealBlockProps {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}

/**
 * Scroll-triggered fade-up block using viewport={{ once: true, amount: 'some' }}.
 */
export function RevealBlock({
  children,
  delay = 0,
  y = 24,
  className = '',
}: RevealBlockProps) {
  const reducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.58, delay, ease: SMOOTH_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
