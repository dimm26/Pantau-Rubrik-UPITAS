import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { useFinePointer } from './useFinePointer.ts';

const SMOOTH_EASE = [0.16, 1, 0.3, 1] as const;

interface HmpgsdEmblemShowcaseProps {
  logoSrc: string;
  alt: string;
}

/**
 * Interactive official HMPGSD emblem displayed in the cyan hero band.
 * Features gentle idle float, soft white halo, and subtle 3D tilt on desktop hover.
 */
export function HmpgsdEmblemShowcase({ logoSrc, alt }: HmpgsdEmblemShowcaseProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const finePointer = useFinePointer();
  const reducedMotion = useReducedMotion();
  const enableTilt = finePointer && !reducedMotion;

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const sX = useSpring(rawX, { stiffness: 180, damping: 20, mass: 0.6 });
  const sY = useSpring(rawY, { stiffness: 180, damping: 20, mass: 0.6 });

  const rotateY = useTransform(sX, [-0.5, 0.5], [-10, 10]);
  const rotateX = useTransform(sY, [-0.5, 0.5], [10, -10]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enableTilt || e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    rawX.set(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) - 0.5);
    rawY.set(Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) - 0.5);
  };

  const handlePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="flex items-center justify-center [perspective:900px]"
    >
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
        animate={
          reducedMotion
            ? { opacity: 1, scale: 1 }
            : {
                opacity: 1,
                scale: 1,
                y: [0, -6, 0],
              }
        }
        transition={
          reducedMotion
            ? { duration: 0.2 }
            : {
                opacity: { duration: 0.6, ease: SMOOTH_EASE },
                scale: { duration: 0.6, ease: SMOOTH_EASE },
                y: { duration: 4.8, repeat: Infinity, ease: 'easeInOut' },
              }
        }
        style={enableTilt ? { rotateX, rotateY, transformStyle: 'preserve-3d' } : undefined}
        className="relative flex h-44 w-44 items-center justify-center overflow-hidden rounded-full bg-white p-5 shadow-[0_20px_50px_-18px_rgba(15,62,74,0.34)] ring-8 ring-white/30 sm:h-52 sm:w-52 sm:p-6 dark:bg-white dark:ring-white/15"
      >
        <img
          src={logoSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain mix-blend-multiply select-none"
        />
      </motion.div>
    </div>
  );
}

interface HeroWordRevealProps {
  text: string;
  className?: string;
}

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
              duration: 0.52,
              delay: 0.05 + idx * 0.06,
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
  const x = useSpring(rawX, { stiffness: 280, damping: 20, mass: 0.4 });
  const y = useSpring(rawY, { stiffness: 280, damping: 20, mass: 0.4 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    rawX.set(Math.max(-7, Math.min(7, dx * 0.22)));
    rawY.set(Math.max(-5, Math.min(5, dy * 0.26)));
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
      whileTap={disabled ? undefined : { scale: 0.96 }}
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

export function CountUpNumber({
  value,
  className = '',
  duration = 0.9,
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

export function RevealBlock({
  children,
  delay = 0,
  y = 18,
  className = '',
}: RevealBlockProps) {
  const reducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.48, delay, ease: SMOOTH_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
