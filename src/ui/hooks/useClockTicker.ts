import { useEffect } from 'react';
import { useClock } from '../../store/clock';

/** Drives the live calendar while a game is on screen. */
export function useClockTicker(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      useClock.getState().tick(now - last);
      last = now;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
}
