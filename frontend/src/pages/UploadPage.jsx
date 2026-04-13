import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import UploadDropzone from '../components/UploadDropzone'
import { uploadDocuments } from '../lib/api'

export default function UploadPage() {
  const [files, setFiles]       = useState([])
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState(null)
  const [success, setSuccess]   = useState(null)
  const navigate = useNavigate()

  const handleUpload = async () => {
    if (!files.length) return
    setLoading(true)
    setError(null)
    setSuccess(null)
    try {
      const result = await uploadDocuments(files)
      setSuccess(`✓ ${result.uploaded} file${result.uploaded !== 1 ? 's' : ''} queued for processing.`)
      setFiles([])
      setTimeout(() => navigate('/documents'), 1500)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page">
      <div className="page-title">Upload Documents</div>

      {error   && <div className="alert alert-error">⚠ {error}</div>}
      {success && <div className="alert alert-success">{success} Redirecting…</div>}

      <div className="card">
        <UploadDropzone files={files} onChange={setFiles} />

        <div style={{ marginTop: 24, display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
          <button
            className="btn btn-secondary"
            onClick={() => setFiles([])}
            disabled={!files.length || loading}
          >
            Clear All
          </button>
          <button
            className="btn btn-primary"
            onClick={handleUpload}
            disabled={!files.length || loading}
          >
            {loading ? <><span className="spinner" /> Uploading…</> : `Upload ${files.length ? `(${files.length})` : ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}
