import { useEffect, useRef, useState } from 'react'
import { orbVisual } from './score-orb.ts'
import css from './RsiBadge.module.css'

const POP_MS = 1000
export function ScoreOrb({ total, label, tone }: { total: number | null; label: string; tone: 'red' | 'blue' }) {
  const visual = orbVisual(null, total)
  const previous = useRef<number | null>(null)
  const revision = useRef(0)
  const [pop, setPop] = useState<{ revision: number; text: string; gain: boolean } | null>(null)
  useEffect(() => {
    const { delta } = orbVisual(previous.current, visual.score)
    previous.current = visual.score
    if (delta === null) { setPop(null); return }
    const gain = delta.direction === 'up'
    setPop({ revision: ++revision.current, text: (gain ? '+' : '−') + String(delta.magnitude), gain })
    const timer = setTimeout(() => setPop(null), POP_MS)
    return () => clearTimeout(timer)
  }, [visual.score])
  return <span className={css.orb} data-tone={visual.gray ? 'gray' : tone} title={label} role="status" aria-label={label}>
    <span className={css.glass} aria-hidden="true">
      {visual.score !== null && <span className={css.liquid} style={{ height: visual.score + '%' }} />}
    </span>
    <span className={css.number} aria-hidden="true">{visual.score ?? '—'}</span>
    {pop && !visual.gray && <span key={pop.revision} className={css.pop} data-gain={pop.gain} aria-hidden="true">{pop.text}</span>}
  </span>
}
