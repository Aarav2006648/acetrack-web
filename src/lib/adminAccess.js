// Emails allowed into the hidden /admin-health page. This list is meant
// to stay short — just you, not the regular club staff login — so it's
// kept as a plain in-code list rather than a database table. To add or
// remove someone, edit this array and redeploy.
export const ADMIN_EMAILS = [
  'REPLACE_WITH_YOUR_ADMIN_EMAIL@example.com',
]

export function isAdminEmail(email) {
  if (!email) return false
  const normalized = email.trim().toLowerCase()
  return ADMIN_EMAILS.some((e) => e.toLowerCase() === normalized)
}
