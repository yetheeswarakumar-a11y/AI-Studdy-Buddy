import { useState, useEffect } from 'react'
import { getPlan } from '../api.js'

export default function PlanTab({ docId, progress, onToast }) {
  // Default exam date = 14 days from now
  const defaultDate = (() => {
    const d = new Date()
    d.setDate(d.getDate() + 14)
    return d.toISOString().split('T')[0]
  })()

  const [examDate, setExamDate] = useState(defaultDate)
  const [hours, setHours] = useState(2)
  const [loading, setLoading] = useState(false)
  const [plan, setPlan] = useState(null)

  const topics = progress?.topics ?? []
  const readinessPct = progress ? Math.round((progress.readiness ?? 0) * 100) : 0

  async function fetchPlan() {
    if (!docId) return
    if (!examDate) {
      onToast('Select an exam date', 'error')
      return
    }
    const h = Number(hours)
    if (isNaN(h) || h <= 0 || h > 16) {
      onToast('Study hours per day must be between 0.5 and 16', 'error')
      return
    }
    setLoading(true)
    try {
      const data = await getPlan(docId, examDate, h)
      setPlan(data)
    } catch (err) {
      onToast(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (docId) {
      fetchPlan()
    }
  }, [docId, examDate, hours])

  function downloadCSV() {
    if (!plan || !plan.rows || plan.rows.length === 0) {
      onToast('No plan data to download', 'error')
      return
    }
    const headers = ['Date', 'Topic ID', 'Topic Name', 'Activity', 'Minutes']
    const rows = plan.rows.map(r => [
      r.date,
      r.topic_id,
      `"${(r.topic || '').replace(/"/g, '""')}"`,
      `"${(r.activity || '').replace(/"/g, '""')}"`,
      r.minutes
    ])
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `study_plan_${docId}_${examDate}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  // Group rows by date
  const groupedRows = (plan?.rows || []).reduce((acc, row) => {
    acc[row.date] = acc[row.date] || []
    acc[row.date].push(row)
    return acc
  }, {})

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Overview & Settings Card */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div className="card-title">Exam Study Plan</div>
            <div className="card-sub">
              Dynamic schedule recalculated from Bayesian mastery: weaker topics receive priority weighting
            </div>
            <div style={{ marginTop: 14 }}>
              <div className="plan-readiness">{readinessPct}%</div>
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>Conservative Exam Readiness</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="plan-inputs">
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 4 }}>
                  Exam Date
                </label>
                <input
                  type="date"
                  className="plan-input"
                  value={examDate}
                  min={new Date().toISOString().split('T')[0]}
                  onChange={e => setExamDate(e.target.value)}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 4 }}>
                  Hours / Day
                </label>
                <input
                  type="number"
                  className="plan-input"
                  style={{ width: 100 }}
                  value={hours}
                  min={0.5}
                  max={16}
                  step={0.5}
                  onChange={e => setHours(e.target.value)}
                />
              </div>

              <div style={{ alignSelf: 'flex-end' }}>
                <button
                  className="btn-teal"
                  onClick={fetchPlan}
                  disabled={loading}
                >
                  {loading ? 'Recalculating...' : 'Recalculate'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Topic Mastery Bars */}
        {topics.length > 0 && (
          <div style={{ marginTop: 24, borderTop: '1px solid #E8EDEF', paddingTop: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', marginBottom: 12 }}>
              Topic Mastery & Priority Allocation
            </div>
            {topics.map(t => {
              const mPct = Math.round((t.mastery ?? 0.5) * 100)
              const priority = t.priority ?? 0.5
              return (
                <div key={t.topic_id} className="mastery-bar-row">
                  <div className="mastery-bar-label" title={t.name}>{t.name}</div>
                  <div className="mastery-bar-track">
                    <div
                      className="mastery-bar-fill"
                      style={{
                        width: `${mPct}%`,
                        background: mPct < 40 ? 'var(--red-400)' : mPct < 70 ? 'var(--amber-400)' : 'var(--teal-500)'
                      }}
                    />
                  </div>
                  <div className="mastery-bar-pct">{mPct}%</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', width: 80, textAlign: 'right' }}>
                    p: {priority.toFixed(2)}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Schedule Table Card */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div>
            <div className="card-title">Schedule Breakdown</div>
            <div className="card-sub">
              {plan ? `${plan.days} study day${plan.days === 1 ? '' : 's'} allocated sequentially` : 'Loading plan...'}
            </div>
          </div>
          {plan?.rows?.length > 0 && (
            <button className="btn-dl" style={{ marginTop: 0 }} onClick={downloadCSV}>
              Download CSV
            </button>
          )}
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--muted)' }}>
            Building optimal study schedule...
          </div>
        ) : !plan || !plan.rows || plan.rows.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--muted)' }}>
            No study blocks scheduled. Check that you have uploaded a document.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
          <table className="schedule-table">
            <thead>
              <tr>
                <th style={{ width: '45%' }}>Topic</th>
                <th style={{ width: '35%' }}>Activity</th>
                <th style={{ width: '20%', textAlign: 'right' }}>Duration</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(groupedRows).map(([dateStr, dayRows]) => {
                const dayTotal = dayRows.reduce((sum, r) => sum + r.minutes, 0)
                const formattedDate = new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric'
                })

                return (
                  <tr key={dateStr} style={{ borderBottom: '1px solid #E8EDEF' }}>
                    <td colSpan={3} style={{ padding: 0 }}>
                      <div className="schedule-date-row" style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px' }}>
                        <span>📅 {formattedDate}</span>
                        <span className="total-min">{dayTotal} min total</span>
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <tbody>
                          {dayRows.map((r, rIdx) => (
                            <tr key={rIdx}>
                              <td style={{ width: '45%', padding: '10px 12px' }}>
                                <strong>{r.topic}</strong>
                              </td>
                              <td style={{ width: '35%', padding: '10px 12px' }}>
                                <span className={`status-chip ${r.activity === 'Learn' ? 'chip-green' : 'chip-orange'}`}>
                                  {r.activity}
                                </span>
                              </td>
                              <td style={{ width: '20%', padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>
                                {r.minutes} min
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  )
}
