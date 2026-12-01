import { useState, useRef } from 'react'
import { uploadDocument, deleteDocument } from '../api.js'

export default function UploadTab({ docs, onDocChange, currentDocId, onRefresh, onToast }) {
  const [dragOver, setDragOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadStage, setUploadStage] = useState('')
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadedDoc, setUploadedDoc] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileInputRef = useRef(null)

  const currentDoc = docs.find(d => d.id === currentDocId)

  async function handleFile(file) {
    if (!file) return
    if (!file.name.match(/\.(pdf|txt)$/i)) {
      onToast('Only PDF and .txt files are supported', 'error')
      return
    }
    setUploading(true)
    setUploadProgress(0)
    setUploadStage('Uploading file…')
    setUploadedDoc(null)
    let stageTimer = null
    try {
      const doc = await uploadDocument(file, pct => {
        setUploadProgress(pct)
        if (pct >= 100 && !stageTimer) {
          setUploadStage('Reading pages…')
          stageTimer = setTimeout(() => {
            setUploadStage('Detecting topics…')
          }, 500)
        }
      })
      setUploadedDoc(doc)
      localStorage.setItem('study_doc_id', String(doc.id))
      onDocChange(doc.id)
      onRefresh()
      onToast(
        doc.topics_fallback
          ? `"${doc.name}" uploaded — grouped into ${doc.topics?.length ?? 0} page sections`
          : `"${doc.name}" uploaded — ${doc.topics?.length ?? 0} topics detected`
      )
    } catch (err) {
      onToast(err.message, 'error')
    } finally {
      if (stageTimer) clearTimeout(stageTimer)
      setUploading(false)
      setUploadStage('')
    }
  }

  function onDrop(e) {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }

  function onInputChange(e) {
    const file = e.target.files[0]
    if (file) handleFile(file)
    e.target.value = ''
  }

  async function handleDelete() {
    if (!currentDocId) return
    try {
      await deleteDocument(currentDocId)
      localStorage.removeItem('study_doc_id')
      onDocChange(null)
      onRefresh()
      onToast('Document deleted')
    } catch (err) {
      onToast(err.message, 'error')
    }
    setConfirmDelete(false)
  }

  const detectedTopics = uploadedDoc?.topics ?? currentDoc?.topics ?? []

  return (
    <div style={{ maxWidth:720, margin:'0 auto', display:'flex', flexDirection:'column', gap:20 }}>
      {/* Doc switcher */}
      {docs.length > 0 && (
        <div className="card">
          <div className="card-title" style={{ marginBottom:14 }}>Your Documents</div>
          <div className="doc-switcher">
            <select
              className="doc-select"
              value={currentDocId ?? ''}
              onChange={e => {
                const id = e.target.value ? Number(e.target.value) : null
                if (id) localStorage.setItem('study_doc_id', String(id))
                onDocChange(id)
              }}
            >
              <option value="">— Select document —</option>
              {docs.map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            {currentDocId && (
              <button className="btn-danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            )}
          </div>
          {currentDoc && (
            <div style={{ fontSize:12, color:'var(--muted)' }}>
              Uploaded {new Date(currentDoc.created).toLocaleDateString()}
            </div>
          )}
        </div>
      )}

      {/* Drop zone */}
      <div className="card">
        <div className="card-title" style={{ marginBottom:14 }}>Upload New Document</div>
        <div
          className={`drop-zone${dragOver ? ' drag-over' : ''}`}
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => !uploading && fileInputRef.current?.click()}
        >
          {uploading ? (
            <>
              <div className="spinner" />
              <div style={{ fontSize:14, fontWeight:600, color:'var(--teal-700)' }}>
                {uploadProgress < 100
                  ? `Uploading… ${uploadProgress}%`
                  : (uploadStage || 'Reading pages…')}
              </div>
              <div style={{ fontSize:12, color:'var(--muted)', marginTop:4 }}>
                {uploadStage === 'Detecting topics…'
                  ? 'Organising your notes into study topics'
                  : 'Extracting text and indexing pages'}
              </div>
            </>
          ) : (
            <>
              <div className="drop-zone-icon">📄</div>
              <div className="drop-zone-title">Drop your PDF or .txt here</div>
              <div className="drop-zone-sub">or click to browse — max 20 MB</div>
            </>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.txt"
          style={{ display:'none' }}
          onChange={onInputChange}
        />
      </div>

      {/* Topics */}
      {detectedTopics.length > 0 && (
        <div className="card">
          <div className="card-title" style={{ marginBottom:4 }}>Detected Topics</div>
          <div className="card-sub" style={{ marginBottom:12 }}>
            {detectedTopics.length} topics found in your notes
          </div>
          {uploadedDoc?.topics_fallback && (
            <div className="amber-warn" style={{ marginBottom: 12, marginTop: 0 }}>
              <span>ℹ️</span>
              <span>
                AI topic detection was unavailable or timed out, so your notes were grouped into simple 4-page sections. Ask, Quiz, and Study Plan work normally.
              </span>
            </div>
          )}
          <div className="topic-chips">
            {detectedTopics.map((t, i) => (
              <div key={t.id ?? i} className="topic-chip">
                <span>{t.name}</span>
                <span className="topic-chip-pages">p{t.start_page}–{t.end_page}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Confirm delete dialog */}
      {confirmDelete && (
        <div className="dialog-backdrop" onClick={() => setConfirmDelete(false)}>
          <div className="dialog" onClick={e => e.stopPropagation()}>
            <div className="dialog-title">Delete document?</div>
            <div className="dialog-body">
              This will permanently delete <strong>{currentDoc?.name}</strong> and all its quiz data, topics, and history. This cannot be undone.
            </div>
            <div className="dialog-actions">
              <button className="btn-cancel" onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button className="btn-danger" onClick={handleDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
