import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  Brain,
  Calendar,
  CheckSquare,
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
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

function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-xl bg-[var(--color-lime)] text-[#0c0d10]">
        <Store size={17} strokeWidth={2.4} />
      </span>
      <span className={cn('display text-lg font-semibold tracking-tight', light ? 'text-[var(--color-ink)]' : '')}>
        PANDAI
      </span>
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
      <header className="sticky top-0 z-40 border-b border-[var(--color-line)] bg-[#0c0d10]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 md:px-6">
          <Logo light />
          <nav className="hidden items-center gap-1 md:flex">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) => cn('btn btn-ghost', isActive && 'text-[var(--color-ink)]')}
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
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-3 md:px-6">
          <div>
            <Logo light />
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
              <Link className="hover:text-[var(--color-ink)]" to="/chat">
                Simulasi chat WhatsApp
              </Link>
              <Link className="hover:text-[var(--color-ink)]" to="/login">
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

  const groups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Operasional',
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
      ],
    },
    {
      title: 'AI & inventaris',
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
        { to: '/admin/pengaturan', label: 'Ongkir & info toko', icon: Settings },
      ],
    },
    {
      title: 'Keuangan',
      items: [
        { to: '/admin/kas', label: 'Bon & pengingat', icon: Wallet, badge: ringkasan?.pengingat_menunggu ?? 0 },
        { to: '/admin/laporan', label: 'Laporan', icon: BarChart3 },
      ],
    },
    {
      title: 'Lainnya',
      items: [
        { to: '/admin/notifikasi', label: 'Notifikasi', icon: Bell, badge: notifBadge },
        { to: '/admin/jadwal', label: 'Jadwal kirim', icon: Calendar },
        { to: '/admin/log', label: 'Log & aktivitas', icon: FileText },
      ],
    },
  ]

  async function keluar() {
    await logout()
    navigate('/login', { replace: true })
  }

  const badgeTampil = (jumlah?: number) => (jumlah && jumlah > 0 ? (jumlah > 99 ? '99+' : jumlah) : null)

  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-[var(--color-line)] bg-[#0f1114] lg:flex">
        <div className="flex h-16 items-center border-b border-[var(--color-line)] px-5">
          <Logo light />
        </div>
        <div className="flex-1 overflow-y-auto scroll-thin px-3 py-4">
          {groups.map((g) => (
            <div key={g.title} className="mb-5">
              <div className="eyebrow mb-2 px-3">{g.title}</div>
              <div className="space-y-0.5">
                {g.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => cn('nav-item', isActive && 'active')}
                  >
                    <item.icon size={16} />
                    <span className="flex-1">{item.label}</span>
                    {badgeTampil(item.badge) ? (
                      <span className="rounded-full bg-[var(--color-lime)] px-1.5 py-0.5 text-[10px] font-semibold text-[#0c0d10]">
                        {badgeTampil(item.badge)}
                      </span>
                    ) : null}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-[var(--color-line)] p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-[var(--color-lime)]/12 text-sm font-semibold text-[var(--color-lime)]">
              {inisial(user?.nama ?? 'Admin')}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{user?.nama}</div>
              <div className="truncate text-xs text-[var(--color-mute)]">@{user?.username}</div>
            </div>
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => void keluar()} aria-label="Keluar">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {open ? (
        <div className="overlay lg:hidden" onClick={() => setOpen(false)}>
          <aside
            className="flex h-full w-72 flex-col border-r border-[var(--color-line)] bg-[#0f1114]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-[var(--color-line)] px-5">
              <Logo light />
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setOpen(false)} aria-label="Tutup menu">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">
              {groups.map((g) => (
                <div key={g.title} className="mb-4">
                  <div className="eyebrow mb-2 px-3">{g.title}</div>
                  {g.items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setOpen(false)}
                      className={({ isActive }) => cn('nav-item', isActive && 'active')}
                    >
                      <item.icon size={16} />
                      <span className="flex-1">{item.label}</span>
                      {badgeTampil(item.badge) ? (
                        <span className="mono text-xs text-[var(--color-lime)]">{badgeTampil(item.badge)}</span>
                      ) : null}
                    </NavLink>
                  ))}
                </div>
              ))}
            </div>
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[var(--color-line)] bg-[#0c0d10]/85 px-4 backdrop-blur-xl md:px-7">
          <div className="flex items-center gap-3">
            <button type="button" className="btn btn-ghost btn-icon lg:hidden" onClick={() => setOpen(true)} aria-label="Buka menu">
              <Menu size={20} />
            </button>
            <div className="hidden text-sm text-[var(--color-mute)] sm:block">
              <span className="text-[var(--color-ink)]">{user?.role === 'admin' ? 'Panel Admin' : 'Panel Sopir'}</span>
              <span className="mx-2 text-[var(--color-dim)]">/</span>
              {tanggalLengkap(sekarang)}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/admin/notifikasi" className="btn btn-outline btn-icon relative" aria-label="Notifikasi">
              <Bell size={16} />
              {notifBadge > 0 ? (
                <span className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-[var(--color-coral)] px-1 text-[10px] font-semibold text-[#0c0d10]">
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
      <header className="sticky top-0 z-40 border-b border-[var(--color-line)] bg-[#0c0d10]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
          <Logo light />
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
        <div className="card px-5 py-4 text-sm text-[var(--color-mute)]">Memeriksa sesi...</div>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin' : '/sopir'} replace />
  return <>{children}</>
}
