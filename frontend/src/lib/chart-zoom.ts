/** Merge rapid wheel or keyboard zoom into one interruptible animation per chart.
 * KLineChart starts a separate animation for each nonzero duration. Apply only
 * the newly earned part on each display frame, with engine animation disabled. */
type Point = { x: number; y: number };
export function chartZoom(
  apply: (factor: number, anchor?: Point) => void,
  reduced: () => boolean,
  clock = {
    now: () => performance.now(),
    request: (fn: FrameRequestCallback) => requestAnimationFrame(fn),
    cancel: (id: number) => cancelAnimationFrame(id),
  },
) {
  let frame: number | null = null;
  let remaining = 0;
  let anchor: Point | undefined;
  let last = 0;
  let end = 0;
  const cancel = () => {
    if (frame !== null) clock.cancel(frame);
    frame = null;
    remaining = 0;
    anchor = undefined;
  };
  const tick = (time: number) => {
    frame = null;
    // RAF timestamps can slightly precede the input handler in the same frame.
    const now = Math.max(last + 1, time);
    const rest = reduced() || now >= end ? 0 : (end - now) / (end - last);
    const delta = remaining * (1 - rest ** 3);
    last = now;
    remaining -= delta;
    apply(Math.exp(delta), anchor);
    if (remaining !== 0) frame = clock.request(tick);
  };
  const push = (factor: number, point?: Point) => {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    if (reduced()) { cancel(); apply(factor, point); return; }
    const change = Math.log(factor);
    // A direction change must take effect on the next frame, without a tail in the old direction.
    if (change * remaining < 0) remaining = 0;
    remaining = Math.max(-Math.log(3), Math.min(Math.log(3), remaining + change));
    anchor = point;
    const now = clock.now();
    end = now + 90;
    if (frame === null) {
      last = now;
      frame = clock.request(tick);
    }
  };
  return { push, cancel };
}
