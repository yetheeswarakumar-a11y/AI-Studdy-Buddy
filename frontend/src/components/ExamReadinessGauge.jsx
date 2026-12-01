import { useEffect, useState } from 'react'

export default function ExamReadinessGauge({ progress }) {
  const [animated, setAnimated] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setAnimated(true), 100)
    return () => clearTimeout(t)
  }, [])

  const topics = progress?.topics ?? []
  const readiness = progress ? progress.readiness ?? 0 : 0
  const pct = Math.round(readiness * 100)
  const mistakesOpen = progress?.mistakes_open ?? 0

  const strong = topics.filter(t => (t.mastery != null ? t.mastery : (t.a ?? 1) / ((t.a ?? 1) + (t.b ?? 1))) > 0.6).length
  const weak   = topics.filter(t => (t.mastery != null ? t.mastery : (t.a ?? 1) / ((t.a ?? 1) + (t.b ?? 1))) <= 0.4).length

  // Semi-circular segmented gauge
  const TICKS = 36
  const R = 70
  const CX = 100, CY = 85
  const filledCount = animated ? Math.round((pct / 100) * TICKS) : 0

  function tickPath(i) {
    const startAngle = Math.PI + (i / TICKS) * Math.PI
    const endAngle   = Math.PI + ((i + 0.85) / TICKS) * Math.PI
    const r1 = R - 8, r2 = R
    const x1 = CX + r1 * Math.cos(startAngle), y1 = CY + r1 * Math.sin(startAngle)
    const x2 = CX + r2 * Math.cos(startAngle), y2 = CY + r2 * Math.sin(startAngle)
    const x3 = CX + r2 * Math.cos(endAngle),   y3 = CY + r2 * Math.sin(endAngle)
    const x4 = CX + r1 * Math.cos(endAngle),   y4 = CY + r1 * Math.sin(endAngle)
    return `M ${x1} ${y1} L ${x2} ${y2} A ${r2} ${r2} 0 0 1 ${x3} ${y3} L ${x4} ${y4} A ${r1} ${r1} 0 0 0 ${x1} ${y1} Z`
  }

  return (
    <div className="card" style={{ display:'flex', flexDirection:'column' }}>
      <div className="card-title">Exam Readiness</div>

      <div className="gauge-wrap" style={{ flex:1 }}>
        <div style={{ position:'relative', width:200, height:110 }}>
          <svg viewBox="0 0 200 110" width="200" height="110" className="gauge-svg">
            {Array.from({ length: TICKS }, (_, i) => (
              <path
                key={i}
                d={tickPath(i)}
                fill={i < filledCount
                  ? `hsl(${178 - i * 1.5}, 60%, ${35 + i * 0.4}%)`
                  : '#E8EDEF'}
                rx="2"
                style={{ transition: `fill 0.05s ease ${i * 15}ms` }}
              />
            ))}
          </svg>
          <div style={{
            position:'absolute', bottom:0, left:'50%', transform:'translateX(-50%)',
            textAlign:'center', lineHeight:1
          }}>
            <div className="gauge-pct">{pct}<span style={{fontSize:24}}>%</span></div>
            <div className="gauge-cap">ready today</div>
          </div>
        </div>

        <div className="gauge-stats">
          <div className="gauge-stat">
            <div className="gauge-stat-val">
              <span className="gauge-dot" style={{ background:'#22A06B' }} />
              {strong}
            </div>
            <div className="gauge-stat-label">Strong topics</div>
          </div>
          <div className="gauge-divider" />
          <div className="gauge-stat">
            <div className="gauge-stat-val">
              <span className="gauge-dot" style={{ background:'#F5B04C' }} />
              {weak}
            </div>
            <div className="gauge-stat-label">Weak topics</div>
          </div>
          <div className="gauge-divider" />
          <div className="gauge-stat">
            <div className="gauge-stat-val">
              <span className="gauge-dot" style={{ background:'#EF5B5B' }} />
              {mistakesOpen}
            </div>
            <div className="gauge-stat-label">Mistakes open</div>
          </div>
        </div>
      </div>
    </div>
  )
}
