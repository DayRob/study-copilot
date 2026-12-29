import { lazy, Suspense } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchPlayerProgress } from './api/game'
import { levelProgress } from './lib/level'
import { usePage, type Page } from './lib/route'
import Subjects from './pages/Subjects'

// Only the home page ships in the first download; hovering a tab fetches its page.
const load = {
  quiz: () => import('./pages/Game'),
  questions: () => import('./pages/Chat'),
  carte: () => import('./pages/KnowledgeGraph'),
  veille: () => import('./pages/CyberWatch'),
}
const Game = lazy(load.quiz)
const Chat = lazy(load.questions)
const KnowledgeGraph = lazy(load.carte)
const CyberWatch = lazy(load.veille)

const NAV: { id: Page; label: string; path: string }[] = [
  { id: 'cours', label: 'Cours', path: 'M4 5h16v5H4zM4 14h16v5H4zM8 7.5h.01M8 16.5h.01M12 7.5h4M12 16.5h4' },
  { id: 'quiz', label: 'Quiz', path: 'M13 3 5 14h6l-1 7 8-11h-6z' },
  { id: 'questions', label: 'Questions', path: 'M4 5h16v11h-9l-5 4v-4H4zM9 10.5h6' },
  { id: 'carte', label: 'Carte', path: 'M4 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M16 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 6.5l8 1M7 8l2.5 8M16.7 9.5l-5.5 7' },
  { id: 'veille', label: 'Veille', path: 'M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM9 12l2 2 4-4' },
]

export default function App() {
  const page = usePage()

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 px-4 py-3 sm:px-8">
        <a href="#cours" className="font-display text-sm font-semibold sm:text-base">Study Copilot</a>
        <nav
          aria-label="Pages"
          className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-panel px-2 pb-[env(safe-area-inset-bottom)] sm:static sm:gap-1 sm:rounded-2xl sm:border-0 sm:p-1"
        >
          {NAV.map(({ id, label, path }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={page === id ? 'page' : undefined}
              onPointerEnter={() => id !== 'cours' && load[id]()}
              className="flex min-h-14 min-w-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-semibold text-soft hover:text-ink aria-[current=page]:text-action dark:aria-[current=page]:text-cable-blue sm:min-h-10 sm:flex-row sm:gap-2 sm:px-3 sm:text-base sm:aria-[current=page]:bg-action sm:aria-[current=page]:text-white sm:dark:aria-[current=page]:text-white"
            >
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={path} />
              </svg>
              {label}
            </a>
          ))}
        </nav>
        <LevelMeter />
      </header>

      <main className="min-h-0 flex-1 pb-14 sm:pb-0">
        <Suspense fallback={<p className="p-8 text-soft">Chargement…</p>}>
          {page === 'cours' && <Subjects />}
          {page === 'quiz' && <Game />}
          {page === 'questions' && <Chat />}
          {page === 'carte' && <KnowledgeGraph />}
          {page === 'veille' && <CyberWatch />}
        </Suspense>
      </main>
    </div>
  )
}

function LevelMeter() {
  const { data } = useQuery({ queryKey: ['game-progress'], queryFn: fetchPlayerProgress })
  const overall = data?.find((p) => p.subject_id === null)
  const { ratio, remaining } = levelProgress(overall?.xp ?? 0, overall?.level ?? 1)
  return (
    <div className="w-28 sm:w-36" title={remaining ? `Encore ${remaining} XP en partie mélangée` : 'Niveau maximum'}>
      <p className="text-right text-sm font-bold">Niveau {overall?.level ?? 1}</p>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-cable-yellow transition-[width] duration-700" style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  )
}
