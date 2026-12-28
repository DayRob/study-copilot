import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import { fetchKnowledgeGraph, type GraphNode } from '../api/client'
import Notice from '../components/Notice'
import { cableColor } from '../lib/cable'

interface SimNode extends SimulationNodeDatum {
  id: string
  type: 'subject' | 'concept'
  label: string
  color: string
}
interface SimLink {
  source: string | SimNode
  target: string | SimNode
  color: string
}

const WIDTH = 900
const HEIGHT = 640
const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export default function KnowledgeGraph() {
  const { data, isPending, error } = useQuery({ queryKey: ['knowledge-graph'], queryFn: fetchKnowledgeGraph })
  const nodeEls = useRef(new Map<string, SVGGElement>())
  const lineEls = useRef<(SVGLineElement | null)[]>([])
  // Kept between layouts so opening a subject doesn't reshuffle the whole map.
  const positions = useRef(new Map<string, { x?: number; y?: number }>())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [search, setSearch] = useState('')

  const { byId, concepts } = useMemo(() => {
    const byId = new Map<string, GraphNode>(data?.nodes.map((n) => [n.id, n]))
    const concepts = new Map<string, string[]>()
    for (const e of data?.edges ?? []) concepts.set(e.source, [...(concepts.get(e.source) ?? []), e.target])
    return { byId, concepts }
  }, [data])

  const { nodes, links } = useMemo(() => {
    const nodes = new Map<string, SimNode>()
    const links: SimLink[] = []
    const add = (n: GraphNode, color: string, near?: string) => {
      if (nodes.has(n.id)) return
      const at = positions.current.get(n.id) ?? positions.current.get(near ?? '')
      nodes.set(n.id, { id: n.id, type: n.type, label: n.label.replaceAll('_', ' '), color, x: at?.x, y: at?.y })
    }
    const color = (id: string) => cableColor(Number(id.split(':')[1]) || 0)
    for (const n of byId.values()) if (n.type === 'subject') add(n, color(n.id))
    for (const subject of expanded) {
      for (const id of concepts.get(subject) ?? []) {
        add(byId.get(id)!, color(subject), subject)
        links.push({ source: subject, target: id, color: color(subject) })
      }
    }
    return { nodes: [...nodes.values()], links }
  }, [byId, concepts, expanded])

  useEffect(() => {
    if (nodes.length === 0) return
    const draw = () => {
      for (const n of nodes) {
        n.x = Math.min(WIDTH - 70, Math.max(70, n.x ?? 0))
        n.y = Math.min(HEIGHT - 50, Math.max(30, n.y ?? 0))
        positions.current.set(n.id, { x: n.x, y: n.y })
        nodeEls.current.get(n.id)?.setAttribute('transform', `translate(${n.x} ${n.y})`)
      }
      links.forEach((l, i) => {
        const line = lineEls.current[i]
        const s = l.source as SimNode
        const t = l.target as SimNode
        line?.setAttribute('x1', String(s.x))
        line?.setAttribute('y1', String(s.y))
        line?.setAttribute('x2', String(t.x))
        line?.setAttribute('y2', String(t.y))
      })
    }
    const simulation = forceSimulation(nodes)
      .force('charge', forceManyBody<SimNode>().strength((d) => (d.type === 'subject' ? -420 : -160)))
      .force('link', forceLink<SimNode, SimLink>(links).id((d) => d.id).distance(85))
      .force('x', forceX(WIDTH / 2).strength(0.05))
      .force('y', forceY(HEIGHT / 2).strength(0.08))
      .force('collide', forceCollide<SimNode>((d) => (d.type === 'subject' ? 58 : 38)))
      .on('tick', draw)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      simulation.stop().tick(200)
      draw()
    }
    return () => void simulation.stop()
  }, [nodes, links])

  function pick(node: SimNode) {
    setSelectedId(node.id)
    if (node.type !== 'subject') return
    const next = new Set(expanded)
    if (!next.delete(node.id)) next.add(node.id)
    setExpanded(next)
  }

  const query = normalize(search.trim())
  const hits = query ? [...byId.values()].filter((n) => normalize(n.label).includes(query)) : []

  function reveal(hit: GraphNode) {
    setSelectedId(hit.id)
    const owner = hit.type === 'concept' ? [...concepts].find(([, ids]) => ids.includes(hit.id))?.[0] : hit.id
    if (owner) setExpanded(new Set(expanded).add(owner))
    setSearch('')
  }

  const selected = selectedId ? byId.get(selectedId) : undefined

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold sm:text-3xl">Carte des notions</h1>
            <p className="mt-2 text-lg text-soft">Ouvre une matière pour voir ses notions, puis une notion pour la lire.</p>
          </div>
          <div className="relative w-full sm:w-72">
            <label className="sr-only" htmlFor="search">Chercher une notion</label>
            <input
              id="search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Chercher une notion"
              className="min-h-11 w-full rounded-2xl border-2 border-line bg-panel px-4 placeholder:text-soft"
            />
            {query && (
              <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-2xl border-2 border-line bg-panel p-1">
                {hits.slice(0, 12).map((h) => (
                  <li key={h.id}>
                    <button className="min-h-10 w-full rounded-xl px-3 py-1.5 text-left hover:bg-page" onClick={() => reveal(h)}>{h.label.replaceAll('_', ' ')}</button>
                  </li>
                ))}
                {hits.length === 0 && <li className="px-3 py-2 text-soft">Aucune notion à ce nom</li>}
              </ul>
            )}
          </div>
        </div>

        {error && <Notice>La carte n’a pas pu être chargée : {error.message}</Notice>}

        <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
          <div className="overflow-x-auto rounded-3xl bg-chassis">
            {isPending ? (
              <p className="p-8 text-white/75">Chargement de la carte…</p>
            ) : (
              <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block w-full min-w-[640px]" role="group" aria-label="Matières et notions">
                {links.map((l, i) => (
                  <line key={i} ref={(el) => { lineEls.current[i] = el }} stroke={l.color} strokeWidth="4" strokeLinecap="round" opacity="0.65" />
                ))}
                {nodes.map((n) => {
                  const subject = n.type === 'subject'
                  return (
                    <g
                      key={n.id}
                      ref={(el) => {
                        if (el) nodeEls.current.set(n.id, el)
                        else nodeEls.current.delete(n.id)
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={n.label}
                      aria-expanded={subject ? expanded.has(n.id) : undefined}
                      onClick={() => pick(n)}
                      onKeyDown={(e: KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          pick(n)
                        }
                      }}
                      className="cursor-pointer"
                    >
                      <circle r={subject ? 20 : 15} fill="var(--color-socket)" stroke={n.id === selectedId ? '#fff' : n.color} strokeWidth={subject ? 5 : 3} />
                      <circle r={subject ? 9 : 6} fill={n.color} opacity={!subject || expanded.has(n.id) ? 1 : 0.35} />
                      <text y={subject ? 40 : 31} textAnchor="middle" fill="#fff" className={`select-none ${subject ? 'text-[15px] font-bold' : 'text-[13px]'}`}>
                        {n.label.length > 24 ? `${n.label.slice(0, 23)}…` : n.label}
                      </text>
                    </g>
                  )
                })}
              </svg>
            )}
          </div>

          <aside aria-live="polite" className="rounded-3xl bg-panel p-5">
            {selected ? (
              <>
                <h2 className="font-body text-xl font-bold break-words">{selected.label.replaceAll('_', ' ')}</h2>
                <p className="mt-2 leading-relaxed">
                  {selected.type === 'concept'
                    ? selected.explanation || 'Pas d’explication enregistrée.'
                    : concepts.get(selected.id)?.length
                      ? `${concepts.get(selected.id)!.length} notions. Clique à nouveau pour les ranger ou les afficher.`
                      : 'Aucune notion : crée d’abord la fiche de ce cours.'}
                </p>
              </>
            ) : (
              <p className="text-soft">L’explication d’une notion s’affiche ici.</p>
            )}
            {expanded.size > 0 && <button className="btn-quiet mt-5" onClick={() => setExpanded(new Set())}>Tout replier</button>}
          </aside>
        </div>
      </div>
    </div>
  )
}
