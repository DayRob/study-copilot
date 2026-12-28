import type { ReactNode } from 'react'
import type { Subject } from '../api/client'
import type { PlayerProgress } from '../api/game'
import { cableColor } from '../lib/cable'
import { levelProgress } from '../lib/level'
import Port from './Port'

interface Props {
  subjects: Subject[]
  progress: PlayerProgress[]
  onPick: (subject: Subject) => void
  /** Reason the subject can't be picked, if any. */
  blocked?: (subject: Subject) => string | null
}

export default function Rack({ subjects, progress, onPick, blocked }: Props) {
  const bySubject = new Map(progress.map((p) => [p.subject_id, p]))
  const units = new Map<string, Subject[]>()
  for (const s of subjects) {
    const key = s.semester ? `${s.year}, ${s.semester.replace(/\s+(?=[èe]me)/, '')}` : s.year
    units.set(key, [...(units.get(key) ?? []), s])
  }

  return (
    <div className="flex flex-col gap-5">
      {[...units].map(([title, items]) => (
        <section key={title} className="rounded-3xl bg-chassis p-3 sm:p-4 text-white">
          <Screws>
            <h2 className="text-sm font-medium">{title}</h2>
          </Screws>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((s) => (
              <li key={s.id}>
                <PortTile subject={s} progress={bySubject.get(s.id)} blocked={blocked?.(s) ?? null} onPick={onPick} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function Screws({ children }: { children: ReactNode }) {
  const screw = <span className="size-3 rounded-full bg-socket ring-2 ring-chassis-hi" aria-hidden="true" />
  return (
    <div className="mb-3 flex items-center justify-between gap-3 px-1">
      {screw}
      {children}
      {screw}
    </div>
  )
}

function PortTile({
  subject,
  progress,
  blocked,
  onPick,
}: {
  subject: Subject
  progress?: PlayerProgress
  blocked: string | null
  onPick: (s: Subject) => void
}) {
  const color = cableColor(subject.id)
  return (
    <button
      onClick={() => onPick(subject)}
      disabled={blocked !== null}
      className="group flex h-full w-full items-center gap-3 overflow-hidden rounded-2xl bg-chassis-hi p-3 text-left transition-transform enabled:hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <Port state={progress ? 'plugged' : 'empty'} color={color} className="-mb-3 w-16 shrink-0 self-end" />
      <span className="min-w-0 flex-1">
        <span className="block font-bold leading-tight break-words">{subject.name.replaceAll('_', ' ')}</span>
        <span className="mt-1 block text-sm text-white/75">
          {blocked ?? (progress ? `Niveau ${progress.level}` : 'Pas encore branché')}
        </span>
        {progress && (
          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-socket">
            <span
              className="block h-full rounded-full"
              style={{ background: color, width: `${levelProgress(progress.xp, progress.level).ratio * 100}%` }}
            />
          </span>
        )}
      </span>
    </button>
  )
}
