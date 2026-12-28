export type PortState = 'empty' | 'plugged' | 'ok' | 'bad' | 'current'

interface Props {
  state: PortState
  color?: string
  className?: string
}

const LED: Record<PortState, string> = {
  empty: '#4a5394',
  plugged: 'var(--color-cable-mint)',
  ok: 'var(--color-cable-mint)',
  bad: 'var(--color-cable-coral)',
  current: 'var(--color-cable-yellow)',
}

/** An RJ45 socket. A cable is plugged in once there is something to show for it. */
export default function Port({ state, color = 'var(--color-cable-blue)', className }: Props) {
  const plugged = state === 'plugged' || state === 'ok'
  return (
    <svg viewBox="0 0 64 60" className={className} aria-hidden="true">
      <path d="M8 10h48v30h-9v6h-7v6H24v-6h-7v-6H8z" fill="var(--color-socket)" />
      <path d="M17 13v7M22 13v7M27 13v7M32 13v7M37 13v7M42 13v7M47 13v7" stroke="#c9a94f" strokeWidth="2" />
      {plugged && (
        <g className={state === 'ok' ? 'animate-plug' : undefined}>
          <path d="M32 40v24" stroke={color} strokeWidth="9" />
          <path d="M13 18h38v19h-8v6H21v-6h-8z" fill={color} />
          <path d="M26 24h12v13H26z" fill="#000" opacity="0.22" />
        </g>
      )}
      {state === 'bad' && (
        <path d="M24 22l16 16M40 22L24 38" stroke={LED.bad} strokeWidth="5" strokeLinecap="round" className="animate-unplug" />
      )}
      <circle cx="12" cy="4" r="3" fill={LED[state]} className={state === 'current' ? 'animate-blink' : undefined} />
      <circle cx="52" cy="4" r="3" fill={plugged ? color : LED.empty} />
    </svg>
  )
}
