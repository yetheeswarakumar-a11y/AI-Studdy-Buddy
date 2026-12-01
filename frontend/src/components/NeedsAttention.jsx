export default function NeedsAttention({ progress, onStartQuiz }) {
  const topics = progress?.topics ?? []
  const mistakesOpen = progress?.mistakes_open ?? 0

  const weakTopics = topics
    .filter(t => (t.mastery != null ? t.mastery : (t.a ?? 1) / ((t.a ?? 1) + (t.b ?? 1))) < 0.6)
    .sort((a, b) => {
      const ma = a.mastery != null ? a.mastery : (a.a ?? 1) / ((a.a ?? 1) + (a.b ?? 1))
      const mb = b.mastery != null ? b.mastery : (b.a ?? 1) / ((b.a ?? 1) + (b.b ?? 1))
      return ma - mb
    })

  const weakest = weakTopics[0]
  const weakestMastery = weakest
    ? Math.round((weakest.mastery != null ? weakest.mastery : ((weakest.a ?? 1) / ((weakest.a ?? 1) + (weakest.b ?? 1)))) * 100)
    : 0

  // Coverage: fraction of topics with at least some confidence
  const totalTopics = topics.length
  const covered = topics.filter(t => (t.confidence != null ? t.confidence > 0 : ((t.a ?? 1) + (t.b ?? 1)) > 2)).length
  const coveragePct = totalTopics > 0 ? Math.round((covered / totalTopics) * 100) : 0

  // Priority score (0-1) for weakest topic
  const priority = weakest
    ? (weakest.priority != null ? weakest.priority : parseFloat((1 - (weakest.mastery ?? 0.5)).toFixed(2)))
    : 0

  return (
    <div className="card-dark" style={{ display:'flex', flexDirection:'column' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div className="card-title">Needs Attention</div>
        <div className="live-chip" style={{ background:'rgba(239,91,91,0.2)', border:'1px solid rgba(239,91,91,0.3)' }}>
          <span className="live-dot" style={{ background:'#EF5B5B' }} />
          Live
        </div>
      </div>

      <div className="na-tiles">
        <div className="na-tile">
          <div className="na-tile-num">{weakTopics.length}</div>
          <div className="na-tile-label">Weak topics</div>
        </div>
        <div className="na-tile">
          <div className="na-tile-num">{mistakesOpen}</div>
          <div className="na-tile-label">Open mistakes</div>
        </div>
      </div>

      <div className="na-bar-row">
        <div className="na-bar-label">
          <span>Weakest topic mastery</span>
          <span>{weakestMastery}%</span>
        </div>
        <div className="na-bar-track">
          <div className="na-bar-fill" style={{ width:`${weakestMastery}%`, background:'#A78BFA' }} />
        </div>
      </div>

      <div className="na-bar-row">
        <div className="na-bar-label">
          <span>Coverage quizzed</span>
          <span>{coveragePct}%</span>
        </div>
        <div className="na-bar-track">
          <div className="na-bar-fill" style={{ width:`${coveragePct}%`, background:'var(--mint-200)' }} />
        </div>
      </div>

      {weakest && (
        <div className="na-alert">
          <span style={{ fontSize:16 }}>🔴</span>
          <span className="na-alert-text">
            <strong>{weakest.name}</strong> needs review — priority {priority}
          </span>
          <button
            className="na-alert-btn"
            onClick={() => onStartQuiz && onStartQuiz(weakest.topic_id ?? weakest.id)}
          >
            Start quiz →
          </button>
        </div>
      )}

      {!weakest && (
        <div className="na-alert">
          <span style={{ fontSize:16 }}>✅</span>
          <span className="na-alert-text">All topics looking good! Keep it up.</span>
        </div>
      )}
    </div>
  )
}
