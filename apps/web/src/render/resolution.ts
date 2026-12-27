// Tier names describe the short side of a 16:9 frame, independent of rotation.
// Limit ultrawide displays to the same pixel budget.
export function renderRatio(width: number, height: number, dpr: number, tier: number) {
  const budget = tier * tier * 16 / 9;
  return Math.min(2, dpr || 1, tier / Math.min(width, height), Math.sqrt(budget / (width * height)));
}

export const TIER_WINDOW_SEC = 1.4;
const HOLD_WINDOWS = Math.ceil(120 / TIER_WINDOW_SEC);

/**
 * Auto tier governor, one call per window. Drops a tier when FPS is low, reverts a drop
 * that bought under 6% FPS, and then holds the tier for 120 s. Index 0 is the sharpest tier.
 */
export class TierGovernor {
  private streak = 0;
  private hold = 0;
  private pending: { from: number; fps: number } | null = null;

  reset(): void {
    this.streak = this.hold = 0;
    this.pending = null;
  }

  window(index: number, fps: number, lastIndex: number): number {
    const held = this.hold > 0;
    if (held) this.hold -= 1;
    if (this.pending) {
      const { from, fps: before } = this.pending;
      this.pending = null;
      if (fps < before * 1.06 && index > from) {
        this.hold = HOLD_WINDOWS;
        return from;
      }
    }
    if (fps < 47) {
      this.streak = 0;
      if (held || index >= lastIndex) return index;
      this.pending = { from: index, fps };
      return index + 1;
    }
    if (fps > 58.2 && index > 0) {
      if (++this.streak < 3) return index;
      this.streak = 0;
      return index - 1;
    }
    this.streak = 0;
    return index;
  }
}
