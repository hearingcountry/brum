/**
 * Relative analog steering: the point where the thumb lands is neutral, and the drag
 * from it sets the steer in -1..1. Radius is 11% of the screen (at most 96 px); a 3%
 * dead zone absorbs jitter; the 1.35 power keeps small corrections fine.
 */
export function relativeSteer(dx: number, screenWidth: number): number {
  const radius = Math.min(96, screenWidth * 0.11);
  const dead = screenWidth * 0.03;
  const drag = Math.abs(dx);
  if (drag <= dead) return 0;
  const amount = Math.min(1, (drag - dead) / (radius - dead));
  return Math.sign(dx) * Math.pow(amount, 1.35);
}
