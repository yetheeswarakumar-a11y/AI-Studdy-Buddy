import { useState, useEffect } from 'react'

export default function Header({ activeTab, onTabChange, progress, onUploadClick, children }) {
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(id)
  }, [])

  const hour = now.getHours()
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  const dateStr = now.toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' })
  const timeStr = now.toLocaleTimeString('en-US', { hour:'2-digit', minute:'2-digit', hour12:true })

  const tabs = ['Overview','Upload','Ask','Quiz','Plan']
  const mistakesOpen = progress?.mistakes_open ?? 0

  return (
    <div className="hero">
      <div className="hero-noise" />
      <div className="header">
        {/* Brand */}
        <div className="brand-chip">
          <div className="brand-logo">
            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" stroke="#1E7F86" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" stroke="#1E7F86" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M8 7h8M8 11h6" stroke="#14A3A0" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-name">Study Buddy</span>
            <span className="brand-sub">AI Notes OS</span>
          </div>
        </div>

        {/* Nav */}
        <div className="nav-pill">
          <div className="nav-inner">
            {tabs.map(tab => (
              <button
                key={tab}
                className={`nav-btn${activeTab === tab ? ' active' : ''}`}
                onClick={() => onTabChange(tab)}
              >
                <span className="nav-dot" />
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Right */}
        <div className="header-right">
          <button
            type="button"
            className="search-pill"
            onClick={() => onTabChange('Ask')}
            aria-label="Ask your notes"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
            Ask your notes…
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Needs attention"
            onClick={() => onTabChange(mistakesOpen > 0 ? 'Quiz' : 'Overview')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
          </button>
          <div className="avatar">S</div>
        </div>
      </div>

      {/* Live row */}
      <div className="live-row">
        <div className="live-chip">
          <span className="live-dot" />
          Live
        </div>
        <span className="live-time">{dateStr} · {timeStr}</span>
      </div>

      {/* Title row */}
      <div className="title-row">
        <p className="page-greeting">{greeting} — here&apos;s how your revision is going right now.</p>
        <div className="title-actions">
          {mistakesOpen > 0 && (
            <button className="btn-ghost" onClick={() => onTabChange('Quiz')}>
              Review mistakes ({mistakesOpen})
            </button>
          )}
          <button className="btn-primary" onClick={onUploadClick}>
            Upload Notes +
          </button>
        </div>
      </div>

      {children}
    </div>
  )
}
