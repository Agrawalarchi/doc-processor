import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import StatusBadge from '../components/StatusBadge'
import { listDocuments } from '../lib/api'

const STATUSES = ['', 'queued', 'processing', 'completed', 'failed']
const STATUS_LABELS = { '': 'All', queued: 'Queued', processing: 'Processing', completed: 'Completed', failed: 'Failed' }

function formatBytes(b) {
  if (b < 1024) return `${b} B`
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1048576).toFixed(1)} MB`
}

function fileIcon(type) {
  if (!type) return '📄'
  if (type.includes('pdf'))   return '📕'
  if (type.includes('image')) return '🖼️'
  if (type.includes('json'))  return '🗂️'
  if (type.includes('csv') || type.includes('spreadsheet')) return '📊'
  if (type.includes('zip') || type.includes('compressed'))  return '🗜️'
  if (type.includes('text')) return '📝'
  if (type.includes('word') || type.includes('document'))   return '📘'
  return '📄'
}

export default function DocumentsPage() {
  const [docs, setDocs]         = useState([])
  const [total, setTotal]       = useState(0)
  const [page, setPage]         = useState(1)
  const [pages, setPages]       = useState(1)
  const [search, setSearch]     = useState('')
  const [status, setStatus]     = useState('')
  const [sortBy, setSortBy]     = useState('created_at')
  const [sortOrder, setSortOrder] = useState('desc')
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState(null)
  const navigate = useNavigate()

  const fetchDocs = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await listDocuments({ search, status, sort_by: sortBy, sort_order: sortOrder, page, page_size: 10 })
      setDocs(data.items)
      setTotal(data.total)
      setPages(data.pages)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [search, status, sortBy, sortOrder, page])

  // Auto-refresh while any doc is in-flight
  useEffect(() => {
    fetchDocs()
  }, [fetchDocs])

  useEffect(() => {
    const hasActive = docs.some(d => d.status === 'queued' || d.status === 'processing')
    if (!hasActive) return
    const id = setInterval(fetchDocs, 4000)
    return () => clearInterval(id)
  }, [docs, fetchDocs])

  const handleSearch = (e) => { setSearch(e.target.value); setPage(1) }
  const handleStatus = (s)  => { setStatus(s); setPage(1) }
  const toggleSort   = (col) => {
    if (sortBy === col) setSortOrder(o => o === 'desc' ? 'asc' : 'desc')
    else { setSortBy(col); setSortOrder('desc') }
    setPage(1)
  }

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <div className="page-title" style={{ marginBottom: 0 }}>Documents Dashboard</div>
        <button className="btn btn-primary" onClick={() => navigate('/upload')}>+ Upload</button>
      </div>

      {error && <div className="alert alert-error">⚠ {error}</div>}

      {/* ── Search ── */}
      <div style={{ marginBottom: 16 }}>
        <input
          className="input"
          placeholder="🔍  Search by filename…"
          value={search}
          onChange={handleSearch}
          style={{ maxWidth: 360 }}
        />
      </div>

      {/* ── Status filter ── */}
      <div className="filters">
        {STATUSES.map(s => (
          <button
            key={s}
            className={`filter-btn ${status === s ? 'active' : ''}`}
            onClick={() => handleStatus(s)}
          >
            {STATUS_LABELS[s]}
          </button>
        ))}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: '.82rem', color: '#6b7280' }}>Sort:</span>
          <button className={`filter-btn ${sortBy === 'created_at' ? 'active' : ''}`} onClick={() => toggleSort('created_at')}>
            Date {sortBy === 'created_at' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}
          </button>
          <button className={`filter-btn ${sortBy === 'original_filename' ? 'active' : ''}`} onClick={() => toggleSort('original_filename')}>
            Name {sortBy === 'original_filename' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}
          </button>
          <button className={`filter-btn ${sortBy === 'file_size' ? 'active' : ''}`} onClick={() => toggleSort('file_size')}>
            Size {sortBy === 'file_size' ? (sortOrder === 'desc' ? '↓' : '↑') : ''}
          </button>
        </div>
      </div>

      {/* ── Stats strip ── */}
      <div style={{ fontSize: '.83rem', color: '#6b7280', marginBottom: 14 }}>
        {loading ? <span className="spinner" style={{ width: 14, height: 14 }} /> : `${total} document${total !== 1 ? 's' : ''} found`}
      </div>

      {/* ── List ── */}
      {!loading && docs.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">📭</div>
          <p>No documents yet. <span style={{ color: '#4f46e5', cursor: 'pointer' }} onClick={() => navigate('/upload')}>Upload one!</span></p>
        </div>
      ) : (
        <div className="doc-grid">
          {docs.map(doc => (
            <div className="doc-card" key={doc.id} onClick={() => navigate(`/documents/${doc.id}`)}>
              <div className="doc-card-icon">{fileIcon(doc.file_type)}</div>
              <div className="doc-card-body">
                <div className="doc-card-name">{doc.filename}</div>
                <div className="doc-card-meta">
                  {formatBytes(doc.file_size)} · {doc.file_type || 'unknown'} · {new Date(doc.created_at).toLocaleString()}
                </div>
                {doc.error_message && (
                  <div style={{ fontSize: '.78rem', color: '#dc2626', marginTop: 4 }}>
                    ⚠ {doc.error_message.slice(0, 80)}
                  </div>
                )}
              </div>
              <div className="doc-card-right">
                <StatusBadge status={doc.status} finalized={doc.is_finalized} />
                {(doc.status === 'queued' || doc.status === 'processing') && (
                  <span style={{ fontSize: '.75rem', color: '#6b7280' }}>
                    <span className="spinner" style={{ width: 12, height: 12, border: '2px solid #e5e7eb', borderTopColor: '#4f46e5' }} />
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Pagination ── */}
      {pages > 1 && (
        <div className="pagination">
          <button className="page-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>‹</button>
          {Array.from({ length: pages }, (_, i) => i + 1).map(p => (
            <button key={p} className={`page-btn ${p === page ? 'active' : ''}`} onClick={() => setPage(p)}>{p}</button>
          ))}
          <button className="page-btn" disabled={page === pages} onClick={() => setPage(p => p + 1)}>›</button>
        </div>
      )}
    </div>
  )
}
