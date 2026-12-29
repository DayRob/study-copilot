import { memo, useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { askQuestion, fetchSubjects, type Citation } from '../api/client'

interface Turn {
  question: string
  answer: string
  citations: Citation[]
  error: string | null
  pending: boolean
}

// Module-level so the conversation survives a trip to another page.
let savedTurns: Turn[] = []

export default function Chat() {
  const { data: subjects } = useQuery({ queryKey: ['subjects'], queryFn: fetchSubjects })
  const [subjectId, setSubjectId] = useState<number | null>(null)
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>(savedTurns)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  // Follow the answer as it is written, unless the reader has scrolled up.
  useEffect(() => {
    if (pinned.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [turns])

  const loading = turns.at(-1)?.pending ?? false

  function commit(next: (prev: Turn[]) => Turn[]) {
    savedTurns = next(savedTurns)
    setTurns(savedTurns)
  }

  async function ask(text: string) {
    if (!text || loading) return
    setQuestion('')
    pinned.current = true
    commit((prev) => [...prev, { question: text, answer: '', citations: [], error: null, pending: true }])
    const update = (patch: Partial<Turn>) =>
      commit((prev) => prev.map((t, i) => (i === prev.length - 1 ? { ...t, ...patch } : t)))

    // Tokens can arrive faster than the screen refreshes: paint once per frame.
    let answer = ''
    let frame = 0
    const flush = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }
    try {
      await askQuestion(
        text,
        subjectId,
        (delta) => {
          answer += delta
          frame ||= requestAnimationFrame(() => {
            frame = 0
            update({ answer })
          })
        },
        (citations) => {
          flush()
          update({ answer, citations })
        },
      )
      flush()
      update({ answer, pending: false })
    } catch (err) {
      flush()
      update({ answer, pending: false, error: err instanceof Error ? err.message : 'raison inconnue' })
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void ask(question.trim())
  }

  const suggestions = (subjects ?? [])
    .filter((s) => s.chunk_count > 0)
    .slice(0, 3)
    .map((s) => `Quelles sont les notions à retenir en ${s.name.replaceAll('_', ' ')} ?`)

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col px-4 sm:px-8">
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
        className="flex-1 overflow-y-auto py-6"
      >
        {turns.length === 0 ? (
          <>
            <h1 className="text-2xl font-semibold sm:text-3xl">Qu’est-ce qui coince ?</h1>
            <p className="mt-2 text-lg text-soft">La réponse vient de tes cours, avec le fichier et la page pour vérifier.</p>
            <div className="mt-6 flex flex-col gap-3">
              {suggestions.map((s) => (
                <button key={s} className="btn-quiet text-left text-lg" onClick={() => ask(s)}>{s}</button>
              ))}
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-6">
            {turns.map((turn, i) => <TurnView key={i} turn={turn} />)}
          </div>
        )}
      </div>

      <form onSubmit={submit} className="mb-4 flex flex-wrap gap-2 rounded-3xl bg-panel p-2">
        <label className="sr-only" htmlFor="scope">Chercher dans</label>
        <select
          id="scope"
          className="min-h-11 w-full rounded-2xl bg-page px-3 font-semibold sm:w-44"
          value={subjectId ?? ''}
          onChange={(e) => setSubjectId(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">Tous les cours</option>
          {subjects?.map((s) => <option key={s.id} value={s.id}>{s.name.replaceAll('_', ' ')} ({s.year})</option>)}
        </select>
        <label className="sr-only" htmlFor="question">Ta question</label>
        <input
          id="question"
          autoComplete="off"
          maxLength={4000}
          className="min-h-11 min-w-0 flex-1 rounded-2xl bg-transparent px-3 text-lg placeholder:text-soft"
          placeholder="Pose ta question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button className="btn" disabled={loading || !question.trim()}>Demander</button>
      </form>
    </div>
  )
}

const TurnView = memo(function TurnView({ turn }: { turn: Turn }) {
  return (
    <article className="flex flex-col gap-3">
      <p className="max-w-[85%] self-end rounded-3xl rounded-br-md bg-action px-5 py-3 text-lg break-words text-white">{turn.question}</p>
      <div className="max-w-[95%] self-start rounded-3xl rounded-bl-md bg-panel px-5 py-4">
        {turn.answer && <div className="text-lg leading-relaxed break-words whitespace-pre-wrap"><Rich text={turn.answer} /></div>}
        {turn.pending && !turn.answer && <p role="status" className="text-soft">Recherche dans tes cours…</p>}
        {turn.error && <p role="alert" className="text-bad">Réponse interrompue : {turn.error}</p>}
        {turn.citations.length > 0 && (
          <ol className="mt-4 flex flex-col gap-1.5 border-t-2 border-line pt-3">
            {turn.citations.map((c) => (
              <li key={c.marker} title={c.absolute_path} className="flex gap-2 text-soft">
                <Marker n={c.marker} />
                <span className="min-w-0 break-words">
                  {c.relative_path.split(/[\\/]/).pop()}
                  {c.page_start ? `, page ${c.page_start}` : ''} ({c.subject_name.replaceAll('_', ' ')})
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </article>
  )
})

const Marker = ({ n }: { n: number | string }) => (
  <span className="inline-block h-fit rounded-md bg-cable-yellow px-1.5 text-sm font-bold text-socket">{n}</span>
)

/** Source markers plus the bold and code marks local models like to write. */
function Rich({ text }: { text: string }) {
  return text.split(/(\[\d+\]|\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) => {
    if (/^\[\d+\]$/.test(part)) return <Marker key={i} n={part.slice(1, -1)} />
    if (/^\*\*.+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (/^`.+`$/.test(part)) return <code key={i} className="rounded bg-page px-1">{part.slice(1, -1)}</code>
    return part
  })
}
