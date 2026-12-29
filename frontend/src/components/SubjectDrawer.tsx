import { useEffect, useRef, useState } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  fetchSubjectOverview,
  regenerateSubjectOverview,
  type KeyTopic,
  type Subject,
  type SubjectOverview,
} from '../api/client'
import { cableColor } from '../lib/cable'
import { goTo } from '../lib/route'
import { requestGame, MIN_CHUNKS } from '../lib/game'
import Notice from './Notice'

export default function SubjectDrawer({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const queryClient = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const key = ['subject-overview', subject.id]

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  const { data, isLoading, error } = useQuery<SubjectOverview, Error>({
    queryKey: key,
    queryFn: () => fetchSubjectOverview(subject.id),
    // Without a stored summary this request would start a long generation:
    // that is left to the button.
    enabled: subject.has_overview,
    retry: false,
  })

  // Generation outlives this panel, so its state is tracked globally.
  const generating = useIsMutating({ mutationKey: key }) > 0
  const generate = useMutation({
    mutationKey: key,
    mutationFn: () => regenerateSubjectOverview(subject.id),
    onSuccess: (overview) => {
      queryClient.setQueryData(key, overview)
      queryClient.invalidateQueries({ queryKey: ['subjects'] })
      queryClient.invalidateQueries({ queryKey: ['knowledge-graph'] })
    },
  })

  const playable = subject.chunk_count >= MIN_CHUNKS

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
      aria-labelledby="drawer-title"
      className="animate-drawer ml-auto h-dvh max-h-none w-full max-w-xl bg-page text-ink backdrop:bg-socket/60"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-4 border-b-8 bg-panel px-5 py-4 sm:px-6" style={{ borderColor: cableColor(subject.id) }}>
          <div className="min-w-0">
            <h2 id="drawer-title" className="text-lg font-semibold break-words sm:text-xl">{subject.name.replaceAll('_', ' ')}</h2>
            <p className="mt-1 text-soft">{subject.file_count} {subject.file_count > 1 ? 'fichiers lus' : 'fichier lu'}</p>
          </div>
          <button className="btn-quiet shrink-0" onClick={() => dialog.current?.close()}>Fermer</button>
        </header>

        <div className="flex flex-1 flex-col gap-7 overflow-y-auto px-5 py-6 sm:px-6">
          <button
            className="btn"
            disabled={!playable}
            onClick={() => {
              requestGame(subject.id)
              goTo('quiz')
            }}
          >
            {playable ? 'Lancer un quiz sur ce cours' : 'Pas assez de contenu pour un quiz'}
          </button>

          {generating && (
            <p role="status" className="rounded-2xl bg-panel px-4 py-3">
              Rédaction de la fiche en cours. Compte plusieurs minutes sans carte graphique ; tu peux fermer ce panneau.
            </p>
          )}
          {generate.isError && !generating && <Notice>{generate.error.message}</Notice>}
          {error && !generating && <Notice>{error.message}</Notice>}
          {isLoading && <div className="h-40 animate-pulse rounded-2xl bg-panel" />}

          {!data && !generating && !isLoading && (
            <div className="rounded-2xl bg-panel px-5 py-6 text-center">
              <p className="mb-4">Ce cours n’a pas encore de fiche. Elle sera rédigée à partir de tes documents.</p>
              <button className="btn-quiet" onClick={() => generate.mutate()}>Créer la fiche</button>
            </div>
          )}

          {data && (
            <>
              {data.key_topics.length > 0 && <Flashcards topics={data.key_topics} />}

              <section>
                <h3 className="mb-2 text-lg font-bold">L’essentiel</h3>
                <p className="leading-relaxed whitespace-pre-wrap">{data.summary}</p>
              </section>

              {data.examples.length > 0 && (
                <section>
                  <h3 className="mb-2 text-lg font-bold">Dans tes documents</h3>
                  <div className="flex flex-col gap-3">
                    {data.examples.map((ex, i) => (
                      <figure key={i} className="rounded-2xl bg-panel px-4 py-3">
                        <blockquote className="line-clamp-6 whitespace-pre-wrap">{ex.text}</blockquote>
                        <figcaption className="mt-2 text-sm break-words text-soft">
                          {ex.relative_path.split(/[\\/]/).pop()}
                          {ex.page_start ? `, page ${ex.page_start}` : ''}
                          {ex.line_start ? `, lignes ${ex.line_start} à ${ex.line_end}` : ''}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </section>
              )}

              {data.resources.length > 0 && (
                <section>
                  <h3 className="mb-2 text-lg font-bold">Pour aller plus loin</h3>
                  <ul className="flex flex-col gap-2">
                    {data.resources.map((r) => (
                      <li key={r.url}>
                        <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-action underline underline-offset-4 dark:text-cable-blue">{r.label}</a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <p className="text-sm text-soft">Fiche rédigée par une IA : vérifie les points importants dans ton cours.</p>
              <button className="btn-quiet self-start" onClick={() => generate.mutate()} disabled={generating}>
                Refaire la fiche
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}

/** Recall first, then check: the explanation stays hidden until the card is turned. */
function Flashcards({ topics }: { topics: KeyTopic[] }) {
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const i = Math.min(index, topics.length - 1)
  const topic = topics[i]

  function move(step: number) {
    setFlipped(false)
    setIndex((i + step + topics.length) % topics.length)
  }

  return (
    <section>
      <h3 className="mb-2 text-lg font-bold">Notion {i + 1} sur {topics.length}</h3>
      {/* key: a new card starts face up instead of revealing the next answer while turning back */}
      <button key={i} className="flip block w-full text-left" aria-pressed={flipped} onClick={() => setFlipped(!flipped)}>
        <span className="flip-inner">
          <span aria-hidden={flipped} className="flip-face flex min-h-52 flex-col items-center justify-center gap-3 rounded-3xl bg-chassis p-6 text-center text-white">
            <span className="font-display text-lg font-medium break-words">{topic.concept}</span>
            <span className="text-white/75">Explique-la de tête, puis retourne la carte</span>
          </span>
          <span aria-hidden={!flipped} className="flip-face flip-back flex min-h-52 items-center rounded-3xl bg-panel p-6 leading-relaxed">
            {topic.explanation}
          </span>
        </span>
      </button>
      <div className="mt-3 flex justify-between">
        <button className="btn-quiet" onClick={() => move(-1)}>Précédente</button>
        <button className="btn-quiet" onClick={() => move(1)}>Suivante</button>
      </div>
    </section>
  )
}
