import { useRef, type ReactNode } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { useFinePointer } from './motion/useFinePointer.ts';

interface InteractiveCardProps {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
}

/**
 * Motion-powered interactive rubric card:
 * - Lifts cleanly on hover (desktop only)
 * - Subtle 3D tilt following cursor with smooth spring return
 * - Traveling gold & crimson spotlight overlay tracking cursor position
 * Disabled on mobile/touch devices and when prefers-reduced-motion is active.
 */
export function InteractiveCard({
  children,
  className = '',
  maxTilt = 4,
}: InteractiveCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const finePointer = useFinePointer();
  const reducedMotion = useReducedMotion();
  const enabled = finePointer && !reducedMotion;

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const spotRawX = useMotionValue(50);
  const spotRawY = useMotionValue(50);
  const spotOpacityRaw = useMotionValue(0);

  const springCfg = { stiffness: 210, damping: 22, mass: 0.55 };
  const sX = useSpring(rawX, springCfg);
  const sY = useSpring(rawY, springCfg);
  const spotX = useSpring(spotRawX, { stiffness: 240, damping: 28 });
  const spotY = useSpring(spotRawY, { stiffness: 240, damping: 28 });
  const spotOpacity = useSpring(spotOpacityRaw, { stiffness: 260, damping: 30 });

  const rotateY = useTransform(sX, [-0.5, 0.5], [-maxTilt, maxTilt]);
  const rotateX = useTransform(sY, [-0.5, 0.5], [maxTilt, -maxTilt]);

  const spotlightBg = useMotionTemplate`radial-gradient(300px circle at ${spotX}% ${spotY}%, rgba(229, 181, 59, 0.22), rgba(185, 28, 28, 0.1) 42%, transparent 74%)`;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

    rawX.set(px - 0.5);
    rawY.set(py - 0.5);
    spotRawX.set(px * 100);
    spotRawY.set(py * 100);
    spotOpacityRaw.set(1);
  };

  const handlePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
    spotOpacityRaw.set(0);
  };

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="h-full [perspective:950px]"
    >
      <motion.div
        style={
          enabled
            ? {
                rotateX,
                rotateY,
                transformStyle: 'preserve-3d',
              }
            : undefined
        }
        whileHover={
          enabled
            ? {
                y: -6,
                transition: { type: 'spring', stiffness: 320, damping: 24 },
              }
            : undefined
        }
        className={`relative h-full overflow-hidden transition-[border-color,box-shadow] duration-200 hover:shadow-[0_18px_38px_-18px_rgba(184,134,11,0.3)] dark:hover:shadow-[0_20px_42px_-18px_rgba(229,181,59,0.22)] ${className}`}
      >
        {enabled && (
          <motion.div
            aria-hidden="true"
            style={{
              background: spotlightBg,
              opacity: spotOpacity,
            }}
            className="pointer-events-none absolute inset-0 z-0 rounded-[inherit]"
          />
        )}
        <div className="relative z-10 h-full">{children}</div>
      </motion.div>
    </div>
  );
}
