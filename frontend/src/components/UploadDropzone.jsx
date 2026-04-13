import { useRef, useState } from 'react'

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function UploadDropzone({ files, onChange }) {
  const inputRef = useRef(null)
  const [dragOver, setDragOver] = useState(false)

  const addFiles = (incoming) => {
    const newList = [...files]
    Array.from(incoming).forEach(f => {
      if (!newList.some(existing => existing.name === f.name && existing.size === f.size)) {
        newList.push(f)
      }
    })
    onChange(newList)
  }

  const removeFile = (index) => {
    const next = files.filter((_, i) => i !== index)
    onChange(next)
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    addFiles(e.dataTransfer.files)
  }

  return (
    <div>
      <div
        className={`dropzone ${dragOver ? 'drag-over' : ''}`}
        onClick={() => inputRef.current.click()}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <div className="dropzone-icon">📂</div>
        <h3>Drop files here or click to browse</h3>
        <p>Supports any file type · Max 50 MB per file</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => addFiles(e.target.files)}
        />
      </div>

      {files.length > 0 && (
        <div style={{ marginTop: 16 }}>
          {files.map((f, i) => (
            <div className="file-item" key={i}>
              <div>
                <div className="file-item-name">📄 {f.name}</div>
                <div className="file-item-size">{formatBytes(f.size)} · {f.type || 'unknown type'}</div>
              </div>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => removeFile(i)}
              >
                ✕ Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
