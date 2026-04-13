import { Navigate, Route, Routes } from 'react-router-dom'
import Navbar from './components/Navbar'
import DocumentDetailPage from './pages/DocumentDetailPage'
import DocumentsPage from './pages/DocumentsPage'
import UploadPage from './pages/UploadPage'

export default function App() {
  return (
    <>
      <Navbar />
      <Routes>
        <Route path="/"                   element={<Navigate to="/documents" replace />} />
        <Route path="/documents"          element={<DocumentsPage />} />
        <Route path="/documents/:id"      element={<DocumentDetailPage />} />
        <Route path="/upload"             element={<UploadPage />} />
        <Route path="*"                   element={<Navigate to="/documents" replace />} />
      </Routes>
    </>
  )
}
