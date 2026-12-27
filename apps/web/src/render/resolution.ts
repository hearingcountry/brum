// Tier names describe the short side of a 16:9 frame, independent of rotation.
// Limit ultrawide displays to the same pixel budget.
export function renderRatio(width: number, height: number, dpr: number, tier: number) {
  const budget = tier * tier * 16 / 9;
  return Math.min(2, dpr || 1, tier / Math.min(width, height), Math.sqrt(budget / (width * height)));
}
