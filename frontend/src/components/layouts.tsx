import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  Brain,
  Calendar,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  FileText,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
  Sparkles,
  Store,
  Wallet,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { usePandai } from '../lib/store'
import { inisial, tanggalLengkap } from '../lib/format'
import type { Role } from '../lib/types'
import { cn } from './ui'

const TAHUN_INI = new Date().getFullYear()

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-[10px] bg-[var(--color-lime)] text-[#090a0c] shadow-[0_8px_18px_-10px_rgba(124,140,255,.9)]">
        <Store size={16} strokeWidth={2.4} />
      </span>
      <span className="display text-[19px] font-semibold tracking-[-0.04em] text-[var(--color-ink)]">PANDAI</span>
    </Link>
  )
}

export function PublicLayout() {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const links = [
    { to: '/', label: 'Beranda' },
    { to: '/chat', label: 'Simulasi WhatsApp' },
  ]
  return (
    <div className="min-h-dvh">
      <header className="surface-blur sticky top-0 z-40 border-b border-[var(--color-line)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 md:px-6">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Navigasi publik">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3.5 py-2 text-[13.5px] font-medium text-[var(--color-mute)] transition hover:bg-[rgba(255,255,255,.05)] hover:text-[var(--color-ink)]',
                    isActive && 'bg-[rgba(124,140,255,.12)] text-[var(--color-ink)] hover:bg-[rgba(124,140,255,.16)]',
                  )
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            <Link className="btn btn-outline btn-sm" to="/login">
              Masuk pengelola
            </Link>
            <Link className="btn btn-primary btn-sm" to="/chat">
              Coba chat AI
            </Link>
          </div>
          <button type="button" className="btn btn-ghost btn-icon md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {open ? (
          <div className="border-t border-[var(--color-line)] bg-[var(--color-panel)] px-4 py-3 md:hidden">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                onClick={() => setOpen(false)}
                className={({ isActive }) => cn('nav-item', isActive && 'active')}
              >
                {l.label}
              </NavLink>
            ))}
            <Link to="/login" onClick={() => setOpen(false)} className="nav-item mt-1">
              <LogOut size={16} /> Masuk pengelola
            </Link>
          </div>
        ) : null}
      </header>
      <main key={location.pathname}>
        <Outlet />
      </main>
      <footer className="mt-20 border-t border-[var(--color-line)]">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-11 md:grid-cols-3 md:px-6">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-[var(--color-mute)]">
              Agen AI niaga digital untuk toko material bangunan. AI menyiapkan, manusia memutuskan.
            </p>
          </div>
          <div className="text-sm text-[var(--color-mute)]">
            <div className="eyebrow mb-3">Kanal pelanggan</div>
            <div className="font-medium text-[var(--color-ink)]">WhatsApp</div>
            <div className="mt-1 leading-relaxed">
              Pelanggan bertanya, membandingkan merek, menghitung kebutuhan, dan memesan lewat chat.
            </div>
          </div>
          <div className="text-sm text-[var(--color-mute)]">
            <div className="eyebrow mb-3">Navigasi</div>
            <div className="flex flex-col gap-2">
              <Link className="transition hover:text-[var(--color-ink)]" to="/chat">
                Simulasi chat WhatsApp
              </Link>
              <Link className="transition hover:text-[var(--color-ink)]" to="/login">
                Portal admin & supir
              </Link>
            </div>
          </div>
        </div>
        <div className="border-t border-[var(--color-line)] py-4 text-center text-xs text-[var(--color-dim)]">
          © {TAHUN_INI} PANDAI
        </div>
      </footer>
    </div>
  )
}

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  badge?: number
  end?: boolean
}

interface NavGroup {
  id: string
  title: string
  icon: LucideIcon
  items: NavItem[]
}

function itemCocok(pathname: string, item: NavItem): boolean {
  if (item.end) return pathname === item.to
  return pathname === item.to || pathname.startsWith(`${item.to}/`)
}

function badgeTampil(jumlah?: number): string | null {
  if (!jumlah || jumlah <= 0) return null
  return jumlah > 99 ? '99+' : String(jumlah)
}

function SidebarNav({
  groups,
  openGroups,
  onToggle,
  onNavigate,
}: {
  groups: NavGroup[]
  openGroups: Record<string, boolean>
  onToggle: (id: string) => void
  onNavigate?: () => void
}) {
  const location = useLocation()
  return (
    <nav aria-label="Navigasi utama" className="space-y-1.5">
      {groups.map((group) => {
        const terbuka = Boolean(openGroups[group.id])
        const aktifDiGrup = group.items.some((item) => itemCocok(location.pathname, item))
        const jumlahBadge = group.items.reduce((total, item) => total + (item.badge ?? 0), 0)
        const idItem = `sidebar-grup-${group.id}`
        return (
          <div key={group.id} className="sidebar-group">
            <button
              type="button"
              className={cn('nav-group-toggle', aktifDiGrup && 'is-active')}
              onClick={() => onToggle(group.id)}
              aria-expanded={terbuka}
              aria-controls={idItem}
            >
              <group.icon size={15} className="shrink-0" aria-hidden="true" />
              <span className="flex-1 text-left">{group.title}</span>
              {jumlahBadge > 0 && !terbuka ? (
                <span className="nav-group-count">{jumlahBadge > 99 ? '99+' : jumlahBadge}</span>
              ) : null}
              <ChevronDown
                size={14}
                className={cn('shrink-0 text-[var(--color-dim)] transition-transform duration-200', terbuka && 'rotate-180')}
                aria-hidden="true"
              />
            </button>
            <div id={idItem} className={cn('sidebar-group-items', terbuka && 'open')}>
              <div>
                <div className="sidebar-tree">
                  {group.items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) => cn('nav-item nav-child', isActive && 'active')}
                    >
                      <item.icon size={15} aria-hidden="true" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {badgeTampil(item.badge) ? <span className="nav-badge">{badgeTampil(item.badge)}</span> : null}
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </nav>
  )
}

function UserCard({
  nama,
  username,
  role,
  onLogout,
}: {
  nama: string
  username: string
  role: Role
  onLogout: () => void
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[rgba(124,140,255,.2)] bg-[rgba(124,140,255,.12)] text-sm font-semibold text-[var(--color-lime)]">
        {inisial(nama)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-[var(--color-ink)]">{nama}</div>
        <div className="truncate text-xs text-[var(--color-dim)]">
          @{username} · {role === 'admin' ? 'Admin' : 'Sopir'}
        </div>
      </div>
      <button type="button" className="btn btn-ghost btn-icon" onClick={onLogout} aria-label="Keluar" title="Keluar">
        <LogOut size={16} />
      </button>
    </div>
  )
}

export function AdminLayout() {
  const { user, ringkasan, refreshRingkasan, logout } = usePandai()
  const [open, setOpen] = useState(false)
  const [sekarang] = useState(() => new Date())
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    void refreshRingkasan()
  }, [location.pathname, refreshRingkasan])

  const tindakan =
    (ringkasan?.order_menunggu_admin ?? 0) +
    (ringkasan?.bukti_bayar_perlu_dicek ?? 0) +
    (ringkasan?.bukti_kirim_perlu_dicek ?? 0) +
    (ringkasan?.order_perlu_cek_mutasi ?? 0)
  const notifBadge = (ringkasan?.pertanyaan_belum_dibalas ?? 0) + (ringkasan?.pesan_gagal_terkirim ?? 0)

  const groups: NavGroup[] = [
    {
      id: 'operasional',
      title: 'Operasional',
      icon: Layers,
      items: [
        { to: '/admin', label: 'Ikhtisar', icon: LayoutDashboard, end: true },
        { to: '/admin/persetujuan', label: 'Persetujuan', icon: CheckSquare, badge: tindakan },
        { to: '/admin/transaksi', label: 'Transaksi', icon: Receipt },
        { to: '/admin/kasir', label: 'Kasir', icon: ShoppingCart },
        {
          to: '/admin/chat',
          label: 'Pelanggan & chat',
          icon: MessageSquare,
          badge: ringkasan?.pertanyaan_belum_dibalas ?? 0,
        },
        {
          to: '/admin/penggantian',
          label: 'Penggantian barang',
          icon: RefreshCw,
          badge: ringkasan?.penggantian_diproses ?? 0,
        },
        { to: '/admin/jadwal', label: 'Jadwal kirim', icon: Calendar },
      ],
    },
    {
      id: 'ai-inventaris',
      title: 'AI & inventaris',
      icon: Sparkles,
      items: [
        { to: '/admin/rencana', label: 'Rencana AI', icon: Brain },
        { to: '/admin/barang', label: 'Barang', icon: Package },
        { to: '/admin/stok', label: 'Stok', icon: Store, badge: ringkasan?.stok_menipis ?? 0 },
        {
          to: '/admin/restok',
          label: 'Saran restok',
          icon: ClipboardList,
          badge: ringkasan?.restok_menunggu ?? 0,
        },
      ],
    },
    {
      id: 'keuangan',
      title: 'Keuangan',
      icon: Wallet,
      items: [
        { to: '/admin/kas', label: 'Bon & pengingat', icon: Wallet, badge: ringkasan?.pengingat_menunggu ?? 0 },
        { to: '/admin/laporan', label: 'Laporan', icon: BarChart3 },
      ],
    },
    {
      id: 'sistem',
      title: 'Sistem & lainnya',
      icon: Settings,
      items: [
        { to: '/admin/pengaturan', label: 'Ongkir & info toko', icon: Settings },
        { to: '/admin/notifikasi', label: 'Notifikasi', icon: Bell, badge: notifBadge },
        { to: '/admin/log', label: 'Log & aktivitas', icon: FileText },
      ],
    },
  ]

  const activeItem = groups.flatMap((group) => group.items).find((item) => itemCocok(location.pathname, item))
  const activeGroup = groups.find((group) => group.items.some((item) => itemCocok(location.pathname, item)))
  const activeGroupId = activeGroup?.id ?? 'operasional'
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => ({ [activeGroupId]: true }))

  useEffect(() => {
    setOpenGroups((prev) => (prev[activeGroupId] ? prev : { ...prev, [activeGroupId]: true }))
  }, [activeGroupId])

  function toggleGroup(id: string) {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  async function keluar() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[272px] flex-col border-r border-[var(--color-line)] bg-[var(--color-panel)] lg:flex">
        <div className="flex h-16 shrink-0 items-center border-b border-[var(--color-line)] px-5">
          <Logo />
        </div>
        <div className="px-3 pt-4">
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-[rgba(124,140,255,.2)] bg-[rgba(124,140,255,.12)] text-[var(--color-lime)]">
              <Store size={15} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-semibold text-[var(--color-ink)]">Ruang kerja admin</div>
              <div className="truncate text-[11px] text-[var(--color-dim)]">PANDAI · Operasional toko</div>
            </div>
          </div>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-3 py-4">
          <SidebarNav groups={groups} openGroups={openGroups} onToggle={toggleGroup} />
        </div>
        <div className="shrink-0 border-t border-[var(--color-line)] p-4">
          <UserCard
            nama={user?.nama ?? 'Admin'}
            username={user?.username ?? 'admin'}
            role={user?.role ?? 'admin'}
            onLogout={() => void keluar()}
          />
        </div>
      </aside>

      {open ? (
        <div className="overlay lg:hidden" onClick={() => setOpen(false)}>
          <aside
            className="flex h-full w-[292px] max-w-[86vw] flex-col border-r border-[var(--color-line)] bg-[var(--color-panel)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--color-line)] px-5">
              <Logo />
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setOpen(false)} aria-label="Tutup menu">
                <X size={18} />
              </button>
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto px-3 py-4">
              <SidebarNav
                groups={groups}
                openGroups={openGroups}
                onToggle={toggleGroup}
                onNavigate={() => setOpen(false)}
              />
            </div>
            <div className="shrink-0 border-t border-[var(--color-line)] p-4">
              <UserCard
                nama={user?.nama ?? 'Admin'}
                username={user?.username ?? 'admin'}
                role={user?.role ?? 'admin'}
                onLogout={() => void keluar()}
              />
            </div>
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-[272px]">
        <header className="surface-blur sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[var(--color-line)] px-4 md:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" className="btn btn-ghost btn-icon lg:hidden" onClick={() => setOpen(true)} aria-label="Buka menu">
              <Menu size={20} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-dim)]">
                <span>Panel Admin</span>
                <span>/</span>
                <span className="truncate">{activeGroup?.title ?? 'Operasional'}</span>
              </div>
              <div className="mt-0.5 truncate text-[13.5px] font-medium text-[var(--color-ink)]">
                {activeItem?.label ?? 'Ikhtisar'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-[var(--color-dim)] xl:inline">{tanggalLengkap(sekarang)}</span>
            <Link to="/admin/notifikasi" className="btn btn-outline btn-icon relative" aria-label="Notifikasi">
              <Bell size={16} />
              {notifBadge > 0 ? (
                <span className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-[var(--color-coral)] px-1 text-[10px] font-semibold text-[#12090a]">
                  {notifBadge > 9 ? '9+' : notifBadge}
                </span>
              ) : null}
            </Link>
            <Link to="/" className="btn btn-outline btn-sm">
              Lihat toko
            </Link>
          </div>
        </header>
        <main key={location.pathname} className="mx-auto max-w-[1400px] px-4 py-6 md:px-7 md:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export function SupirLayout() {
  const { user, logout } = usePandai()
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <div className="min-h-dvh pb-8">
      <header className="surface-blur sticky top-0 z-40 border-b border-[var(--color-line)]">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
          <Logo />
          <div className="flex items-center gap-2">
            <span className="hidden text-sm text-[var(--color-mute)] sm:block">{user?.nama}</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                void logout().then(() => navigate('/login', { replace: true }))
              }}
            >
              <LogOut size={14} /> Keluar
            </button>
          </div>
        </div>
      </header>
      <main key={location.pathname} className="mx-auto max-w-3xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}

export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user, loading } = usePandai()
  const location = useLocation()
  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="card px-5 py-4 text-sm text-[var(--color-mute)]">
          <span className="mr-2 inline-block size-1.5 animate-pulse rounded-full bg-[var(--color-lime)]" />
          Memeriksa sesi...
        </div>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin' : '/sopir'} replace />
  return <>{children}</>
}
