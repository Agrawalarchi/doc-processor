export default function StatusBadge({ status, finalized }) {
  if (finalized) return <span className="badge badge-finalized">Finalized</span>

  const map = {
    queued:     'badge-queued',
    processing: 'badge-processing',
    completed:  'badge-completed',
    failed:     'badge-failed',
  }
  return <span className={`badge ${map[status] ?? 'badge-queued'}`}>{status}</span>
}
