import { useEffect, useState } from 'react';

/**
 * Returns true only on devices with a fine pointer and hover capability (desktop mouse/trackpad).
 * Used to disable cursor-reactive tilt, parallax, magnetic, and spotlight effects on mobile/touch.
 */
export function useFinePointer(): boolean {
  const [isFine, setIsFine] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setIsFine(mq.matches);
    update();
    if (mq.addEventListener) {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  return isFine;
}
