import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'

function formatDate(dateStr) {
  if (!dateStr) return '—'
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString('en-AE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export default function AdminHealthCheck() {
  const { signOut } = useAuth()
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const [lastRunAt, setLastRunAt] = useState(null)
  const [flagged, setFlagged] = useState([])
  const [reviewingId, setReviewingId] = useState(null)
  const [fixingId, setFixingId] = useState(null)
  const [fixedIds, setFixedIds] = useState(new Set())

  // Compares each member's own stored "classes used" count against how
  // many times they've genuinely checked in since their most recent
  // renewal — the attendance log is the one thing nobody can quietly
  // overwrite, so it's the ground truth this whole check is built on.
  // Runs across EVERY member regardless of Active/Inactive status, since
  // the stored count can go stale either way.
  async function runCheck() {
    setChecking(true)
    setCheckError('')
    setFlagged([])
    setReviewingId(null)

    const { data: students, error: studentsError } = await supabase
      .from('students')
      .select('id, full_name, phone, status, package_id, remaining_classes, classes_used, packages(package_name, is_unlimited, total_classes)')

    if (studentsError) {
      setChecking(false)
      setCheckError(studentsError.message)
      return
    }

    // Only members on a real, limited package can be checked this way —
    // no package on file, or an unlimited one, has nothing to compare.
    const candidates = (students || []).filter(
      (s) => s.package_id && s.packages && !s.packages.is_unlimited
    )

    if (candidates.length === 0) {
      setChecking(false)
      setLastRunAt(new Date())
      return
    }

    const ids = candidates.map((s) => s.id)

    const { data: history, error: historyError } = await supabase
      .from('package_history')
      .select('student_id, start_date, renewed_on')
      .in('student_id', ids)
      .order('renewed_on', { ascending: false })

    if (historyError) {
      setChecking(false)
      setCheckError(historyError.message)
      return
    }

    // Keep only the first (most recent) package_history row per student —
    // that row's start_date marks when their CURRENT package began.
    const latestStartByStudent = new Map()
    for (const row of history || []) {
      if (!latestStartByStudent.has(row.student_id)) {
        latestStartByStudent.set(row.student_id, row.start_date)
      }
    }

    // One attendance-count query per candidate — this page is for an
    // occasional manual check, not something that loads on every visit,
    // so simplicity wins over trimming this down to a single query.
    const results = await Promise.all(
      candidates.map(async (s) => {
        const startDate = latestStartByStudent.get(s.id)
        if (!startDate) return null

        const { count, error } = await supabase
          .from('attendance')
          .select('id', { count: 'exact', head: true })
          .eq('student_id', s.id)
          .gte('attendance_date', startDate)

        if (error || count == null) return null

        if (count === (s.classes_used ?? 0)) return null

        const totalClasses = s.packages.total_classes ?? 0
        const proposedClassesUsed = count
        const proposedRemaining = Math.max(0, totalClasses - count)

        return {
          id: s.id,
          full_name: s.full_name,
          phone: s.phone,
          status: s.status,
          package_name: s.packages.package_name,
          totalClasses,
          currentStartDate: startDate,
          systemClassesUsed: s.classes_used ?? 0,
          systemRemaining: s.remaining_classes ?? 0,
          realCheckIns: count,
          proposedClassesUsed,
          proposedRemaining,
        }
      })
    )

    setFlagged(results.filter(Boolean).sort((a, b) => a.full_name.localeCompare(b.full_name)))
    setChecking(false)
    setLastRunAt(new Date())
  }

  async function confirmFix(row) {
    setFixingId(row.id)

    const { error } = await supabase
      .from('students')
      .update({
        classes_used: row.proposedClassesUsed,
        remaining_classes: row.proposedRemaining,
      })
      .eq('id', row.id)

    setFixingId(null)

    if (error) {
      window.alert(`Could not apply the fix: ${error.message}`)
      return
    }

    setFixedIds((prev) => new Set(prev).add(row.id))
    setReviewingId(null)
  }

  return (
    <div className="min-h-screen bg-court-950 text-line px-4 py-8">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-start justify-between gap-3 mb-6">
          <div>
            <h1 className="font-display text-2xl tracking-wide">MEMBER DATA HEALTH CHECK</h1>
            <p className="text-sm text-line-dim mt-1">
              Not linked from anywhere else in the app. Checks every member's stored class count
              against their real attendance log.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link to="/" className="text-xs text-line-dim hover:text-line underline">
              Dashboard
            </Link>
            <button
              onClick={signOut}
              className="text-xs text-line-dim hover:text-line underline"
            >
              Sign out
            </button>
          </div>
        </div>

        <div className="bg-court-900 border border-court-700 rounded-xl p-5 mb-6">
          <p className="text-xs text-line-dim mb-4">
            This compares each member's "classes used" number against how many times they've
            actually checked in since their last renewal. A mismatch usually means a real
            check-in happened but the running count didn't move that time. It can occasionally
            also flag someone whose count was changed on purpose (a bonus class, a refund) —
            always read the reasoning before fixing anything, don't just fix everything in the
            list blindly.
          </p>
          <button
            onClick={runCheck}
            disabled={checking}
            className="bg-chalk hover:bg-chalk-bright text-court-950 font-semibold px-5 py-2.5 rounded-md text-sm disabled:opacity-60"
          >
            {checking ? 'Checking every member…' : 'Run check now'}
          </button>
          {lastRunAt && !checking && (
            <span className="ml-3 text-xs text-line-dim">
              Last run {lastRunAt.toLocaleString('en-AE')}
            </span>
          )}
          {checkError && <p className="text-sm text-danger mt-3">{checkError}</p>}
        </div>

        {!checking && lastRunAt && flagged.length === 0 && (
          <p className="text-sm text-net bg-net/10 border border-net/30 rounded-md px-4 py-3">
            Nobody's numbers are currently off — everything matches real attendance.
          </p>
        )}

        {flagged.length > 0 && (
          <div className="space-y-3">
            <p className="text-sm text-line-dim">
              {flagged.length} member{flagged.length === 1 ? '' : 's'} with a mismatch:
            </p>
            {flagged.map((row) => {
              const isFixed = fixedIds.has(row.id)
              const isReviewing = reviewingId === row.id
              return (
                <div
                  key={row.id}
                  className={`bg-court-900 border rounded-xl p-4 ${
                    isFixed ? 'border-net/40' : 'border-danger/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">{row.full_name}</p>
                      <p className="text-xs text-line-dim">
                        {row.phone} · {row.status} · {row.package_name}
                      </p>
                    </div>
                    {isFixed ? (
                      <span className="text-xs text-net shrink-0">Fixed ✓</span>
                    ) : (
                      <button
                        onClick={() => setReviewingId(isReviewing ? null : row.id)}
                        className="text-xs bg-court-700 hover:bg-court-600 text-line px-3 py-1.5 rounded-md font-medium transition-colors shrink-0"
                      >
                        {isReviewing ? 'Close' : 'Review'}
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-line-dim mt-2">
                    Current package started {formatDate(row.currentStartDate)}. Checked in{' '}
                    <strong className="text-line">{row.realCheckIns}</strong> time
                    {row.realCheckIns === 1 ? '' : 's'} since then, but the system shows{' '}
                    <strong className="text-line">{row.systemClassesUsed}</strong> done.
                  </p>

                  {isReviewing && !isFixed && (
                    <div className="mt-3 pt-3 border-t border-court-700 space-y-3">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="bg-court-800 rounded-md p-2.5">
                          <p className="text-line-dim mb-1">Currently stored</p>
                          <p>Classes done: {row.systemClassesUsed}</p>
                          <p>Remaining: {row.systemRemaining}</p>
                        </div>
                        <div className="bg-court-800 rounded-md p-2.5">
                          <p className="text-line-dim mb-1">Would change to</p>
                          <p>Classes done: {row.proposedClassesUsed}</p>
                          <p>Remaining: {row.proposedRemaining}</p>
                        </div>
                      </div>
                      <p className="text-[11px] text-line-dim">
                        Package size: {row.totalClasses} classes. If you know this member was
                        deliberately given a bonus or refunded class, don't apply this —
                        it would undo that instead of fixing an error.
                      </p>
                      <button
                        onClick={() => confirmFix(row)}
                        disabled={fixingId === row.id}
                        className="w-full bg-net hover:bg-net/80 text-court-950 font-semibold py-2 rounded-md text-sm disabled:opacity-60"
                      >
                        {fixingId === row.id ? 'Applying…' : 'Confirm — apply this fix'}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
