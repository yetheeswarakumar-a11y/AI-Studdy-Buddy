export default function TodayPlan({ progress }) {
  const topics = progress?.topics ?? []

  // Pick up to 2 sessions based on weakest topics
  const sorted = [...topics].sort((a, b) => {
    const ma = a.mastery != null ? a.mastery : (a.a ?? 1) / ((a.a ?? 1) + (a.b ?? 1))
    const mb = b.mastery != null ? b.mastery : (b.a ?? 1) / ((b.a ?? 1) + (b.b ?? 1))
    return ma - mb
  })

  const learn = sorted[0]
  const review = sorted[1]

  const learnMin = 30
  const reviewMin = 20
  const totalMin = learnMin + reviewMin

  return (
    <div className="card">
      <div className="card-title">Today&apos;s Plan</div>

      <div className="plan-tiles">
        <div className="plan-tile" style={{ background:'rgba(167,139,250,0.12)' }}>
          <div className="plan-tile-num" style={{ color:'#7C3AED' }}>{learnMin}</div>
          <div className="plan-tile-label" style={{ color:'#7C3AED' }}>Learn min</div>
        </div>
        <div className="plan-tile" style={{ background:'rgba(20,163,160,0.1)' }}>
          <div className="plan-tile-num" style={{ color:'var(--teal-700)' }}>{reviewMin}</div>
          <div className="plan-tile-label" style={{ color:'var(--teal-700)' }}>Quiz+review</div>
        </div>
        <div className="plan-tile" style={{ background:'rgba(245,176,76,0.12)' }}>
          <div className="plan-tile-num" style={{ color:'#C07A00' }}>{totalMin}</div>
          <div className="plan-tile-label" style={{ color:'#C07A00' }}>Total min</div>
        </div>
      </div>

      <div className="plan-sessions">
        {learn ? (
          <div className="plan-session">
            <span className="plan-session-icon">📖</span>
            <div className="plan-session-info">
              <div className="plan-session-topic">{learn.name}</div>
              <div className="plan-session-act">Read pages {learn.start_page}–{learn.end_page}</div>
            </div>
            <span className="status-chip chip-green">Due today</span>
          </div>
        ) : (
          <div className="plan-session">
            <span className="plan-session-icon">📖</span>
            <div className="plan-session-info">
              <div className="plan-session-topic">Upload notes to get started</div>
              <div className="plan-session-act">No topics yet</div>
            </div>
          </div>
        )}

        {review ? (
          <div className="plan-session">
            <span className="plan-session-icon">🧪</span>
            <div className="plan-session-info">
              <div className="plan-session-topic">{review.name}</div>
              <div className="plan-session-act">Quiz + review mistakes</div>
            </div>
            <span className="status-chip chip-orange">Later</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
