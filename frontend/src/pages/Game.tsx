import { useCallback, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchSubjects } from '../api/client'
import {
  fetchGameSession,
  fetchPlayerProgress,
  startGameSession,
  submitGameAnswer,
  type AnswerResponse,
  type GameSession,
} from '../api/game'
import Notice from '../components/Notice'
import Port, { type PortState } from '../components/Port'
import Rack from '../components/Rack'
import { MIN_CHUNKS, savedSession, takeRequestedGame } from '../lib/game'

const STYLE_LABEL: Record<string, string> = {
  concept: 'Notion',
  bug: 'Trouve le bug',
  vuln: 'Trouve la faille',
  general: 'Culture cyber',
}
const TIER_LABEL: Record<string, string> = { easy: 'Facile', medium: 'Moyen', hard: 'Difficile' }

const message = (err: unknown) => (err instanceof Error ? err.message : 'Erreur inconnue')

export default function Game() {
  const queryClient = useQueryClient()
  const [sessionId, setSessionId] = useState(savedSession.get)
  const [session, setSession] = useState<GameSession | null>(null)
  const [results, setResults] = useState<Record<number, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  const leave = useCallback(() => {
    savedSession.clear()
    setSessionId(null)
    setSession(null)
    setResults({})
  }, [])

  const play = useCallback(async (subjectId: number | null) => {
    setError(null)
    setStarting(true)
    try {
      const { session_id } = await startGameSession(subjectId)
      savedSession.set(session_id)
      setSession(null)
      setResults({})
      setSessionId(session_id)
    } catch (err) {
      setError(`Le quiz n’a pas pu démarrer : ${message(err)}`)
    } finally {
      setStarting(false)
    }
  }, [])

  useEffect(() => {
    const request = takeRequestedGame()
    if (request) void play(request.subjectId)
  }, [play])

  // Fetches the session until its questions are ready (also restores one after a reload).
  const waiting = sessionId !== null && session === null
  useEffect(() => {
    if (!waiting) return
    let timer: number
    let cancelled = false
    async function poll() {
      try {
        const s = await fetchGameSession(sessionId!)
        if (cancelled) return
        if (s.status === 'active' && s.question) return setSession(s)
        if (s.status !== 'generating') {
          if (s.status === 'failed') setError(`Les questions n’ont pas pu être préparées : ${s.error ?? 'raison inconnue'}`)
          return leave()
        }
      } catch {
        // The server may be busy or restarting: keep trying.
      }
      if (!cancelled) timer = window.setTimeout(poll, 2000)
    }
    void poll()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [waiting, sessionId, leave])

  function advance(res: AnswerResponse) {
    setSession({ ...res.session, question: res.next_question })
    if (res.session_ended) {
      savedSession.clear()
      queryClient.invalidateQueries({ queryKey: ['game-progress'] })
    }
  }

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      {error && <div className="mx-auto mb-5 max-w-5xl"><Notice>{error}</Notice></div>}
      {session?.question ? (
        <Play
          key={session.question.exercise_id}
          session={session}
          results={results}
          onAnswered={(ok) => setResults((r) => ({ ...r, [session.question!.index]: ok }))}
          onNext={advance}
        />
      ) : session ? (
        <Ended session={session} onReplay={() => play(session.subject_id)} onLeave={leave} />
      ) : waiting || starting ? (
        <Waiting onLeave={leave} />
      ) : (
        <Landing onPlay={play} />
      )}
    </div>
  )
}

function Landing({ onPlay }: { onPlay: (subjectId: number | null) => void }) {
  const { data: subjects } = useQuery({ queryKey: ['subjects'], queryFn: fetchSubjects })
  const { data: progress } = useQuery({ queryKey: ['game-progress'], queryFn: fetchPlayerProgress })
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold sm:text-3xl">On branche quoi ?</h1>
          <p className="mt-2 text-lg text-soft">Trois vies. Trois bonnes réponses d’affilée font monter la difficulté.</p>
        </div>
        <button className="btn" onClick={() => onPlay(null)} disabled={!subjects?.length}>Mélanger toutes les matières</button>
      </div>
      {subjects?.length === 0 && <p className="text-lg">Ajoute d’abord des cours depuis la page Cours.</p>}
      <Rack
        subjects={subjects ?? []}
        progress={progress ?? []}
        onPick={(s) => onPlay(s.id)}
        blocked={(s) => (s.chunk_count < MIN_CHUNKS ? 'Pas assez de contenu' : null)}
      />
    </div>
  )
}

function Waiting({ onLeave }: { onLeave: () => void }) {
  return (
    <div role="status" className="mx-auto flex max-w-lg flex-col items-center gap-5 py-12 text-center">
      <div className="flex rounded-2xl bg-chassis p-4">
        {[0, 1, 2, 3].map((i) => <Port key={i} state="current" className="w-14" />)}
      </div>
      <h1 className="text-xl font-semibold">Préparation des questions</h1>
      <p className="text-lg text-soft">
        Ton modèle les écrit à partir de tes cours. Compte plusieurs minutes sans carte graphique. Tu peux aller lire une
        fiche : la partie t’attendra ici.
      </p>
      <button className="btn-quiet" onClick={onLeave}>Abandonner</button>
    </div>
  )
}

function Play({
  session,
  results,
  onAnswered,
  onNext,
}: {
  session: GameSession
  results: Record<number, boolean>
  onAnswered: (ok: boolean) => void
  onNext: (res: AnswerResponse) => void
}) {
  const q = session.question!
  const [selected, setSelected] = useState<string | null>(null)
  const [answer, setAnswer] = useState<AnswerResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const current = answer?.session ?? session

  const choose = useCallback(async (option: string) => {
    setSelected(option)
    setError(null)
    try {
      const res = await submitGameAnswer(session.id, q.exercise_id, option)
      setAnswer(res)
      onAnswered(res.is_correct)
    } catch (err) {
      setSelected(null)
      setError(`Réponse non enregistrée : ${message(err)}`)
    }
  }, [session.id, q.exercise_id, onAnswered])

  useEffect(() => {
    if (selected) return
    const onKey = (e: KeyboardEvent) => {
      const option = !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat ? q.options[Number(e.key) - 1] : undefined
      if (option) void choose(option)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, q.options, choose])

  function portState(i: number): PortState {
    if (i in results) return results[i] ? 'ok' : 'bad'
    if (i === q.index) return 'current'
    return i < q.index ? 'plugged' : 'empty'
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div
        role="img"
        aria-label={`Question ${q.index + 1} sur ${q.total}`}
        className="grid grid-cols-8 justify-items-center gap-y-1 rounded-2xl bg-chassis p-3 sm:grid-cols-12"
      >
        {Array.from({ length: q.total }, (_, i) => (
          <Port key={i} state={portState(i)} color={results[i] ? 'var(--color-cable-mint)' : 'var(--color-cable-lilac)'} className="w-7 sm:w-10" />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 font-semibold">
        <p aria-label={`${current.lives_remaining} vies restantes`} className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <svg key={i} viewBox="0 0 24 24" className={`size-6 ${i < current.lives_remaining ? 'text-cable-coral' : 'text-line'}`} fill="currentColor" aria-hidden="true">
              <path d="M12 21C5 15.5 2.5 12 2.5 8.3A5 5 0 0 1 12 6a5 5 0 0 1 9.5 2.3C21.5 12 19 15.5 12 21z" />
            </svg>
          ))}
        </p>
        <p>{current.current_streak > 1 ? `${current.current_streak} d’affilée` : ''}</p>
        <p className="text-soft">{TIER_LABEL[q.difficulty]}, {current.score} points</p>
      </div>

      <div className="rounded-3xl bg-panel p-5 sm:p-7">
        <p className="font-semibold text-soft">{STYLE_LABEL[q.style]}</p>
        <h1 className="mt-2 mb-5 font-body text-xl leading-snug font-bold break-words whitespace-pre-wrap">{q.prompt}</h1>
        <div className="flex flex-col gap-3">
          {q.options.map((option, i) => {
            const right = answer !== null && option === answer.correct_answer
            const wrong = answer !== null && option === selected && !answer.is_correct
            return (
              <button
                key={option}
                onClick={() => choose(option)}
                disabled={selected !== null}
                className={`flex items-start gap-3 rounded-2xl border-2 px-4 py-3 text-left text-lg ${
                  right
                    ? 'border-ok bg-ok-bg font-semibold text-ok'
                    : wrong
                      ? 'animate-unplug border-bad bg-bad-bg text-bad'
                      : option === selected
                        ? 'border-action'
                        : 'border-line enabled:hover:border-action'
                }`}
              >
                <kbd className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-page font-body text-sm font-bold text-ink">{i + 1}</kbd>
                <span className="min-w-0 break-words">{option}</span>
              </button>
            )
          })}
        </div>
      </div>

      {error && <Notice>{error}</Notice>}
      <div aria-live="polite" className="min-h-14">
        {answer && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className={`text-lg font-bold ${answer.is_correct ? 'text-ok' : 'text-bad'}`}>
              {answer.is_correct ? `Branché ! +${answer.xp_awarded} XP` : 'Raté. La bonne réponse est en vert.'}
            </p>
            <button className="btn" autoFocus onClick={() => onNext(answer)}>
              {answer.session_ended ? 'Voir le résultat' : 'Question suivante'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function Ended({ session, onReplay, onLeave }: { session: GameSession; onReplay: () => void; onLeave: () => void }) {
  const { questions_correct: good, questions_answered: total } = session
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-6 py-10 text-center">
      <div className="rounded-3xl bg-chassis px-8 pt-6">
        <Port state={good > 0 ? 'ok' : 'empty'} color="var(--color-cable-yellow)" className="w-32" />
      </div>
      <h1 className="text-2xl font-semibold">{session.status === 'game_over' ? 'Plus de vies' : 'Partie terminée'}</h1>
      <p className="text-lg">
        {good} bonne{good > 1 ? 's' : ''} réponse{good > 1 ? 's' : ''} sur {total}, <strong>+{session.xp_earned} XP</strong>.
        {session.best_streak > 1 && ` Meilleure série : ${session.best_streak}.`}
      </p>
      {good < total && session.subject_id !== null && <p className="text-soft">Tes erreurs reviendront dans une prochaine partie.</p>}
      <div className="flex flex-wrap justify-center gap-3">
        <button className="btn" onClick={onReplay}>Rejouer</button>
        <button className="btn-quiet" onClick={onLeave}>Changer de matière</button>
      </div>
    </div>
  )
}
