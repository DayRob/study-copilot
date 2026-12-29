const CABLES = ['blue', 'yellow', 'coral', 'mint', 'lilac'] as const

/** Each subject keeps the same cable colour on every page. */
export const cableColor = (subjectId: number) => `var(--color-cable-${CABLES[subjectId % CABLES.length]})`
