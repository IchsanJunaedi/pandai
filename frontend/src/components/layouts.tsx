import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  Bot,
  Brain,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronsUpDown,
  ClipboardList,
  FileText,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  Store,
  Wallet,
  X,
} from './ikon'
import { Logo as GambarLogo } from './Logo'
import type { TipeIkon } from './ikon'
import { usePandai } from '../lib/store'
import { inisial, tanggalLengkap } from '../lib/format'
import type { BerandaPublik, Role } from '../lib/types'
import { cn } from './ui'
import { CommandPalette } from './CommandPalette'
import { ThemeToggle } from './ThemeToggle'
import { NavbarToko } from './NavbarToko'
import type { PanelNavbar } from './NavbarToko'
import { TombolWa } from './TombolWa'
import { apiRequest } from '../lib/api'
import { useAsyncData } from '../lib/hooks'
import { FILTER_KOSONG } from '../lib/katalog'
import type { FilterKatalog, KonteksToko } from '../lib/katalog'

const TAHUN_INI = new Date().getFullYear()

function bacaPreferensi<T>(kunci: string, bawaan: T): T {
  try {
    const mentah = window.localStorage.getItem(kunci)
    return mentah === null ? bawaan : (JSON.parse(mentah) as T)
  } catch {
    return bawaan
  }
}

function simpanPreferensi(kunci: string, nilai: unknown): void {
  try {
    window.localStorage.setItem(kunci, JSON.stringify(nilai))
  } catch {
    return
  }
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" aria-label="PANDAI">
      <GambarLogo compact={compact} />
    </Link>
  )
}

export function PublicLayout() {
  const location = useLocation()
  const linkNav = [
    { label: 'Katalog', id: 'katalog' },
    { label: 'Cara pesan', id: 'cara-pesan' },
    { label: 'Lokasi', id: 'lokasi' },
  ]
  const [panel, setPanel] = useState<PanelNavbar>(null)
  const [filter, setFilter] = useState<FilterKatalog>(FILTER_KOSONG)

  const sumber = useAsyncData<BerandaPublik>(
    () => apiRequest<BerandaPublik>('/publik/beranda', { auth: false }),
    [],
  )
  const reloadRef = useRef(sumber.reload)

  useEffect(() => {
    reloadRef.current = sumber.reload
  })

  useEffect(() => {
    const id = window.setInterval(() => {
      reloadRef.current()
    }, 30000)
    return () => window.clearInterval(id)
  }, [])

  function klikBagian(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    if (location.pathname !== '/') return
    const el = document.getElementById(id)
    if (!el) return
    e.preventDefault()
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="etalase min-h-dvh flex flex-col">
      <a className="skip-link" href="#konten-utama">Lewati ke konten utama</a>
      <NavbarToko data={sumber.data} panel={panel} setPanel={setPanel} setFilter={setFilter} />
      <main id="konten-utama" key={location.pathname} className="flex-1" inert={panel !== null}>
        <Outlet context={{ sumber, filter, setFilter } satisfies KonteksToko} />
      </main>
      <footer className="etalase-footer mt-16 border-t border-[var(--color-line)]" inert={panel !== null}>
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 md:grid-cols-4 md:px-6">
          <div className="space-y-3">
            <Logo />
            <p className="text-xs leading-relaxed text-[var(--color-mute)]">
              Katalog bahan bangunan &amp; perlengkapan proyek dengan pemesanan langsung lewat WhatsApp toko.
            </p>
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="font-semibold uppercase tracking-[0.14em] text-[var(--color-mute)]">Etalase</div>
            <ul className="space-y-1.5 text-[var(--color-ink)]/85">
              {linkNav.map((item) => (
                <li key={item.id}>
                  <Link
                    to={`/#${item.id}`}
                    onClick={(e) => klikBagian(e, item.id)}
                    className="transition hover:text-[var(--color-lime)]"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="font-semibold uppercase tracking-[0.14em] text-[var(--color-mute)]">Cara belanja</div>
            <ul className="space-y-1.5 text-[var(--color-mute)]">
              <li>Pilih barang di katalog</li>
              <li>Konfirmasi stok via WhatsApp</li>
              <li>Antar armada atau ambil di toko</li>
            </ul>
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="font-semibold uppercase tracking-[0.14em] text-[var(--color-mute)]">Layanan</div>
            <p className="leading-relaxed text-[var(--color-mute)]">
              Cek estimasi stok terkini &amp; harga material langsung dari halaman depan sebelum chat admin toko.
            </p>
          </div>
        </div>
        <div className="border-t border-[var(--color-line)]/70">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-5 text-center text-xs text-[var(--color-mute)] sm:flex-row sm:text-left md:px-6">
            <span>© {TAHUN_INI} PANDAI</span>
            <Link className="transition hover:text-[var(--color-ink)]" to="/internal">
              Portal admin &amp; supir
            </Link>
          </div>
        </div>
      </footer>
      <TombolWa nomor={sumber.data?.nomor_wa} />
    </div>
  )
}

interface NavItem {
  to: string
  label: string
  icon: TipeIkon
  badge?: number
  end?: boolean
}

interface NavGroup {
  id: string
  title: string
  icon: TipeIkon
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

function SidebarRail({
  groups,
  activeGroupId,
  onOpenGroup,
}: {
  groups: NavGroup[]
  activeGroupId: string
  onOpenGroup: (id: string) => void
}) {
  return (
    <nav aria-label="Navigasi utama" className="flex w-full flex-col items-center gap-1.5">
      {groups.map((group) => {
        const aktif = group.id === activeGroupId
        const jumlahBadge = group.items.reduce((total, item) => total + (item.badge ?? 0), 0)
        return (
          <button
            key={group.id}
            type="button"
            onClick={() => onOpenGroup(group.id)}
            title={group.title}
            aria-label={`Buka grup ${group.title}`}
            className={cn(
              'relative grid size-10 place-items-center rounded-xl border transition-colors',
              aktif
                ? 'border-[rgba(var(--aksen),.3)] bg-[rgba(var(--aksen),.14)] text-[var(--color-lime)]'
                : 'border-transparent text-[var(--color-mute)] hover:bg-[var(--surface-hover)] hover:text-[var(--color-ink)]',
            )}
          >
            <group.icon size={17} aria-hidden="true" />
            {jumlahBadge > 0 ? (
              <span className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-[var(--color-coral)] px-1 text-[9px] font-semibold text-[var(--color-danger-ink)]">
                {jumlahBadge > 9 ? '9+' : jumlahBadge}
              </span>
            ) : null}
          </button>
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
      <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[rgba(var(--aksen),.2)] bg-[rgba(var(--aksen),.12)] text-sm font-semibold text-[var(--color-lime)]">
        {inisial(nama)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-[var(--color-ink)]">{nama}</div>
        <div className="truncate text-xs text-[var(--color-dim)]">
          @{username}, {role === 'admin' ? 'Admin' : 'Sopir'}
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
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => bacaPreferensi('pandai.sidebar.collapsed', false))
  const [accordion, setAccordion] = useState(() => bacaPreferensi('pandai.sidebar.accordion', true))
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    void refreshRingkasan()
  }, [location.pathname, refreshRingkasan])

  useEffect(() => {
    simpanPreferensi('pandai.sidebar.collapsed', collapsed)
  }, [collapsed])

  useEffect(() => {
    simpanPreferensi('pandai.sidebar.accordion', accordion)
  }, [accordion])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
        { to: '/admin/hasil-ai', label: 'Hasil kerja AI', icon: Bot },
        { to: '/admin/rencana', label: 'Rencana AI', icon: Brain },
        { to: '/admin/barang', label: 'Barang', icon: Package },
        { to: '/admin/stok', label: 'Stok', icon: Store, badge: ringkasan?.stok_menipis ?? 0 },
        { to: '/admin/penyelamat', label: 'Penyelamat jualan', icon: Search },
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
        { to: '/admin/log', label: 'Riwayat aktivitas', icon: FileText },
      ],
    },
  ]

  const activeGroup = groups.find((group) => group.items.some((item) => itemCocok(location.pathname, item)))
  const activeGroupId = activeGroup?.id ?? 'operasional'
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => ({ [activeGroupId]: true }))

  useEffect(() => {
    setOpenGroups((prev) => (prev[activeGroupId] ? prev : { ...prev, [activeGroupId]: true }))
  }, [activeGroupId])

  function toggleGroup(id: string) {
    setOpenGroups((prev) => {
      if (accordion) return prev[id] ? {} : { [id]: true }
      return { ...prev, [id]: !prev[id] }
    })
  }

  function bukaGrupDariRail(id: string) {
    setCollapsed(false)
    setOpenGroups((prev) => (accordion ? { [id]: true } : { ...prev, [id]: true }))
  }

  async function keluar() {
    await logout()
    navigate('/internal', { replace: true })
  }

  const commandPages = groups.flatMap((group) =>
    group.items.map((item) => ({ to: item.to, label: item.label, group: group.title, icon: item.icon })),
  )

  return (
    <div className="min-h-dvh">
      <a className="skip-link" href="#konten-utama">Lewati ke konten utama</a>
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-[var(--color-line)] bg-[var(--color-panel)] transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[76px]' : 'w-[272px]',
        )}
      >
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-[var(--color-line)]',
            collapsed ? 'justify-center px-2' : 'justify-between px-5',
          )}
        >
          <Logo compact={collapsed} />
          {!collapsed ? (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                className="btn btn-ghost btn-icon size-8"
                onClick={() => setAccordion((prev) => !prev)}
                aria-label="Mode accordion sidebar"
                aria-pressed={accordion}
                title={accordion ? 'Mode accordion aktif' : 'Buka beberapa grup sekaligus'}
              >
                <ChevronsUpDown size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon size-8"
                onClick={() => setCollapsed(true)}
                aria-label="Lipat sidebar"
                title="Lipat sidebar"
              >
                <PanelLeftClose size={15} />
              </button>
            </div>
          ) : null}
        </div>

        {collapsed ? (
          <div className="scroll-thin flex flex-1 flex-col items-center gap-2 overflow-y-auto py-3">
            <button
              type="button"
              className="btn btn-ghost btn-icon size-9"
              onClick={() => setCollapsed(false)}
              aria-label="Lebarkan sidebar"
              title="Lebarkan sidebar"
            >
              <PanelLeftOpen size={16} />
            </button>
            <SidebarRail groups={groups} activeGroupId={activeGroupId} onOpenGroup={bukaGrupDariRail} />
          </div>
        ) : (
          <>
            <div className="scroll-thin flex-1 overflow-y-auto px-3 py-4">
              <SidebarNav groups={groups} openGroups={openGroups} onToggle={toggleGroup} />
            </div>
          </>
        )}

        <div className="shrink-0 border-t border-[var(--color-line)] p-4">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <span
                className="grid size-9 place-items-center rounded-xl border border-[rgba(var(--aksen),.2)] bg-[rgba(var(--aksen),.12)] text-sm font-semibold text-[var(--color-lime)]"
                title={user?.nama}
              >
                {inisial(user?.nama ?? 'Admin')}
              </span>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => void keluar()} aria-label="Keluar" title="Keluar">
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <UserCard
              nama={user?.nama ?? 'Admin'}
              username={user?.username ?? 'admin'}
              role={user?.role ?? 'admin'}
              onLogout={() => void keluar()}
            />
          )}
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

      <div className={cn('transition-[padding] duration-200', collapsed ? 'lg:pl-[76px]' : 'lg:pl-[272px]')}>
        <header className="surface-blur sticky top-0 z-30 border-b border-[var(--color-line)]">
          <div className="mx-auto flex h-[63px] max-w-[1400px] items-center justify-between gap-3 px-4 md:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" className="btn btn-ghost btn-icon lg:hidden" onClick={() => setOpen(true)} aria-label="Buka menu">
                <Menu size={20} />
              </button>
              <span className="hidden text-[13px] text-[var(--color-mute)] sm:inline">{tanggalLengkap(sekarang)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-outline btn-sm mr-1 w-56 !justify-start max-md:!hidden"
                onClick={() => setPaletteOpen(true)}
                aria-label="Cari perintah dan data"
              >
                <Search size={14} aria-hidden="true" />
                <span className="text-[var(--color-dim)]">Cari...</span>
                <kbd className="ml-auto rounded border border-[var(--color-line)] bg-[var(--color-panel2)] px-1.5 py-0.5 text-[10px] text-[var(--color-dim)]">
                  ⌘K
                </kbd>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon md:hidden"
                onClick={() => setPaletteOpen(true)}
                aria-label="Cari perintah dan data"
              >
                <Search size={16} />
              </button>
              <ThemeToggle variant="ghost" />
              <Link to="/admin/notifikasi" className="btn btn-ghost btn-icon relative" aria-label="Notifikasi">
                <Bell size={16} />
                {notifBadge > 0 ? (
                  <span className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-[var(--color-coral)] px-1 text-[10px] font-semibold text-[var(--color-danger-ink)]">
                    {notifBadge > 9 ? '9+' : notifBadge}
                  </span>
                ) : null}
              </Link>
              <Link to="/" className="btn btn-outline btn-sm hidden sm:inline-flex">
                Lihat toko
              </Link>
            </div>
          </div>
        </header>
        <main id="konten-utama" key={location.pathname} className="mx-auto max-w-[1400px] px-4 py-6 md:px-7 md:py-8">
          <Outlet />
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} pages={commandPages} />
    </div>
  )
}

export function SupirLayout() {
  const { user, logout } = usePandai()
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <div className="supir-shell min-h-dvh bg-[var(--color-bg)] md:py-5">
      <a className="skip-link" href="#konten-utama">Lewati ke konten utama</a>
      <div className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col bg-[var(--color-bg)] md:min-h-[calc(100dvh-2.5rem)] md:overflow-hidden md:rounded-[28px] md:border md:border-[var(--color-line2)] md:shadow-[0_30px_80px_-30px_rgba(0,0,0,.45)]">
        <header className="surface-blur sticky top-0 z-40 border-b border-[var(--color-line)]">
          <div className="flex h-14 items-center justify-between gap-2 px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--color-lime)] text-xs font-bold text-[var(--color-accent-ink)]">
                {inisial(user?.nama ?? 'Supir')}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold leading-tight text-[var(--color-ink)]">
                  {user?.nama ?? 'Sopir'}
                </div>
                <div className="text-[11px] leading-tight text-[var(--color-dim)]">Mode sopir</div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <ThemeToggle variant="ghost" className="size-9" />
              <button
                type="button"
                className="btn btn-ghost btn-icon size-9"
                title="Keluar"
                aria-label="Keluar"
                onClick={() => {
                  void logout().then(() => navigate('/internal', { replace: true }))
                }}
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>
        <main id="konten-utama" key={location.pathname} className="flex-1 px-3.5 pb-24 pt-4">
          <Outlet />
        </main>
        <nav
          className="surface-blur fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[440px] border-t border-[var(--color-line)] px-3 py-2 md:sticky md:rounded-b-[28px]"
          aria-label="Navigasi supir"
        >
          <div className="flex items-center gap-2">
            <NavLink
              to="/sopir"
              end
              className={({ isActive }) =>
                cn(
                  'flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors',
                  isActive
                    ? 'bg-[rgba(var(--aksen),.16)] text-[var(--color-ink)]'
                    : 'text-[var(--color-mute)] hover:bg-[var(--surface-hover)] hover:text-[var(--color-ink)]',
                )
              }
            >
              <ClipboardList size={17} aria-hidden="true" /> Tugas Saya
            </NavLink>
            <Link
              to="/"
              className="flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium text-[var(--color-mute)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--color-ink)]"
            >
              <Store size={17} aria-hidden="true" /> Beranda Toko
            </Link>
          </div>
        </nav>
      </div>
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
          Memeriksa sesi...
        </div>
      </div>
    )
  }
  if (!user) return <Navigate to="/internal" replace state={{ from: location.pathname }} />
  if (user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin' : '/sopir'} replace />
  return <>{children}</>
}
