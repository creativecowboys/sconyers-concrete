'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Fragment, useEffect, useState } from 'react'
import type { Role } from '@/lib/admin/types'
import Icon, { type IconName } from './Icons'

/** `settings`: tucked under Settings at the foot of the rail, not in the main list (Dave, Dec 14). */
type Item = { href: string; label: string; icon: IconName; officeOnly?: boolean; hint?: string; settings?: boolean }

const ITEMS: Item[] = [
  { href: '/admin', label: 'Home', icon: 'home' },
  // Crew logins see only the schedule (Home), photo upload and the drawings
  // in Docs: no job board, no billing (Dave, Dec 17).
  { href: '/admin/jobs', label: 'Jobs', icon: 'jobs', officeOnly: true },
  { href: '/admin/upload', label: 'Upload', icon: 'upload' },
  { href: '/admin/media', label: 'Photos', icon: 'photos', officeOnly: true },
  { href: '/admin/docs', label: 'Docs', icon: 'docs', hint: 'Drawings, shared files and forms' },
    { href: '/admin/schedule', label: 'Schedule', icon: 'calendar', officeOnly: true, hint: 'Who is on which job, by day' },
  { href: '/admin/crews', label: 'Crews', icon: 'crews', officeOnly: true, hint: 'Calendar links and crew list' },
  { href: '/admin/google', label: 'Google', icon: 'google', officeOnly: true, hint: 'Photos waiting for the listing', settings: true },
]

function isActive(pathname: string | null, href: string) {
  return href === '/admin'
    ? pathname === '/admin'
    : pathname === href || Boolean(pathname?.startsWith(`${href}/`))
}

/**
 * The admin's navigation, in two shapes:
 *   side — the left rail on a laptop (980px and up): every section, icon + label.
 *   tabs — the bottom tab bar on a phone, where the thumb is. Five slots: Home,
 *          Jobs, Upload (raised, red — the one thing the field does most),
 *          Photos, and a fifth. Field crews get Docs there; the office has
 *          two more sections, so the fifth is "More", which opens a sheet.
 * Which one shows is CSS only (see .adm-side / .adm-tabs in admin.css).
 */
export default function AdminNav({ role, variant }: { role: Role; variant: 'side' | 'tabs' }) {
  const pathname = usePathname()
  const items = ITEMS.filter((item) => !item.officeOnly || role === 'office')

  if (variant === 'side') {
    return <SideNav items={items} pathname={pathname} />
  }

  return <TabBar items={items} pathname={pathname} />
}

function SideNav({ items, pathname }: { items: Item[]; pathname: string | null }) {
  const main = items.filter((item) => !item.settings)
  const settings = items.filter((item) => item.settings)
  const settingsActive = settings.some((item) => isActive(pathname, item.href))
  const [open, setOpen] = useState(settingsActive)
  useEffect(() => {
    if (settingsActive) setOpen(true)
  }, [settingsActive])

  return (
    <>
      <nav className="adm-side-nav" aria-label="Admin sections">
        {main.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(pathname, item.href) ? 'page' : undefined}
          >
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>

      {settings.length > 0 ? (
        <div className="adm-side-settings">
          {open ? (
            <nav className="adm-side-nav adm-side-settings-list" id="adm-settings-list" aria-label="Settings">
              {settings.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive(pathname, item.href) ? 'page' : undefined}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </nav>
          ) : null}
          <button
            type="button"
            className="adm-side-settings-btn"
            aria-expanded={open}
            aria-controls="adm-settings-list"
            onClick={() => setOpen((value) => !value)}
          >
            <Icon name="settings" />
            <span>Settings</span>
            <span className="adm-side-settings-caret" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </>
  )
}

function TabBar({ items, pathname }: { items: Item[]; pathname: string | null }) {
  const [open, setOpen] = useState(false)

  // Close the sheet whenever the page changes.
  useEffect(() => setOpen(false), [pathname])

  const primary = items.slice(0, 4)
  const rest = items.slice(4)
  const single = rest.length === 1 ? rest[0] : null
  const moreActive = rest.some((item) => isActive(pathname, item.href))

  return (
    <>
      {open ? (
        <div className="adm-sheet-backdrop" onClick={() => setOpen(false)}>
          <div
            className="adm-sheet"
            id="adm-more-sheet"
            role="dialog"
            aria-label="More sections"
            onClick={(event) => event.stopPropagation()}
          >
            {rest.map((item, i) => (
              <Fragment key={item.href}>
              {item.settings && !rest[i - 1]?.settings ? <p className="adm-sheet-heading">Settings</p> : null}
              <Link
                href={item.href}
                className="adm-sheet-link"
                aria-current={isActive(pathname, item.href) ? 'page' : undefined}
              >
                <span className="adm-sheet-icon">
                  <Icon name={item.icon} />
                </span>
                <span>
                  <strong>{item.label}</strong>
                  {item.hint ? <small>{item.hint}</small> : null}
                </span>
              </Link>
              </Fragment>
            ))}
          </div>
        </div>
      ) : null}

      <nav className="adm-tabs" aria-label="Admin sections">
        {primary.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={item.href === '/admin/upload' ? 'adm-tab adm-tab-upload' : 'adm-tab'}
            aria-current={isActive(pathname, item.href) ? 'page' : undefined}
          >
            <span className="adm-tab-icon">
              <Icon name={item.icon} />
            </span>
            <span>{item.label}</span>
          </Link>
        ))}

        {single ? (
          <Link
            href={single.href}
            className="adm-tab"
            aria-current={isActive(pathname, single.href) ? 'page' : undefined}
          >
            <span className="adm-tab-icon">
              <Icon name={single.icon} />
            </span>
            <span>{single.label}</span>
          </Link>
        ) : rest.length > 1 ? (
          <button
            type="button"
            className="adm-tab"
            aria-expanded={open}
            aria-controls="adm-more-sheet"
            aria-current={moreActive ? 'page' : undefined}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="adm-tab-icon">
              <Icon name="more" />
            </span>
            <span>More</span>
          </button>
        ) : null}
      </nav>
    </>
  )
}
