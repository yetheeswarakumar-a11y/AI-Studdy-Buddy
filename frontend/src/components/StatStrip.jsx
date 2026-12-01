import { useEffect, useRef } from 'react'

function useCountUp(target, duration = 800) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current == null) return
    const start = 0
    const startTime = performance.now()
    const step = (now) => {
      const elapsed = now - startTime
      const progress = Math.min(elapsed / duration, 1)
      const val = Math.round(start + (target - start) * easeOut(progress))
      if (ref.current) ref.current.textContent = val
      if (progress < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [target, duration])
  return ref
}

function easeOut(t) { return 1 - Math.pow(1 - t, 3) }

function SparkLine({ values }) {
  const max = Math.max(...values, 1)
  return (
    <div className="sparkline">
      {values.map((v, i) => (
        <div
          key={i}
          className={`spark-bar${i === values.length - 1 ? ' peak' : ''}`}
          style={{ height: `${Math.max(4, (v / max) * 24)}px` }}
        />
      ))}
    </div>
  )
}

function StatCard({ icon, iconBg, label, value, trend, trendClass, sparkData }) {
  const numRef = useCountUp(value)
  return (
    <div className="stat-card">
      <div className="stat-top">
        <div className="stat-icon" style={{ background: iconBg }}>{icon}</div>
        {trend && <span className={`stat-trend ${trendClass}`}>{trend}</span>}
      </div>
      <div>
        <div className="stat-label">{label}</div>
        <div className="stat-num" ref={numRef}>{value}</div>
      </div>
      {sparkData && <SparkLine values={sparkData} />}
    </div>
  )
}

export default function StatStrip({ progress }) {
  const topics = progress?.topics?.length ?? 0
  const readiness = progress ? Math.round((progress.readiness ?? 0) * 100) : 0
  const questionsAnswered = progress?.answered ?? progress?.answers_total ?? 0
  const mistakesOpen = progress?.mistakes_open ?? 0

  // fake sparkline history (would come from API if available)
  const spark1 = [1, 2, 2, 3, topics]
  const spark2 = [30, 42, 55, 60, readiness]
  const spark3 = [0, 5, 12, 20, questionsAnswered]
  const spark4 = [0, 2, 3, 4, mistakesOpen]

  return (
    <div className="stat-strip">
      <StatCard
        icon="📚" iconBg="rgba(255,255,255,0.20)"
        label="Topics detected" value={topics}
        trend={topics ? `+${topics}` : '—'} trendClass="trend-up"
        sparkData={spark1}
      />
      <StatCard
        icon="🎯" iconBg="rgba(255,255,255,0.20)"
        label="Readiness %" value={readiness}
        trend={readiness > 60 ? '▲ Good' : '↑ Building'} trendClass="trend-up"
        sparkData={spark2}
      />
      <StatCard
        icon="✅" iconBg="rgba(255,255,255,0.20)"
        label="Questions answered" value={questionsAnswered}
        trend={questionsAnswered > 0 ? `+${questionsAnswered}` : '—'} trendClass="trend-neutral"
        sparkData={spark3}
      />
      <StatCard
        icon="⚠️" iconBg="rgba(255,255,255,0.20)"
        label="Open mistakes"
        value={mistakesOpen}
        trend={mistakesOpen > 0 ? `${mistakesOpen} to fix` : 'None'} trendClass={mistakesOpen > 0 ? 'trend-warn' : 'trend-up'}
        sparkData={spark4}
      />
    </div>
  )
}
