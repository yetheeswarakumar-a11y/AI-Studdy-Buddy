import { useState, useEffect, useCallback } from 'react'
import Header from './components/Header.jsx'
import StatStrip from './components/StatStrip.jsx'
import MasteryChart from './components/MasteryChart.jsx'
import ExamReadinessGauge from './components/ExamReadinessGauge.jsx'
import NeedsAttention from './components/NeedsAttention.jsx'
import TopicCensus from './components/TopicCensus.jsx'
import TodayPlan from './components/TodayPlan.jsx'
import QuizHistory from './components/QuizHistory.jsx'
import UploadTab from './components/UploadTab.jsx'
import AskTab from './components/AskTab.jsx'
import QuizTab from './components/QuizTab.jsx'
import PlanTab from './components/PlanTab.jsx'
import { getDocuments, getProgress } from './api.js'

export default function App() {
  const [activeTab, setActiveTab] = useState('Overview')
  const [docs, setDocs] = useState([])
  const [currentDocId, setCurrentDocId] = useState(() => {
    const saved = localStorage.getItem('study_doc_id')
    return saved ? Number(saved) : null
  })
  const [progress, setProgress] = useState(null)
  const [toast, setToast] = useState(null)
  const [selectedQuizTopicId, setSelectedQuizTopicId] = useState(null)

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type })
    setTimeout(() => {
      setToast(null)
    }, 4500)
  }, [])

  const refreshDocs = useCallback(async () => {
    try {
      const list = await getDocuments()
      setDocs(list)
      if (list.length > 0) {
        // If currentDocId is not in list, select the first doc
        const match = list.find(d => d.id === currentDocId)
        if (!match) {
          const firstId = list[0].id
          setCurrentDocId(firstId)
          localStorage.setItem('study_doc_id', String(firstId))
        }
      } else {
        setCurrentDocId(null)
        localStorage.removeItem('study_doc_id')
        setProgress(null)
      }
    } catch (err) {
      showToast(err.message, 'error')
    }
  }, [currentDocId, showToast])

  const refreshProgress = useCallback(async (docId = currentDocId) => {
    if (!docId) {
      setProgress(null)
      return
    }
    try {
      const prog = await getProgress(docId)
      setProgress(prog)
    } catch (err) {
      console.warn('Failed to load progress:', err)
    }
  }, [currentDocId])

  useEffect(() => {
    refreshDocs()
  }, [])

  useEffect(() => {
    if (currentDocId) {
      refreshProgress(currentDocId)
    } else {
      setProgress(null)
    }
  }, [currentDocId, refreshProgress])

  function handleDocChange(newId) {
    setCurrentDocId(newId)
    if (newId) {
      localStorage.setItem('study_doc_id', String(newId))
      refreshProgress(newId)
    } else {
      localStorage.removeItem('study_doc_id')
      setProgress(null)
    }
  }

  function handleStartQuizForTopic(topicId) {
    setSelectedQuizTopicId(topicId)
    setActiveTab('Quiz')
  }

  return (
    <div className="app-frame">
      {/* Toast Notification */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 24,
            right: 24,
            zIndex: 9999,
            padding: '12px 20px',
            borderRadius: 999,
            background: toast.type === 'error' ? 'var(--red-400)' : 'var(--ink)',
            color: 'white',
            boxShadow: '0 8px 30px rgba(0,0,0,0.2)',
            fontSize: 14,
            fontWeight: 500,
            animation: 'fade-in 0.2s ease',
            display: 'flex',
            alignItems: 'center',
            gap: 8
          }}
        >
          <span>{toast.type === 'error' ? '⚠️' : '✓'}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header and Hero Area */}
      <Header
        activeTab={activeTab}
        onTabChange={tab => setActiveTab(tab)}
        progress={progress}
        onUploadClick={() => setActiveTab('Upload')}
      >
        {activeTab === 'Overview' && <StatStrip progress={progress} />}
      </Header>

      {/* Content Area */}
      <div className="content-area">
        {activeTab === 'Overview' && (
          <>
            {/* Main Overview Grid */}
            <div className="overview-grid">
              <MasteryChart progress={progress} />
              <ExamReadinessGauge progress={progress} />
              <NeedsAttention
                progress={progress}
                onStartQuiz={handleStartQuizForTopic}
              />
            </div>

            {/* Bottom Grid */}
            <div className="bottom-grid">
              <TopicCensus progress={progress} />
              <TodayPlan progress={progress} />
              <QuizHistory progress={progress} />
            </div>
          </>
        )}

        {activeTab === 'Upload' && (
          <UploadTab
            docs={docs}
            currentDocId={currentDocId}
            onDocChange={handleDocChange}
            onRefresh={refreshDocs}
            onToast={showToast}
          />
        )}

        {activeTab === 'Ask' && (
          <AskTab
            docId={currentDocId}
            progress={progress}
            onToast={showToast}
          />
        )}

        {activeTab === 'Quiz' && (
          <QuizTab
            docId={currentDocId}
            progress={progress}
            selectedTopicId={selectedQuizTopicId}
            onQuizCompleted={() => refreshProgress(currentDocId)}
            onToast={showToast}
            onGoToAsk={() => setActiveTab('Ask')}
          />
        )}

        {activeTab === 'Plan' && (
          <PlanTab
            docId={currentDocId}
            progress={progress}
            onToast={showToast}
          />
        )}
      </div>
    </div>
  )
}
