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
  accent?: 'teal' | 'rose';
  maxTilt?: number;
}

/**
 * HMPGSD XIII interactive card with:
 * - Soft spring lift on hover
 * - Subtle 3D tilt following pointer on desktop
 * - Gentle teal or dusty rose light sheen following cursor
 * Disabled on touch devices and when prefers-reduced-motion is active.
 */
export function InteractiveCard({
  children,
  className = '',
  accent = 'teal',
  maxTilt = 3.5,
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

  const springCfg = { stiffness: 220, damping: 24, mass: 0.55 };
  const sX = useSpring(rawX, springCfg);
  const sY = useSpring(rawY, springCfg);
  const spotX = useSpring(spotRawX, { stiffness: 250, damping: 28 });
  const spotY = useSpring(spotRawY, { stiffness: 250, damping: 28 });
  const spotOpacity = useSpring(spotOpacityRaw, { stiffness: 260, damping: 30 });

  const rotateY = useTransform(sX, [-0.5, 0.5], [-maxTilt, maxTilt]);
  const rotateX = useTransform(sY, [-0.5, 0.5], [maxTilt, -maxTilt]);

  const spotlightBg = useMotionTemplate`radial-gradient(280px circle at ${spotX}% ${spotY}%, ${
    accent === 'rose' ? 'rgba(216, 126, 167, 0.16)' : 'rgba(99, 186, 201, 0.18)'
  }, transparent 72%)`;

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
                y: -5,
                transition: { type: 'spring', stiffness: 360, damping: 24 },
              }
            : undefined
        }
        whileTap={{
          scale: 0.985,
          transition: { duration: 0.12 },
        }}
        className={`relative h-full overflow-hidden transition-[border-color,box-shadow] duration-200 ${
          accent === 'rose'
            ? 'hover:shadow-[0_16px_34px_-18px_rgba(216,126,167,0.48)] dark:hover:shadow-[0_18px_36px_-18px_rgba(216,126,167,0.28)]'
            : 'hover:shadow-[0_16px_34px_-18px_rgba(46,139,155,0.42)] dark:hover:shadow-[0_18px_36px_-18px_rgba(99,186,201,0.25)]'
        } ${className}`}
      >
        {/* Top accent bar matching screenshot card aesthetic */}
        <div
          aria-hidden="true"
          className={`h-[4px] w-full ${
            accent === 'rose' ? 'bg-[#D87EA7]' : 'bg-[#63BAC9]'
          }`}
        />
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
        <div className="relative z-10 h-[calc(100%-4px)]">{children}</div>
      </motion.div>
    </div>
  );
}
