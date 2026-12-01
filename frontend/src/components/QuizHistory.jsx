import { useState } from 'react'

export default function QuizHistory({ progress }) {
  const [hoveredBar, setHoveredBar] = useState(null)

  // Build history from answers if available
  const quizzes = progress?.quiz_history ?? []

  // If no quiz history, show placeholders
  const display = quizzes.length > 0 ? quizzes.slice(-6) : []

  const maxTotal = display.length > 0 ? Math.max(...display.map(q => q.total ?? 5)) : 5

  return (
    <div className="card">
      <div className="card-title">Quiz History</div>
      <div className="card-sub">Score vs total per session</div>

      {display.length === 0 ? (
        <div style={{ textAlign:'center', padding:'32px 0', color:'var(--muted)', fontSize:14 }}>
          Take a quiz to see your history here
        </div>
      ) : (
        <>
          <div className="qh-bars">
            {display.map((q, i) => {
              const scoreH = Math.round(((q.score ?? 0) / maxTotal) * 72)
              const totalH = Math.round(((q.total ?? 5) / maxTotal) * 72)
              const isPeak = i === display.reduce((best, cur, ci) =>
                (cur.score ?? 0) > (display[best]?.score ?? 0) ? ci : best, 0)

              return (
                <div key={i} className="qh-tooltip-wrap" style={{ flex:1 }}>
                  <div
                    className="qh-bar-group"
                    onMouseEnter={() => setHoveredBar(i)}
                    onMouseLeave={() => setHoveredBar(null)}
                  >
                    <div
                      className="qh-bar qh-bar-score"
                      style={{
                        height:`${scoreH}px`,
                        boxShadow: isPeak ? '0 0 0 2px var(--teal-500)' : 'none'
                      }}
                    />
                    <div className="qh-bar qh-bar-total" style={{ height:`${totalH}px` }} />
                  </div>
                  {hoveredBar === i && (
                    <div style={{
                      position:'absolute',
                      bottom:'100%',
                      left:'50%',
                      transform:'translateX(-50%)',
                      background:'var(--ink)',
                      color:'white',
                      padding:'4px 10px',
                      borderRadius:'999px',
                      fontSize:'11px',
                      fontWeight:600,
                      whiteSpace:'nowrap',
                      marginBottom:4
                    }}>
                      {q.score ?? 0}/{q.total ?? 5}
                    </div>
                  )}
                  <div className="qh-label">Q{i + 1}</div>
                </div>
              )
            })}
          </div>

          <div style={{ display:'flex', gap:16, marginTop:4 }}>
            <div style={{ display:'flex', alignItems:'center', gap:5, fontSize:12, color:'var(--muted)' }}>
              <div style={{ width:10, height:10, borderRadius:2, background:'var(--teal-500)' }} />
              Score
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:5, fontSize:12, color:'var(--muted)' }}>
              <div style={{ width:10, height:10, borderRadius:2, background:'#E8EDEF' }} />
              Total
            </div>
          </div>
        </>
      )}
    </div>
  )
}
