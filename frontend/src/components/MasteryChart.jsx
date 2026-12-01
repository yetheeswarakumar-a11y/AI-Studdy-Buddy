import { useState, useRef, useEffect } from 'react'

const COLORS = ['#14A3A0', '#A78BFA', '#F5B04C', '#EF5B5B', '#22A06B', '#1E7F86']

function getColor(i) { return COLORS[i % COLORS.length] }

export default function MasteryChart({ progress }) {
  const [mode, setMode] = useState('Mastery')
  const [tooltip, setTooltip] = useState(null)
  const svgRef = useRef(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => { setMounted(true) }, [])

  const topics = progress?.topics ?? []
  const readiness = progress ? Math.round((progress.readiness ?? 0) * 100) : 0

  function getVal(t) {
    if (mode === 'Mastery') {
      if (t.mastery != null) return Math.round(t.mastery * 100)
      const a = t.a ?? 1, b = t.b ?? 1
      return Math.round((a / (a + b)) * 100)
    }
    if (mode === 'Confidence') {
      if (t.confidence != null) return Math.round(t.confidence * 100)
      const a = t.a ?? 1, b = t.b ?? 1, n = a + b - 2
      return n === 0 ? 0 : Math.round(Math.min(n / 10, 1) * 100)
    }
    // Priority
    if (t.priority != null) return Math.round(t.priority * 100)
    const a = t.a ?? 1, b = t.b ?? 1
    return Math.round((b / (a + b)) * 100)
  }

  const W = 600, H = 180, PL = 36, PR = 12, PT = 10, PB = 32
  const chartW = W - PL - PR
  const chartH = H - PT - PB
  const barW = topics.length > 0 ? Math.min(80, chartW / topics.length) : 60

  const gridLines = [0, 50, 100]

  return (
    <div className="card" style={{ gridColumn:'1', gridRow:'1' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', flexWrap:'wrap', gap:12 }}>
        <div>
          <div className="card-title">Mastery by Topic</div>
          <div className="card-sub">
            {mode === 'Mastery' ? 'Beta distribution mean per topic' :
             mode === 'Confidence' ? 'Answers collected per topic' :
             'Topics most needing attention'}
          </div>
        </div>
        <div className="toggle-pill">
          {['Mastery','Confidence','Priority'].map(m => (
            <button key={m} className={`toggle-btn${mode===m?' active':''}`} onClick={()=>setMode(m)}>{m}</button>
          ))}
        </div>
      </div>

      <div style={{ display:'flex', alignItems:'baseline', gap:12, margin:'16px 0 4px' }}>
        <div className="readiness-big">{readiness}<span style={{fontSize:24}}>%</span></div>
        <span className="delta-chip">Overall readiness</span>
      </div>

      {topics.length === 0 ? (
        <div style={{ textAlign:'center', padding:'32px 0', color:'var(--muted)', fontSize:14 }}>
          Upload a document to see topic mastery
        </div>
      ) : (
        <div className="chart-wrap" style={{ position:'relative' }}>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="chart-svg"
            style={{ display:'block' }}
          >
            {/* Grid lines */}
            {gridLines.map(g => {
              const y = PT + chartH - (g / 100) * chartH
              return (
                <g key={g}>
                  <line x1={PL} y1={y} x2={W - PR} y2={y} className="chart-grid-line" />
                  <text x={PL - 4} y={y + 4} className="chart-ylabel" textAnchor="end">{g}</text>
                </g>
              )
            })}

            {/* Bars */}
            {topics.map((t, i) => {
              const val = getVal(t)
              const x = PL + (i + 0.5) * (chartW / topics.length)
              const stemY1 = PT + chartH
              const stemY2 = PT + chartH - (val / 100) * chartH
              const color = getColor(i)
              const isHovered = tooltip?.i === i

              return (
                <g key={t.id ?? i}
                  onMouseEnter={() => setTooltip({ i, x, y: stemY2, name: t.name, val })}
                  onMouseLeave={() => setTooltip(null)}
                >
                  <line
                    x1={x} y1={stemY1} x2={x} y2={stemY2}
                    stroke={color} className="chart-stem"
                    opacity={mounted ? 1 : 0}
                    style={{ transition: mounted ? `y2 0.6s ease ${i*60}ms` : 'none' }}
                  />
                  <circle
                    cx={x} cy={stemY2} r={isHovered ? 8 : 6}
                    fill={color} className="chart-dot"
                  />
                  <text
                    x={x} y={H - 4}
                    className="chart-xlabel"
                    style={{ fontSize:10 }}
                  >
                    {t.name?.length > 10 ? t.name.slice(0,9)+'…' : t.name}
                  </text>
                </g>
              )
            })}
          </svg>

          {tooltip && (
            <div
              className="chart-tooltip"
              style={{
                top: `${(tooltip.y / H) * 100}%`,
                left: `${(tooltip.x / W) * 100}%`,
                transform:'translate(-50%,-130%)'
              }}
            >
              {tooltip.name} · {tooltip.val}%
            </div>
          )}
        </div>
      )}

      <div className="chart-legend">
        {topics.slice(0,6).map((t, i) => (
          <div key={t.id ?? i} className="legend-item">
            <span className="legend-dot" style={{ background: getColor(i) }} />
            {t.name?.length > 14 ? t.name.slice(0,13)+'…' : t.name}
          </div>
        ))}
      </div>
    </div>
  )
}
