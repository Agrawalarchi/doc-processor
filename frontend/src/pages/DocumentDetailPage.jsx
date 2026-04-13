import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import ProgressTracker from '../components/ProgressTracker'
import StatusBadge from '../components/StatusBadge'
import { exportUrl, finalizeDocument, getDocument, retryDocument, updateReview } from '../lib/api'

function formatBytes(b) {
  if (b < 1024) return `${b} B`
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1048576).toFixed(1)} MB`
}

// ── Editable result form ───────────────────────────────────────────────────────
function ResultEditor({ result, onSaved, onFinalized }) {
  const [title,    setTitle]    = useState(result.title    ?? '')
  const [category, setCategory] = useState(result.category ?? '')
  const [summary,  setSummary]  = useState(result.summary  ?? '')
  const [keywords, setKeywords] = useState(result.keywords ?? [])
  const [kwInput,  setKwInput]  = useState('')
  const [saving,   setSaving]   = useState(false)
  const [finalizing, setFinalizing] = useState(false)
  const [msg, setMsg] = useState(null)

  const addKeyword = () => {
    const kw = kwInput.trim()
    if (kw && !keywords.includes(kw)) setKeywords(ks => [...ks, kw])
    setKwInput('')
  }

  const removeKeyword = (kw) => setKeywords(ks => ks.filter(k => k !== kw))

  const save = async () => {
    setSaving(true); setMsg(null)
    try {
      await onSaved({ title, category, summary, keywords })
      setMsg({ type: 'success', text: '✓ Changes saved.' })
    } catch (e) {
      setMsg({ type: 'error', text: e.message })
    } finally {
      setSaving(false)
    }
  }

  const finalize = async () => {
    if (!window.confirm('Finalize this document? You will not be able to edit it afterwards.')) return
    setFinalizing(true); setMsg(null)
    try {
      await onFinalized()
      setMsg({ type: 'success', text: '✓ Document finalized.' })
    } catch (e) {
      setMsg({ type: 'error', text: e.message })
    } finally {
      setFinalizing(false)
    }
  }

  const readOnly = result.is_finalized

  return (
    <div>
      {msg && <div className={`alert alert-${msg.type}`}>{msg.text}</div>}

      <div className="form-group">
        <label className="label">Title</label>
        <input className="input" value={title} onChange={e => setTitle(e.target.value)} disabled={readOnly} />
      </div>

      <div className="form-group">
        <label className="label">Category</label>
        <input className="input" value={category} onChange={e => setCategory(e.target.value)} disabled={readOnly} />
      </div>

      <div className="form-group">
        <label className="label">Summary</label>
        <textarea className="textarea" rows={5} value={summary} onChange={e => setSummary(e.target.value)} disabled={readOnly} />
      </div>

      <div className="form-group">
        <label className="label">Keywords</label>
        <div className="keyword-list">
          {keywords.map(kw => (
            <span className="keyword-chip" key={kw}>
              {kw}
              {!readOnly && (
                <button className="keyword-chip-remove" onClick={() => removeKeyword(kw)}>✕</button>
              )}
            </span>
          ))}
        </div>
        {!readOnly && (
          <div className="keyword-input-row">
            <input
              className="input"
              placeholder="Add keyword…"
              value={kwInput}
              onChange={e => setKwInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addKeyword()}
            />
            <button className="btn btn-outline btn-sm" onClick={addKeyword}>Add</button>
          </div>
        )}
      </div>

      {!readOnly && (
        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? <><span className="spinner" /> Saving…</> : '💾 Save Changes'}
          </button>
          <button className="btn btn-success" onClick={finalize} disabled={finalizing}>
            {finalizing ? <><span className="spinner" /> Finalizing…</> : '✅ Finalize'}
          </button>
        </div>
      )}

      {readOnly && (
        <div className="alert alert-info" style={{ marginTop: 8 }}>
          🔒 This document is finalized and cannot be edited.
        </div>
      )}
    </div>
  )
}

// ── Steps timeline ─────────────────────────────────────────────────────────────
function StepsTimeline({ steps }) {
  if (!steps.length) return <p style={{ color: '#9ca3af', fontSize: '.875rem' }}>No steps recorded yet.</p>

  const dotSymbol = { pending: '○', running: '◉', completed: '✓', failed: '✕' }

  return (
    <div className="steps">
      {steps.map((s, i) => (
        <div className="step-row" key={i}>
          <div className={`step-dot ${s.status}`}>{dotSymbol[s.status] ?? '•'}</div>
          <div className="step-info">
            <div className="step-name">{s.step_name.replace(/_/g, ' ')}</div>
            {s.message && <div className="step-msg">{s.message}</div>}
            {s.started_at && (
              <div className="step-msg">
                Started: {new Date(s.started_at).toLocaleTimeString()}
                {s.completed_at && ` · Done: ${new Date(s.completed_at).toLocaleTimeString()}`}
              </div>
            )}
          </div>
          <span className={`badge badge-${s.status === 'completed' ? 'completed' : s.status === 'failed' ? 'failed' : s.status === 'running' ? 'processing' : 'queued'}`}
            style={{ alignSelf: 'flex-start', flexShrink: 0 }}>
            {s.status}
          </span>
        </div>
      ))}
    </div>
  )
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function DocumentDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [doc, setDoc]       = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]   = useState(null)

  const load = useCallback(async () => {
    try {
      const data = await getDocument(id)
      setDoc(data)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { load() }, [load])

  const handleProgressComplete = (event) => {
    // Reload document data once processing finishes
    setTimeout(load, 800)
  }

  const handleSave = async (data) => {
    await updateReview(id, data)
    await load()
  }

  const handleFinalize = async () => {
    await finalizeDocument(id)
    await load()
  }

  const handleRetry = async () => {
    try {
      await retryDocument(id)
      await load()
    } catch (e) {
      alert(e.message)
    }
  }

  if (loading) return (
    <div className="loading-page">
      <span className="spinner" /> Loading document…
    </div>
  )

  if (error) return (
    <div className="page">
      <div className="alert alert-error">⚠ {error}</div>
      <button className="btn btn-secondary" onClick={() => navigate('/documents')}>← Back</button>
    </div>
  )

  return (
    <div className="page">
      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, marginBottom: 24, flexWrap: 'wrap' }}>
        <button className="btn btn-outline btn-sm" onClick={() => navigate('/documents')} style={{ marginTop: 4 }}>
          ← Back
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: '1.3rem', fontWeight: 700, color: '#111827' }}>{doc.filename}</h1>
            <StatusBadge status={doc.status} finalized={doc.result?.is_finalized} />
          </div>
          <div style={{ fontSize: '.83rem', color: '#6b7280', marginTop: 4 }}>
            {formatBytes(doc.file_size)} · {doc.file_type} · Uploaded {new Date(doc.created_at).toLocaleString()}
          </div>
        </div>

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {doc.status === 'failed' && (
            <button className="btn btn-danger btn-sm" onClick={handleRetry}>🔄 Retry</button>
          )}
          {doc.result && (
            <div className="export-row">
              <a className="btn btn-outline btn-sm" href={exportUrl(id, 'json')} download>
                ⬇ JSON
              </a>
              <a className="btn btn-outline btn-sm" href={exportUrl(id, 'csv')} download>
                ⬇ CSV
              </a>
            </div>
          )}
        </div>
      </div>

      {/* ── Error message ── */}
      {doc.error_message && (
        <div className="alert alert-error" style={{ marginBottom: 20 }}>
          ⚠ Error: {doc.error_message}
        </div>
      )}

      {/* ── Live progress (only while processing) ── */}
      {(doc.status === 'queued' || doc.status === 'processing') && (
        <ProgressTracker
          documentId={id}
          initialStatus={doc.status}
          onComplete={handleProgressComplete}
        />
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 20, alignItems: 'start' }}>
        {/* ── Left: result ── */}
        <div>
          {doc.result ? (
            <div className="card">
              <div className="section-title">
                Extracted Fields
                {doc.result.is_finalized && (
                  <span className="badge badge-finalized" style={{ marginLeft: 10, fontSize: '.7rem' }}>Finalized</span>
                )}
              </div>
              <ResultEditor
                result={doc.result}
                onSaved={handleSave}
                onFinalized={handleFinalize}
              />
            </div>
          ) : (
            <div className="card">
              <div className="empty-state" style={{ padding: '40px 0' }}>
                <div className="empty-state-icon">⏳</div>
                <p>Results will appear here once processing completes.</p>
              </div>
            </div>
          )}
        </div>

        {/* ── Right: metadata + steps ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Metadata */}
          <div className="card">
            <div className="section-title">File Info</div>
            <div className="field-row" style={{ flexDirection: 'column', gap: 10 }}>
              {[
                ['Filename',    doc.filename],
                ['Type',        doc.file_type],
                ['Size',        formatBytes(doc.file_size)],
                ['Status',      <StatusBadge key="s" status={doc.status} finalized={doc.result?.is_finalized} />],
                ['Uploaded',    new Date(doc.created_at).toLocaleString()],
                ['Updated',     new Date(doc.updated_at).toLocaleString()],
                ...(doc.result?.finalized_at ? [['Finalized', new Date(doc.result.finalized_at).toLocaleString()]] : []),
              ].map(([label, val]) => (
                <div key={label}>
                  <div className="field-label">{label}</div>
                  <div className="field-val">{val}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Processing steps */}
          <div className="card">
            <div className="section-title">Processing Steps</div>
            <StepsTimeline steps={doc.steps ?? []} />
          </div>
        </div>
      </div>
    </div>
  )
}
