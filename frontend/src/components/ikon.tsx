/**
 * Ikon buatan sendiri untuk PANDAI, digambar di kisi 24x24.
 * Gayanya dua lapis: garis tebal bersudut siku, dan bidang tertutup diisi warna tipis.
 */
import type { SVGProps } from 'react'

export interface PropIkon extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number
}
export type TipeIkon = (props: PropIkon) => React.JSX.Element

/** Lingkaran dengan pusat (x, y) dan jari-jari r. */
const bulat = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
/** Kotak dari pojok kiri atas (x, y). */
const kotak = (x: number, y: number, l: number, t: number) => `M${x} ${y}h${l}v${t}h${-l}z`

function buat(...garis: string[]): TipeIkon {
  const d = garis.join('')
  // Hanya bidang yang tertutup (berakhir z) yang diisi.
  const isi = (d.match(/M[^M]*/g) ?? []).filter((bagian) => bagian.endsWith('z')).join('')
  return function Ikon({ size = 24, strokeWidth = 2.1, ...sisa }: PropIkon) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        aria-hidden={sisa['aria-label'] ? undefined : true}
        {...sisa}
      >
        {isi ? <path d={isi} fill="currentColor" fillOpacity={0.22} fillRule="evenodd" stroke="none" /> : null}
        <path d={d} />
      </svg>
    )
  }
}

const LINGKAR = bulat(12, 12, 9)
const CENTANG = 'M7.5 12.3l3.3 3.2L16.5 9'
const KALENDER = 'M3.5 10h17M8 2.5V7M16 2.5V7'
const PAPAN = `M8.5 5h-4v16h15V5h-4${kotak(8.5, 3, 7, 4)}`
const DUS = 'M20.5 11V7.5L12 3 3.5 7.5v9L12 21M3.5 7.5L12 3l8.5 4.5L12 12zM12 12v9'
const PANEL = `${kotak(3, 4, 18, 16)}M9 4v16`
const MATA = 'M2 12q10-13 20 0q-10 13-20 0z'
const DAYA = 'M12 3v9M7 6a8 8 0 1 0 10 0'

// Tanda dan arah
export const AlertCircle = buat(LINGKAR, 'M12 7v6M12 15.2v2')
export const AlertTriangle = buat('M12 4l9.5 16h-19z', 'M12 10v5M12 16.3v2')
export const ArrowLeft = buat('M20 12H5M11 5.5L4.5 12l6.5 6.5')
export const ArrowRight = buat('M4 12h15M13 5.5l6.5 6.5-6.5 6.5')
export const ArrowUpRight = buat('M6 18L17.5 6.5M8 6h10v10')
export const Ban = buat(LINGKAR, 'M5.7 5.7l12.6 12.6')
export const Check = buat('M4.5 12.5l5 5 10-11')
export const CheckCircle2 = buat(LINGKAR, CENTANG)
export const CheckSquare = buat(kotak(3.5, 3.5, 17, 17), CENTANG)
export const ChevronDown = buat('M5.5 9l6.5 6.5L18.5 9')
export const ChevronLeft = buat('M15 5.5L8.5 12l6.5 6.5')
export const ChevronRight = buat('M9 5.5l6.5 6.5L9 18.5')
export const ChevronsUpDown = buat('M7 9.5l5-5 5 5M7 14.5l5 5 5-5')
export const CornerDownLeft = buat('M19.5 5v9H5M10 8.5L4.5 14l5.5 5.5')
export const Info = buat(LINGKAR, 'M12 11v6M12 7v2')
export const Minus = buat('M5 12h14')
export const Plus = buat('M12 5v14M5 12h14')
export const X = buat('M5.5 5.5l13 13M18.5 5.5l-13 13')
export const XCircle = buat(LINGKAR, 'M8.5 8.5l7 7M15.5 8.5l-7 7')

// Uang dan transaksi
export const Banknote = buat(kotak(2.5, 6, 19, 12), bulat(12, 12, 2.5), 'M6 9.5v5M18 9.5v5')
export const Calculator = buat(kotak(5, 3, 14, 18), 'M8 7.5h8M8 12h2.5M13.5 12H16M8 16.5h2.5M13.5 16.5H16')
export const CreditCard = buat(kotak(2.5, 5, 19, 14), 'M2.5 10h19M6 15h4')
export const HandCoins = buat(bulat(15.5, 6.5, 3.5), 'M2.5 13.5H8l3 2h4V18H9M15 16.5l6-3V17l-7 4H2.5')
export const Landmark = buat('M3 9l9-5.5L21 9z', 'M3 20.5h18M6 11.5v6M12 11.5v6M18 11.5v6')
export const Receipt = buat('M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21z', 'M8.5 8h7M8.5 12.5h7')
export const ShoppingCart = buat('M2 4h3.5L8 15h10.5L21 7.5H6.3', bulat(9.5, 19, 1.5), bulat(17, 19, 1.5))
export const Wallet = buat('M18.5 7.5v-4L3 6v14.5h18v-13H3M21 11.5h-5v5h5')

// Laporan dan berkas
export const BarChart3 = buat('M3 20.5h18M6.5 18v-6M12 18V5M17.5 18V9')
export const Brain = buat(kotak(3, 4, 18, 16), 'M3 9h18M8 9v11M11.5 13h6M11.5 16.5h4')
export const ClipboardCheck = buat(PAPAN, 'M8 14l3 3 5-5.5')
export const ClipboardList = buat(PAPAN, 'M8 12h8M8 16.5h5')
export const Copy = buat(kotak(8.5, 8.5, 12, 12), 'M5.5 15.5h-2v-12h12v2')
export const Download = buat('M12 3.5v12M6.5 10.5L12 16l5.5-5.5M4 20.5h16')
export const FileText = buat('M5 3h9l5 5v13H5z', 'M14 3v5h5M8.5 13h7M8.5 17h5')
export const Image = buat(kotak(3, 4, 18, 16), bulat(8.5, 9, 1.8), 'M3 17l5.5-4 3.5 2.5 4.5-4.5L21 15')
export const ImagePlus = buat('M13 4H3v16h18v-9M3 17l5.5-4 3.5 2.5 4-4 5 4M18 2.5v7M14.5 6h7')
export const Layers = buat('M12 3.5l9.5 5-9.5 5-9.5-5z', 'M3 13.5l9 4.8 9-4.8')
export const LayoutDashboard = buat(
  kotak(3.5, 3.5, 7, 9),
  kotak(13.5, 3.5, 7, 5),
  kotak(3.5, 15.5, 7, 5),
  kotak(13.5, 11.5, 7, 9),
)
export const Printer = buat('M7 8.5v-5h10v5M7 17.5H3.5v-9h17v9H17', kotak(7, 14, 10, 6.5))
export const Save = buat('M4 4h13l3 3v13H4z', 'M8 4v5h7V4M8 20v-6h8v6')
export const TrendingUp = buat('M3 17.5l6-6 4 4 7.5-8M14.5 7H21v6.5')
export const Upload = buat('M12 16V4M6.5 9.5L12 4l5.5 5.5M4 20.5h16')

// Waktu
export const Calendar = buat(kotak(3.5, 5, 17, 15.5), KALENDER)
export const CalendarClock = buat('M20.5 11V5h-17v15.5H11', KALENDER, bulat(17, 17, 4.5), 'M17 14.5V17l2 1.2')
export const CalendarDays = buat(kotak(3.5, 5, 17, 15.5), KALENDER, 'M7 13.5h2M11 13.5h2M15 13.5h2M7 17h2M11 17h2')
export const Clock = buat(LINGKAR, 'M12 6.5V12l4 2.5')
export const Clock3 = buat(LINGKAR, 'M12 6.5V12h4.5')
export const History = buat('M4 4.5V10h5.5M4.5 10a8 8 0 1 1 .3 5.5M12 7.5V12l3.5 2')
export const Timer = buat(bulat(12, 13.5, 7.5), 'M12 9.5v4M9.5 2.5h5M12 2.5V6')

// Pesan dan orang
export const Bell = buat('M5 17.5h14l-2-3V10a5 5 0 0 0-10 0v4.5z', 'M10 20.5h4M12 5V2.5')
export const Bot = buat(kotak(4, 8, 16, 11), 'M12 8V4M9 4h6M9 12v3M15 12v3M1.8 11.5v4M22.2 11.5v4')
export const Forward = buat('M13 5l7.5 6.5L13 18v-4q-6.5-.5-9.5 5Q4 9.5 13 9z')
export const MessageCircle = buat('M12 3.5a8.5 8.5 0 1 1-4 16l-4.5 1 1-4.5A8.5 8.5 0 0 1 12 3.5z')
export const MessageSquare = buat('M3.5 4h17v13H11l-5 4v-4H3.5z')
export const Phone = buat('M4 4h5l1.5 5L8 11q1.5 3.5 5 5l2-2.5 5 1.5v5Q5 20.5 4 4z')
export const Reply = buat('M11 5l-7.5 6.5L11 18v-4q6.5-.5 9.5 5Q20 9.5 11 9z')
export const Send = buat('M3 4l18.5 8L3 20l2.5-8z', 'M5.5 12H13')
export const User = buat(bulat(12, 8, 4), 'M4 20.5q1-6 8-6t8 6')
export const UserRound = buat(bulat(12, 8, 4), 'M4 20.5q1-6 8-6t8 6z')
export const UserCheck = buat(bulat(9, 8, 4), 'M2 20.5q.5-6 7-6 2.5 0 4 1M14.5 18l2.5 2.5 5-5.5')
export const Users = buat(bulat(9, 8, 3.8), 'M2 20q.5-5.5 7-5.5t7 5.5M15.5 4.5a3.8 3.8 0 0 1 0 7M18 14.8q3.5 1 4 5.2')

// Toko dan barang
export const MapPin = buat('M12 21.5Q5 14.5 5 10a7 7 0 0 1 14 0q0 4.5-7 11.5z', bulat(12, 10, 2.5))
export const Navigation = buat('M20.5 3.5L14 20.5 11 13l-7.5-3z')
export const Package = buat('M12 3l8.5 4.5v9L12 21l-8.5-4.5v-9z', 'M3.5 7.5L12 12l8.5-4.5M12 12v9')
export const PackageCheck = buat(DUS, 'M14.5 17.5L17 20l4.5-5')
export const PackageOpen = buat('M4 11.5v7l8 3 8-3v-7M12 12v9.5M12 7.5V12', 'M12 12L3.5 9.5 6 5l6 2.5L18 5l2.5 4.5z')
export const PackagePlus = buat(DUS, 'M18 14v7M14.5 17.5h7')
export const PackageSearch = buat(DUS, bulat(17.5, 16.5, 2.8), 'M19.5 18.5l2.4 2.4')
/** Helm mandor, dipakai untuk segala hal yang dikerjakan AI. */
export const Sparkles = buat('M2.5 18h19M5 18v-3.5a7 7 0 0 1 14 0V18M10 7.8v5M14 7.8v5')
export const Store = buat('M4 9.5v11h16v-11M9.5 20.5V14h5v6.5', 'M3 9.5L5 4h14l2 5.5z')
export const Truck = buat(
  'M5 17H2V5.5h12V17H9M14 9.5h4.5L22 13v4h-2.5M15.5 17H14',
  bulat(7, 17.5, 2),
  bulat(17.5, 17.5, 2),
)
export const Wrench = buat('M20 6.5L16.5 10 14 7.5 17.5 4a5.5 5.5 0 0 0-7 7L3.5 18 6 20.5l7-7a5.5 5.5 0 0 0 7-7z')

export const BrickWall = buat(
  kotak(2.5, 4.5, 19, 15),
  'M2.5 9.5h19M2.5 14.5h19M9 4.5v5M15 4.5v5M6 9.5v5M12 9.5v5M18 9.5v5M9 14.5v5M15 14.5v5',
)
export const Droplets = buat(
  'M12 3.5Q6.5 10.5 6.5 14.5a5.5 5.5 0 0 0 11 0Q17.5 10.5 12 3.5z',
  'M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5',
)
export const Grid2x2 = buat(kotak(3.5, 3.5, 17, 17), 'M12 3.5v17M3.5 12h17')
export const Hammer = buat('M15 4l5 5-2.5 2.5-5-5z', 'M12.5 6.5L4 15l3 3 8.5-8.5')
export const HomeRoof = buat('M2.5 11.5L12 4l9.5 7.5M5 10v10h14V10', kotak(9.5, 14, 5, 6))
export const PaintRoller = buat(kotak(3.5, 3.5, 14, 5.5), 'M17.5 6.25h2.5v4.5l-7 2v2', kotak(11.2, 14.75, 3.6, 5.75))
export const Plank = buat(kotak(3, 5.5, 18, 13), 'M3 12h18M7.5 8.8h3M13.5 15.2h3')
export const Zap = buat('M13 2.5L4.5 13.5h6.5L9.5 21.5 19.5 10.5h-6.5z')

// Kendali
export const Camera = buat('M3 7.5h4.5L9 4.5h6l1.5 3H21v12H3z', bulat(12, 13, 3.5))
export const Eye = buat(MATA, bulat(12, 12, 3))
export const EyeOff = buat(MATA, bulat(12, 12, 3), 'M4.5 20l15-16')
export const Filter = buat('M3 4.5h18L14 13v7l-4-2v-5z')
export const Link2 = buat('M10 7H7a5 5 0 0 0 0 10h3M14 7h3a5 5 0 0 1 0 10h-3M8 12h8')
export const Loader2 = buat('M12 3a9 9 0 1 0 9 9')
export const LockKeyhole = buat(kotak(4.5, 10.5, 15, 10), 'M8 10.5V7a4 4 0 0 1 8 0v3.5M12 14v3')
export const LogOut = buat('M10 3.5H4v17h6M9 12h11M15 7l5 5-5 5')
export const Menu = buat('M3.5 6.5h17M3.5 12h17M3.5 17.5h17')
export const Moon = buat('M20 14.5A8.5 8.5 0 1 1 9.5 4 7.5 7.5 0 0 0 20 14.5z')
export const PanelLeftClose = buat(PANEL, 'M17 9l-3 3 3 3')
export const PanelLeftOpen = buat(PANEL, 'M14 9l3 3-3 3')
export const Pencil = buat('M4 20l1-4.5L16.5 4 20 7.5 8.5 19z', 'M14 6.5l3.5 3.5')
export const Power = buat(DAYA)
export const PowerOff = buat(DAYA, 'M3.5 3.5l17 17')
export const RefreshCw = buat('M20 4.5V10h-5.5M4 19.5V14h5.5M19.5 10a8 8 0 0 0-14-2.5M4.5 14a8 8 0 0 0 14 2.5')
export const RotateCcw = buat('M4 4.5V10h5.5M4.5 10a8 8 0 1 1 .3 5.5')
export const Search = buat(bulat(10.5, 10.5, 6.5), 'M15.2 15.2L21 21')
/** Mur baut. */
export const Settings = buat('M7.5 4h9l5 8-5 8h-9l-5-8z', bulat(12, 12, 3.2))
export const ShieldCheck = buat('M12 3l8 3v6q0 6-8 9.5Q4 18 4 12V6z', 'M8.5 12l2.5 2.5L15.5 9')
export const SlidersHorizontal = buat('M3 7h9M17 7h4M3 17h4M12 17h9', kotak(12, 4.5, 5, 5), kotak(7, 14.5, 5, 5))
export const Sun = buat(bulat(12, 12, 4), 'M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2')
export const Trash2 = buat('M3.5 6.5h17M9 6.5v-3h6v3M5.5 6.5l1 14h11l1-14M10 11v5.5M14 11v5.5')
