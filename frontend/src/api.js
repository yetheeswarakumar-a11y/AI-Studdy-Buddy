const API = "http://localhost:8000"

async function request(path, options = {}) {
  const res = await fetch(`${API}${path}`, options)
  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const body = await res.json()
      detail = body.detail || detail
    } catch (_) {}
    const err = new Error(detail)
    err.status = res.status
    throw err
  }
  return res.json()
}

export async function getDocuments() {
  return request('/documents')
}

export async function uploadDocument(file, onProgress) {
  return new Promise((resolve, reject) => {
    const formData = new FormData()
    formData.append('file', file)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API}/documents`)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100))
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText)) }
        catch (_) { resolve({}) }
      } else {
        let detail = `HTTP ${xhr.status}`
        try { detail = JSON.parse(xhr.responseText).detail || detail } catch (_) {}
        const err = new Error(detail)
        err.status = xhr.status
        reject(err)
      }
    }
    xhr.onerror = () => reject(new Error('Network error'))
    xhr.send(formData)
  })
}

export async function deleteDocument(id) {
  return request(`/documents/${id}`, { method: 'DELETE' })
}

export async function getProgress(docId) {
  return request(`/documents/${docId}/progress`)
}

export async function askQuestion(docId, question) {
  return request(`/documents/${docId}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question })
  })
}

export async function startQuiz(docId, topicId) {
  return request(`/documents/${docId}/quiz`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic_id: topicId })
  })
}

export async function submitQuiz(quizId, answers) {
  return request(`/quizzes/${quizId}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answers })
  })
}

export async function startReview(docId, topicId) {
  const body = topicId != null ? { topic_id: topicId } : {}
  return request(`/documents/${docId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
}

export async function getPlan(docId, examDate, hours) {
  return request(`/documents/${docId}/plan?exam=${encodeURIComponent(examDate)}&hours=${encodeURIComponent(hours)}`)
}

export async function getTopicSummary(docId, topicId) {
  return request(`/documents/${docId}/topics/${topicId}/summary`)
}
