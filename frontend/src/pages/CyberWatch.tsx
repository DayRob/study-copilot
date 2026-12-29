import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchCyberItems, fetchCyberStatus, startCyberSync, type CyberItem } from '../api/client'
import Notice from '../components/Notice'

export default function CyberWatch() {
  const queryClient = useQueryClient()
  const { data: items, isError } = useQuery({ queryKey: ['cyber-items'], queryFn: fetchCyberItems })
  const { data: status } = useQuery({
    queryKey: ['cyber-status'],
    queryFn: fetchCyberStatus,
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 1000 : false),
  })
  const [startFailed, setStartFailed] = useState(false)
  const running = status?.status === 'running'

  // Refresh the list when a sync ends.
  useEffect(() => {
    if (!running) void queryClient.invalidateQueries({ queryKey: ['cyber-items'] })
  }, [running, queryClient])

  async function sync() {
    setStartFailed(false)
    try {
      await startCyberSync()
    } catch {
      setStartFailed(true)
    }
    await queryClient.invalidateQueries({ queryKey: ['cyber-status'] })
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold sm:text-2xl">Veille cyber</h1>
            <p className="mt-1 text-soft">Dernières publications du CERT-FR, résumées par l'IA.</p>
          </div>
          <button className="btn" onClick={sync} disabled={running}>
            {running ? 'Mise à jour…' : 'Mettre à jour'}
          </button>
        </div>

        {running && status.total > 0 && (
          <div className="rounded-2xl bg-panel px-4 py-3">
            <p className="flex justify-between gap-4 text-sm text-soft">
              <span className="truncate">{status.current_item}</span>
              <span>{status.current} / {status.total}</span>
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-cable-mint" style={{ width: `${(status.current / status.total) * 100}%` }} />
            </div>
          </div>
        )}

        {isError && <Notice>La veille n'a pas pu être chargée.</Notice>}
        {startFailed && <Notice>La mise à jour n'a pas pu démarrer.</Notice>}
        {status?.status === 'failed' && <Notice>La mise à jour a échoué : {status.error}</Notice>}
        {status?.status === 'completed' && !!status.stats?.errors && (
          <Notice>{status.stats.errors} publication(s) sur {status.stats.items_found} n'ont pas pu être traitées.</Notice>
        )}
        {items?.length === 0 && !running && (
          <p className="py-12 text-center text-soft">Aucune fiche pour l'instant. Lance une première mise à jour.</p>
        )}

        {items?.map((item) => <ItemCard key={item.id} item={item} />)}
      </div>
    </div>
  )
}

function ItemCard({ item }: { item: CyberItem }) {
  const tags: string[] = JSON.parse(item.tags_json || '[]')
  const labels = [...new Set([item.content_type, item.technical_domain, item.level, ...tags])]
  return (
    <article className="rounded-2xl bg-panel px-5 py-4">
      <p className="text-sm text-soft">
        {item.authority_source}
        {item.published_at && ` · ${new Date(item.published_at).toLocaleDateString('fr-FR')}`}
      </p>
      <a href={item.url} target="_blank" rel="noreferrer" className="mt-1 block font-bold hover:underline">
        {item.title}
      </a>
      <p className="mt-2">{item.summary}</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {labels.map((label) => (
          <li key={label} className="rounded-full border border-line px-2.5 py-0.5 text-sm text-soft">{label}</li>
        ))}
      </ul>
    </article>
  )
}
