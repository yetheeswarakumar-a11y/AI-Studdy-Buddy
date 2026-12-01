import { useState } from 'react'
import { askQuestion } from '../api.js'

function renderAnswer(text, sources, onChipClick, expandedPages) {
  if (!text) return null
  // Replace [p3] [p3,p5] [p3-5] with clickable chips
  const parts = []
  let last = 0
  const re = /\[p([\d,\s\-]+)\]/g
  let m
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({ type:'text', val: text.slice(last, m.index) })
    // parse pages
    const raw = m[1]
    const pages = []
    raw.split(',').forEach(seg => {
      seg = seg.trim()
      if (seg.includes('-')) {
        const [a, b] = seg.split('-').map(Number)
        for (let p = a; p <= b; p++) pages.push(p)
      } else {
        const n = parseInt(seg, 10)
        if (!isNaN(n)) pages.push(n)
      }
    })
    parts.push({ type:'chip', pages, label: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ type:'text', val: text.slice(last) })

  return (
    <>
      <div className="answer-text">
        {parts.map((p, i) => {
          if (p.type === 'text') return <span key={i}>{p.val}</span>
          return (
            <span key={i}>
              {p.pages.map(pg => {
                const src = sources.find(s => s.page === pg)
                const isOpen = expandedPages.includes(pg)
                return (
                  <span key={pg}>
                    <button
                      className="page-chip"
                      onClick={() => onChipClick(pg)}
                      title={src ? `Page ${pg}: click to expand` : `Page ${pg}`}
                    >
                      p{pg}
                    </button>
                    {isOpen && src && (
                      <div className="source-excerpt">
                        <strong>Page {pg}:</strong> {src.text}
                      </div>
                    )}
                  </span>
                )
              })}
            </span>
          )
        })}
      </div>
    </>
  )
}

export default function AskTab({ docId, progress, onToast }) {
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [showSources, setShowSources] = useState(false)
  const [expandedPages, setExpandedPages] = useState([])

  async function handleAsk() {
    if (!docId) { onToast('Upload a document first', 'error'); return }
    if (!question.trim()) return
    setLoading(true)
    setResult(null)
    setExpandedPages([])
    setShowSources(false)
    try {
      const res = await askQuestion(docId, question.trim())
      setResult(res)
    } catch (err) {
      onToast(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  function togglePage(pg) {
    setExpandedPages(prev => prev.includes(pg) ? prev.filter(p => p !== pg) : [...prev, pg])
  }

  return (
    <div style={{ maxWidth:720, margin:'0 auto', display:'flex', flexDirection:'column', gap:20 }}>
      <div className="card">
        <div className="card-title" style={{ marginBottom:14 }}>Ask Your Notes</div>
        <div className="ask-input-row">
          <input
            className="ask-input"
            placeholder="Type a question about your notes…"
            value={question}
            onChange={e => setQuestion(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !loading && handleAsk()}
            disabled={loading}
          />
          <button className="btn-teal" onClick={handleAsk} disabled={loading || !question.trim()}>
            {loading ? '…' : 'Ask'}
          </button>
        </div>

        {!docId && (
          <div style={{ marginTop:12, fontSize:13, color:'var(--muted)' }}>
            💡 Upload a document first, then ask questions about it.
          </div>
        )}
      </div>

      {/* Results */}
      {result && (
        <div className="card">
          {result.found ? (
            <>
              <div className="card-title" style={{ marginBottom:12 }}>Answer</div>

              {/* Unverified pages warning */}
              {result.unverified_pages?.length > 0 && (
                <div className="amber-warn">
                  <span>⚠️</span>
                  <span>
                    These citations could not be verified:{' '}
                    {result.unverified_pages.map(p => `p${p}`).join(', ')}
                  </span>
                </div>
              )}

              <div className="answer-box" style={{ marginTop: result.unverified_pages?.length > 0 ? 12 : 0 }}>
                {renderAnswer(result.answer, result.sources ?? [], togglePage, expandedPages)}
              </div>

              {/* Sources expander */}
              {result.sources?.length > 0 && (
                <>
                  <button className="sources-toggle" onClick={() => setShowSources(s => !s)}>
                    <span>{showSources ? '▾' : '▸'}</span>
                    Sources ({result.sources.length})
                  </button>
                  {showSources && (
                    <div style={{ marginTop:10, display:'flex', flexDirection:'column', gap:8 }}>
                      {result.sources.map((s, i) => (
                        <div key={i} className="source-excerpt">
                          <strong>Page {s.page}:</strong> {s.text}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="not-found-card">
              <div className="not-found-icon">🔍</div>
              <div className="not-found-title">Not found in your notes</div>
              <div className="not-found-sub">
                Try rephrasing or asking about a specific topic from your document.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
