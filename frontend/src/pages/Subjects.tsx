import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchIngestStatus, fetchSubjects, startIngestion } from '../api/client'
import { fetchPlayerProgress } from '../api/game'
import Notice from '../components/Notice'
import Rack from '../components/Rack'
import SubjectDrawer from '../components/SubjectDrawer'

export default function Subjects() {
  const queryClient = useQueryClient()
  const { data: subjects, isPending, error, refetch } = useQuery({ queryKey: ['subjects'], queryFn: fetchSubjects })
  const { data: progress } = useQuery({ queryKey: ['game-progress'], queryFn: fetchPlayerProgress })
  const [openId, setOpenId] = useState<number | null>(null)

  const { data: status } = useQuery({
    queryKey: ['ingest-status'],
    queryFn: fetchIngestStatus,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 1000 : false),
  })
  const running = status?.status === 'running'
  const wasRunning = useRef(false)
  useEffect(() => {
    if (wasRunning.current && !running) {
      queryClient.invalidateQueries({ queryKey: ['subjects'] })
      queryClient.invalidateQueries({ queryKey: ['knowledge-graph'] })
    }
    wasRunning.current = running
  }, [running, queryClient])

  const sync = useMutation({
    mutationFn: startIngestion,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ingest-status'] }),
  })

  const plugged = progress?.filter((p) => p.subject_id !== null).length ?? 0
  // Looked up by id so the drawer sees fresh data after a sync or a new summary.
  const open = subjects?.find((s) => s.id === openId) ?? null

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold sm:text-3xl">Ta baie de cours</h1>
            <p className="mt-2 text-lg text-soft">
              {!subjects?.length
                ? 'Chaque matière est un port. Joue un quiz pour y brancher un câble.'
                : plugged === 0
                  ? 'Aucun câble branché pour l’instant. Termine un quiz pour brancher le premier.'
                  : `${plugged} ${plugged > 1 ? 'matières branchées' : 'matière branchée'} sur ${subjects.length}. Ouvre un port pour réviser.`}
            </p>
          </div>
          <button className="btn-quiet" onClick={() => sync.mutate()} disabled={running || sync.isPending}>
            {running ? 'Mise à jour en cours…' : 'Mettre à jour les cours'}
          </button>
        </div>

        {running && status.total > 0 && (
          <div className="rounded-2xl bg-panel px-4 py-3">
            <div className="mb-2 flex justify-between gap-4 text-sm text-soft">
              <span className="truncate">{status.current_file}</span>
              <span className="shrink-0 tabular-nums">{status.current} / {status.total}</span>
            </div>
            <progress className="block h-2 w-full accent-action" value={status.current} max={status.total}>
              {status.current} sur {status.total}
            </progress>
          </div>
        )}
        {status?.status === 'failed' && <Notice>La mise à jour des cours a échoué : {status.error}</Notice>}
        {sync.isError && <Notice>La mise à jour n’a pas pu démarrer : {sync.error.message}</Notice>}
        {error && (
          <Notice action={<button className="btn-quiet text-ink" onClick={() => refetch()}>Réessayer</button>}>
            Impossible de charger les cours. Vérifie que le serveur de Study Copilot est lancé.
          </Notice>
        )}

        {isPending && <div className="h-72 animate-pulse rounded-3xl bg-chassis/25" />}
        {subjects?.length === 0 && !running && (
          <div className="rounded-3xl bg-panel px-6 py-12 text-center">
            <p className="mx-auto mb-5 max-w-md text-lg">
              Ta baie est vide. Indique tes dossiers de cours dans <code>COURSE_ROOTS</code> (backend/.env), puis lance la lecture.
            </p>
            <button className="btn" onClick={() => sync.mutate()}>Lire mes cours</button>
          </div>
        )}
        {subjects && subjects.length > 0 && (
          <Rack subjects={subjects} progress={progress ?? []} onPick={(s) => setOpenId(s.id)} />
        )}
      </div>

      {open && <SubjectDrawer key={open.id} subject={open} onClose={() => setOpenId(null)} />}
    </div>
  )
}
