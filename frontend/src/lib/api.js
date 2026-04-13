const BASE = import.meta.env.VITE_API_URL || ''

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, options)
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try { const j = await res.json(); msg = j.detail || JSON.stringify(j) } catch (_) {}
    throw new Error(msg)
  }
  return res
}

// ── Documents ─────────────────────────────────────────────────────────────────

export async function uploadDocuments(files) {
  const form = new FormData()
  files.forEach(f => form.append('files', f))
  const res = await request('/api/documents/upload', { method: 'POST', body: form })
  return res.json()
}

export async function listDocuments({ search, status, sort_by, sort_order, page, page_size } = {}) {
  const q = new URLSearchParams()
  if (search)     q.set('search', search)
  if (status)     q.set('status', status)
  if (sort_by)    q.set('sort_by', sort_by)
  if (sort_order) q.set('sort_order', sort_order)
  if (page)       q.set('page', page)
  if (page_size)  q.set('page_size', page_size)
  const res = await request(`/api/documents?${q}`)
  return res.json()
}

export async function getDocument(id) {
  const res = await request(`/api/documents/${id}`)
  return res.json()
}

export async function retryDocument(id) {
  const res = await request(`/api/documents/${id}/retry`, { method: 'POST' })
  return res.json()
}

export async function updateReview(id, data) {
  const res = await request(`/api/documents/${id}/review`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  return res.json()
}

export async function finalizeDocument(id) {
  const res = await request(`/api/documents/${id}/finalize`, { method: 'POST' })
  return res.json()
}

export function exportUrl(id, format) {
  return `${BASE}/api/documents/${id}/export?format=${format}`
}

// ── Progress ──────────────────────────────────────────────────────────────────

export function openProgressStream(documentId, onEvent, onError) {
  const url = `${BASE}/api/progress/${documentId}`
  const es = new EventSource(url)
  es.onmessage = (e) => {
    try { onEvent(JSON.parse(e.data)) } catch (_) {}
  }
  es.onerror = (e) => {
    onError && onError(e)
    es.close()
  }
  return () => es.close()
}
