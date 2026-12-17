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

/** Holds time still while the calling overlay is open. */
export function useHoldClock(active = true) {
  useEffect(() => {
    if (!active) return;
    useClock.getState().hold();
    return () => useClock.getState().release();
  }, [active]);
}
