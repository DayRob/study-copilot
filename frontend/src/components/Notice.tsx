import type { ReactNode } from 'react'

export default function Notice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-bad-bg px-4 py-3 text-bad">
      <p>{children}</p>
      {action}
    </div>
  )
}
