/** Same threshold as the backend (practice/generator.py). */
export const MIN_CHUNKS = 6

const SESSION_KEY = 'quiz-session'

/** Quiz chosen from another page, picked up when the quiz page opens. */
let requested: { subjectId: number | null } | null = null
export const requestGame = (subjectId: number | null) => {
  requested = { subjectId }
}
export function takeRequestedGame() {
  const r = requested
  requested = null
  return r
}

/** Kept for the browser tab, so leaving the page doesn't lose a game that took minutes to prepare. */
export const savedSession = {
  get: () => Number(sessionStorage.getItem(SESSION_KEY)) || null,
  set: (id: number) => sessionStorage.setItem(SESSION_KEY, String(id)),
  clear: () => sessionStorage.removeItem(SESSION_KEY),
}
