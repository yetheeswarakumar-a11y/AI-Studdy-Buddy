import { useState, useEffect } from 'react'
import { startQuiz, submitQuiz, startReview, getTopicSummary } from '../api.js'

function renderFormattedText(text, onChipClick) {
  if (!text) return null
  // Regex to match **bold** and [p1] or [p1, p2] or [p1-3]
  const regex = /(\*\*[^*]+\*\*|\[p[\d,\s\-]+\])/g
  const parts = []
  let lastIndex = 0
  let match

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', val: text.slice(lastIndex, match.index) })
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push({ type: 'bold', val: token.slice(2, -2) })
    } else if (token.startsWith('[p')) {
      const raw = token.slice(2, -1)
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
      parts.push({ type: 'chip', pages, label: token })
    }
    lastIndex = match.index + token.length
  }
  if (lastIndex < text.length) {
    parts.push({ type: 'text', val: text.slice(lastIndex) })
  }

  return (
    <span>
      {parts.map((p, i) => {
        if (p.type === 'bold') return <strong key={i}>{p.val}</strong>
        if (p.type === 'chip') {
          return (
            <span key={i} style={{ display: 'inline-flex', gap: 4, margin: '0 3px' }}>
              {p.pages.map(pg => (
                <button
                  key={pg}
                  type="button"
                  className="page-chip"
                  onClick={() => onChipClick && onChipClick(pg)}
                  title={`Page ${pg}`}
                >
                  p{pg}
                </button>
              ))}
            </span>
          )
        }
        return <span key={i}>{p.val}</span>
      })}
    </span>
  )
}

export default function QuizTab({
  docId,
  progress,
  selectedTopicId,
  onQuizCompleted,
  onToast,
  onGoToAsk
}) {
  const topics = progress?.topics ?? []
  const suggestedTopicId = progress?.suggested_topic_id ?? (topics[0]?.topic_id ?? null)
  const mistakesOpen = progress?.mistakes_open ?? 0

  const [topicId, setTopicId] = useState(selectedTopicId ?? suggestedTopicId)
  const [loading, setLoading] = useState(false)
  const [quiz, setQuiz] = useState(null)
  const [answers, setAnswers] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [submitResult, setSubmitResult] = useState(null)
  const [summary, setSummary] = useState(null)
  const [loadingSummary, setLoadingSummary] = useState(false)
  const [showSummary, setShowSummary] = useState(false)
  const [lastError, setLastError] = useState(null)

  useEffect(() => {
    if (selectedTopicId) {
      setTopicId(selectedTopicId)
    } else if (!topicId && suggestedTopicId) {
      setTopicId(suggestedTopicId)
    }
  }, [selectedTopicId, suggestedTopicId])

  async function handleStartQuiz(tId = topicId) {
    if (!docId) {
      onToast('Upload notes first', 'error')
      return
    }
    if (!tId) {
      onToast('Select a topic to quiz', 'error')
      return
    }
    setLoading(true)
    setLastError(null)
    setQuiz(null)
    setSubmitResult(null)
    setAnswers({})
    setShowSummary(false)
    try {
      const data = await startQuiz(docId, Number(tId))
      setQuiz(data)
    } catch (err) {
      setLastError(err)
      onToast(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  async function handleStartReview() {
    if (!docId) {
      onToast('Upload notes first', 'error')
      return
    }
    setLoading(true)
    setLastError(null)
    setQuiz(null)
    setSubmitResult(null)
    setAnswers({})
    setShowSummary(false)
    try {
      const data = await startReview(docId)
      setQuiz(data)
      setTopicId(data.topic_id)
      onToast('Loaded review quiz from open mistakes')
    } catch (err) {
      setLastError(err)
      onToast(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmitQuiz() {
    if (!quiz) return
    const qList = quiz.questions || []
    // Ensure every question has an answer
    for (let i = 0; i < qList.length; i++) {
      if (answers[i] === undefined || answers[i] === null) {
        onToast(`Please answer question ${i + 1}`, 'error')
        return
      }
    }

    const answerArray = qList.map((_, i) => answers[i])
    setSubmitting(true)
    try {
      const result = await submitQuiz(quiz.quiz_id, answerArray)
      setSubmitResult(result)
      onToast(`Quiz completed: ${result.score}/${result.total}`)
      if (onQuizCompleted) onQuizCompleted()
    } catch (err) {
      onToast(err.message, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleLoadSummary() {
    if (!docId || !topicId) return
    setLoadingSummary(true)
    try {
      const data = await getTopicSummary(docId, Number(topicId))
      setSummary(data)
      setShowSummary(true)
    } catch (err) {
      onToast(err.message, 'error')
    } finally {
      setLoadingSummary(false)
    }
  }

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Controls Card */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="card-title">Adaptive Quiz</div>
            <div className="card-sub">Test your knowledge with AI questions generated strictly from your notes</div>
          </div>
          {mistakesOpen > 0 && (
            <button
              className="btn-ghost"
              style={{ borderColor: 'var(--red-400)', color: 'var(--red-400)' }}
              onClick={handleStartReview}
              disabled={loading || submitting}
            >
              ⚠️ Review my mistakes ({mistakesOpen})
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 18, flexWrap: 'wrap' }}>
          <select
            className="topic-select"
            value={topicId ?? ''}
            onChange={e => {
              const val = e.target.value ? Number(e.target.value) : null
              setTopicId(val)
              setQuiz(null)
              setSubmitResult(null)
              setShowSummary(false)
            }}
            disabled={loading || submitting}
          >
            <option value="">— Select topic —</option>
            {topics.map(t => (
              <option key={t.topic_id} value={t.topic_id}>
                {t.name} (p{t.start_page}–{t.end_page})
                {t.topic_id === suggestedTopicId ? ' ★ Suggested' : ''}
              </option>
            ))}
          </select>

          <button
            className="btn-teal"
            onClick={() => handleStartQuiz()}
            disabled={!topicId || loading || submitting}
          >
            {loading ? 'Generating 5 MCQs...' : 'Start Quiz'}
          </button>

          <button
            className="btn-secondary"
            onClick={handleLoadSummary}
            disabled={!topicId || loadingSummary || submitting}
          >
            {loadingSummary ? 'Loading...' : showSummary ? 'Hide Cheat Sheet' : 'Cheat Sheet'}
          </button>
        </div>

        {/* 502 Retry Button */}
        {lastError && (
          <div className="amber-warn" style={{ marginTop: 14 }}>
            <span>{lastError.message || 'LLM call failed'}</span>
            <button
              className="btn-secondary"
              style={{ marginLeft: 'auto', padding: '4px 12px', fontSize: 12 }}
              onClick={() => handleStartQuiz()}
            >
              Try again
            </button>
          </div>
        )}

        {/* Cheat sheet drawer */}
        {showSummary && summary && (
          <div className="cheatsheet-box">
            <div style={{ fontWeight: 600, marginBottom: 8, color: 'var(--teal-900)' }}>
              Summary & Key Concepts: {summary.name}
            </div>
            {renderMarkdownSummary(summary.summary, summary.unverified_pages, (pg) => {
              if (onGoToAsk) onGoToAsk(pg)
            })}
          </div>
        )}
      </div>

      {/* Quiz Card */}
      {quiz && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <span className="card-title">
                {quiz.review ? 'Review Quiz: Mistakes' : 'Topic Quiz'}
              </span>
              <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 8 }}>
                ({quiz.questions?.length ?? 0} questions)
              </span>
            </div>
            {quiz.review && (
              <span className="status-chip chip-orange">Mistake Review Mode</span>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            {quiz.questions && quiz.questions.map((q, qIndex) => {
              const res = submitResult?.results?.[qIndex]
              const isSubmitted = !!submitResult
              return (
                <div key={q.index ?? qIndex} className="quiz-question">
                  <div className="quiz-q-num">
                    Question {qIndex + 1} of {quiz.questions.length}
                    {q.level && (
                      <span className={`quiz-q-level level-${q.level}`}>{q.level}</span>
                    )}
                  </div>
                  <div className="quiz-q-text">{q.q}</div>

                  <div className="quiz-options">
                    {q.options.map((opt, optIndex) => {
                      const isSelected = answers[qIndex] === optIndex
                      let optClass = 'quiz-option'
                      if (isSubmitted) {
                        optClass += ' disabled'
                        if (optIndex === res?.correct_index) {
                          optClass += ' correct'
                        } else if (isSelected && !res?.correct) {
                          optClass += ' wrong'
                        }
                      } else if (isSelected) {
                        optClass += ' selected'
                      }

                      return (
                        <label
                          key={optIndex}
                          className={optClass}
                          onClick={() => {
                            if (!isSubmitted) {
                              setAnswers(prev => ({ ...prev, [qIndex]: optIndex }))
                            }
                          }}
                        >
                          <input
                            type="radio"
                            name={`q_${qIndex}`}
                            checked={isSelected}
                            disabled={isSubmitted}
                            onChange={() => {
                              if (!isSubmitted) {
                                setAnswers(prev => ({ ...prev, [qIndex]: optIndex }))
                              }
                            }}
                          />
                          <span>{opt}</span>
                        </label>
                      )
                    })}
                  </div>

                  {/* Feedback after submit */}
                  {res && (
                    <div className={`quiz-feedback ${res.correct ? 'feedback-correct' : 'feedback-wrong'}`}>
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>
                        {res.correct ? '✓ Correct!' : '✗ Incorrect'}
                      </div>
                      <div>{res.why}</div>
                      {res.page && (
                        <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 12 }}>Reference:</span>
                          <span className="page-chip">p{res.page}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Submit / Score Footer */}
          {!submitResult ? (
            <div style={{ marginTop: 24, display: 'flex', justifyContent: 'flex-end' }}>
              <button
                className="btn-teal"
                onClick={handleSubmitQuiz}
                disabled={submitting}
              >
                {submitting ? 'Scoring Answers...' : 'Submit Answers'}
              </button>
            </div>
          ) : (
            <div className="quiz-score-banner">
              <div>
                <div className="score-label">Final Score</div>
                <div className="score-num">
                  {submitResult.score} / {submitResult.total}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {mistakesOpen > 0 && (
                  <button className="btn-secondary" onClick={handleStartReview}>
                    Review Mistakes ({mistakesOpen})
                  </button>
                )}
                <button
                  className="btn-teal"
                  onClick={() => handleStartQuiz()}
                >
                  Try Another Quiz
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function renderMarkdownSummary(md, unverified = [], onChipClick) {
  if (!md) return null
  const lines = md.split('\n')
  return (
    <div>
      {lines.map((line, idx) => {
        let trimmed = line.trim()
        if (!trimmed) return null
        let isBullet = trimmed.startsWith('* ') || trimmed.startsWith('- ')
        let text = isBullet ? trimmed.slice(2) : trimmed

        return (
          <div key={idx} style={{ marginBottom: 6, display: 'flex', alignItems: 'flex-start', gap: 6 }}>
            {isBullet && <span style={{ color: 'var(--teal-500)', fontWeight: 'bold' }}>•</span>}
            <div>{renderFormattedText(text, onChipClick)}</div>
          </div>
        )
      })}
      {unverified && unverified.length > 0 && (
        <div className="amber-warn" style={{ marginTop: 12 }}>
          ⚠️ These citations could not be verified in notes: {unverified.map(p => `p${p}`).join(', ')}
        </div>
      )}
    </div>
  )
}
