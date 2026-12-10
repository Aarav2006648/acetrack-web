import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { isAdminEmail } from '../lib/adminAccess'

// Separate from the regular staff ProtectedRoute: requires being signed
// in AND signed in as one of the specific admin-only accounts listed in
// adminAccess.js. A regular staff login (even a perfectly valid one)
// just gets sent back to the normal dashboard, with nothing on screen
// to suggest this page exists or why they were redirected.
export default function AdminProtectedRoute({ children }) {
  const { session, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-court-950 text-line-dim font-mono text-sm">
        Loading AceTrack…
      </div>
    )
  }

  if (!session) {
    return <Navigate to="/login?redirect=/admin-health" replace />
  }

  if (!isAdminEmail(session.user?.email)) {
    return <Navigate to="/" replace />
  }

  return children
}
