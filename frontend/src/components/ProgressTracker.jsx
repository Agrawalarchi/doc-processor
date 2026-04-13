import { useEffect, useRef, useState } from 'react'
import { openProgressStream } from '../lib/api'

const STEP_LABELS = {
  job_started:                  'Job Started',
  document_parsing_started:     'Parsing Started',
  document_parsing_completed:   'Parsing Completed',
  field_extraction_started:     'Extraction Started',
  field_extraction_completed:   'Extraction Completed',
  storing_results:              'Storing Results',
  job_completed:                'Job Completed',
  job_failed:                   'Job Failed',
}

export default function ProgressTracker({ documentId, initialStatus, onComplete }) {
  const [events, setEvents]     = useState([])
  const [progress, setProgress] = useState(0)
  const [done, setDone]         = useState(
    initialStatus === 'completed' || initialStatus === 'failed'
  )
  const closeRef = useRef(null)

  useEffect(() => {
    if (done) return

    const close = openProgressStream(
      documentId,
      (evt) => {
        setEvents(prev => {
          // avoid duplicate events
          if (prev.some(e => e.event === evt.event && e.timestamp === evt.timestamp)) return prev
          return [...prev, evt]
        })
        if (evt.progress != null) setProgress(evt.progress)
        if (evt.event === 'job_completed' || evt.event === 'job_failed') {
          setDone(true)
          onComplete && onComplete(evt.event)
          close()
        }
      },
      () => setDone(true)
    )
    closeRef.current = close
    return () => close()
  }, [documentId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (done && events.length === 0) return null

  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="section-title">Processing Progress</div>

      {/* Progress bar */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '.82rem', color: '#6b7280' }}>
          <span>{done ? (events.at(-1)?.event === 'job_failed' ? 'Failed' : 'Complete') : 'Processing…'}</span>
          <span>{progress}%</span>
        </div>
        <div className="progress-wrap">
          <div
            className="progress-bar"
            style={{
              width: `${progress}%`,
              background: events.at(-1)?.event === 'job_failed'
                ? 'linear-gradient(90deg,#dc2626,#ef4444)'
                : undefined
            }}
          />
        </div>
      </div>

      {/* Event log */}
      {events.length > 0 && (
        <div className="steps">
          {events.map((e, i) => (
            <div className="step-row" key={i}>
              <div className={`step-dot ${e.event === 'job_failed' ? 'failed' : 'completed'}`}>
                {e.event === 'job_failed' ? '✕' : '✓'}
              </div>
              <div className="step-info">
                <div className="step-name">{STEP_LABELS[e.event] ?? e.event}</div>
                {e.message && <div className="step-msg">{e.message}</div>}
              </div>
              <div style={{ fontSize: '.75rem', color: '#9ca3af', flexShrink: 0 }}>
                {new Date(e.timestamp).toLocaleTimeString()}
              </div>
            </div>
          ))}
          {!done && (
            <div className="step-row">
              <div className="step-dot running" style={{ animation: 'spin .7s linear infinite' }}>
                <span className="spinner" style={{ width: 12, height: 12, border: '2px solid #bfdbfe', borderTopColor: '#1d4ed8' }} />
              </div>
              <div className="step-info">
                <div className="step-name" style={{ color: '#6b7280' }}>Working…</div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
