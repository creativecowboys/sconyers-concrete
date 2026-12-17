import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { displayName, getProfile } from '@/lib/admin/auth'
import AdminNav from './_components/AdminNav'
import Icon from './_components/Icons'
import PullToRefresh from './_components/PullToRefresh'
import { signOut } from './_actions/session'
import './admin.css'

export const metadata: Metadata = {
  title: { absolute: 'Sconyers Concrete — Staff Admin' },
  // Never index the admin. Reinforced by app/robots.ts and by the
  // X-Robots-Tag header proxy.ts sets on every /admin response.
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
}

// Every admin route reads cookies and live data. Nothing here is ever static.
export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await getProfile()

  // Signed out (the login page, the callback): no shell, just the page.
  if (!profile) {
    return (
      <div className="adm">
        <main className="adm-main adm-main-bare">{children}</main>
      </div>
    )
  }

  const name = displayName(profile)
  const role = profile.role === 'office' ? 'Office' : 'Field crew'
  const initial = name.trim().charAt(0).toUpperCase() || '?'

  return (
    <div className="adm adm-shell">
      {/* Laptop: a left rail with every section and who is signed in. */}
      <aside className="adm-side">
        <Link href="/admin" className="adm-brand">
          <Image src="/images/logo.png" alt="" width={40} height={40} priority />
          <span>
            Sconyers
            <small>Staff Admin</small>
          </span>
        </Link>

        <AdminNav role={profile.role} variant="side" />

        <div className="adm-side-user">
          <span className="adm-avatar" aria-hidden="true">
            {initial}
          </span>
          <span className="adm-side-who">
            <strong>{name}</strong>
            <small>{role}</small>
          </span>
          <form action={signOut}>
            <button type="submit" className="adm-icon-btn" title="Sign out" aria-label="Sign out">
              <Icon name="signout" size={20} />
            </button>
          </form>
        </div>
      </aside>

      {/* Phone: a slim top bar; the sections live in the tab bar at the bottom. */}
      <header className="adm-top">
        <Link href="/admin" className="adm-brand">
          <Image src="/images/logo.png" alt="" width={32} height={32} priority />
          <span>
            Sconyers
            <small>Staff Admin</small>
          </span>
        </Link>
        <form action={signOut} className="adm-top-user">
          <span className="adm-avatar" aria-hidden="true">
            {initial}
          </span>
          <button type="submit" className="adm-top-signout">
            Sign out
          </button>
        </form>
      </header>

      <main className="adm-main">{children}</main>

      <AdminNav role={profile.role} variant="tabs" />
      <PullToRefresh />
    </div>
  )
}
