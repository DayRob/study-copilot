import { useSyncExternalStore } from 'react'

export type Page = 'cours' | 'quiz' | 'questions' | 'carte' | 'veille'
const PAGES: Page[] = ['cours', 'quiz', 'questions', 'carte', 'veille']

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

/** The page lives in the URL, so reload and the back button work. */
export function usePage(): Page {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash.slice(1))
  return PAGES.find((p) => p === hash) ?? 'cours'
}

export const goTo = (page: Page) => {
  window.location.hash = page
}
