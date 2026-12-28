// Mirrors backend/app/game/difficulty.py (level curve).
const XP_UNIT = 150
const MAX_LEVEL = 15

const xpFor = (level: number) => (XP_UNIT * (level - 1) * level) / 2

/** Share of the current level already earned (0-1), and XP left to the next one. */
export function levelProgress(xp: number, level: number) {
  if (level >= MAX_LEVEL) return { ratio: 1, remaining: 0 }
  const from = xpFor(level)
  const to = xpFor(level + 1)
  return { ratio: Math.min(1, Math.max(0, (xp - from) / (to - from))), remaining: Math.max(0, to - xp) }
}
