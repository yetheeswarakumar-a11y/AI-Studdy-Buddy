export default function TopicCensus({ progress }) {
  const topics = progress?.topics ?? []
  const total = topics.length

  const strong = topics.filter(t => (t.mastery != null ? t.mastery : (t.a ?? 1) / ((t.a ?? 1) + (t.b ?? 1))) > 0.6).length
  const medium = topics.filter(t => {
    const r = t.mastery != null ? t.mastery : (t.a ?? 1) / ((t.a ?? 1) + (t.b ?? 1))
    return r > 0.4 && r <= 0.6
  }).length
  const weak = topics.filter(t => (t.mastery != null ? t.mastery : (t.a ?? 1) / ((t.a ?? 1) + (t.b ?? 1))) <= 0.4).length

  const sp = total > 0 ? 100 / total : 0
  const strongPct = strong * sp
  const mediumPct = medium * sp
  const weakPct   = weak * sp

  const covered = topics.filter(t => (t.confidence != null ? t.confidence > 0 : ((t.a ?? 1) + (t.b ?? 1)) > 2)).length
  const quizzed  = topics.filter(t => (t.confidence != null ? t.confidence > 0.3 : ((t.a ?? 1) + (t.b ?? 1)) > 3)).length

  return (
    <div className="card">
      <div className="card-title">Topic Census</div>
      <div className="census-count">{total}</div>
      <div style={{ fontSize:12, color:'var(--muted)', marginTop:2 }}>topics detected</div>

      <div className="stacked-bar">
        <div className="stacked-seg" style={{ width:`${strongPct}%`, background:'var(--teal-500)' }} />
        <div className="stacked-seg" style={{ width:`${mediumPct}%`, background:'var(--amber-400)' }} />
        <div className="stacked-seg" style={{ width:`${weakPct}%`, background:'var(--red-400)' }} />
      </div>

      <div className="census-cols">
        <div className="census-col">
          <div className="census-col-num" style={{ color:'var(--teal-500)' }}>{strong}</div>
          <div className="census-col-label">Strong</div>
        </div>
        <div className="census-col">
          <div className="census-col-num" style={{ color:'var(--amber-400)' }}>{medium}</div>
          <div className="census-col-label">Medium</div>
        </div>
        <div className="census-col">
          <div className="census-col-num" style={{ color:'var(--red-400)' }}>{weak}</div>
          <div className="census-col-label">Weak</div>
        </div>
      </div>

      <div className="census-footer">
        <div className="census-footer-item">📊 {covered} covered</div>
        <div className="census-footer-item">🧪 {quizzed} quizzed</div>
        <div className="census-footer-item">🏆 {strong} mastered</div>
      </div>
    </div>
  )
}
