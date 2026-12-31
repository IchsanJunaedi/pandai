import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { Loader2 } from './components/ikon'
import { AdminLayout, PublicLayout, RequireRole, SupirLayout } from './components/layouts'
import { ToastHost } from './components/ToastHost'
import { PandaiProvider } from './lib/store'

const HomePage = lazy(() => import('./pages/public/HomePage').then((m) => ({ default: m.HomePage })))
const SumberFotoPage = lazy(() => import('./pages/public/SumberFotoPage').then((m) => ({ default: m.SumberFotoPage })))
const LoginPage = lazy(() => import('./pages/public/LoginPage').then((m) => ({ default: m.LoginPage })))
const DashboardPage = lazy(() => import('./pages/admin/DashboardPage'))
const ApprovalsPage = lazy(() => import('./pages/admin/ApprovalsPage'))
const TransactionsPage = lazy(() => import('./pages/admin/TransactionsPage'))
const TransactionDetailPage = lazy(() => import('./pages/admin/TransactionDetailPage'))
const CashierPage = lazy(() => import('./pages/admin/CashierPage'))
const ChatAdminPage = lazy(() => import('./pages/admin/ChatAdminPage'))
const ReplacementsPage = lazy(() => import('./pages/admin/ReplacementsPage'))
const AiResultsPage = lazy(() => import('./pages/admin/AiResultsPage'))
const PlansPage = lazy(() => import('./pages/admin/PlansPage'))
const ProductsPageAdmin = lazy(() => import('./pages/admin/ProductsPage'))
const StockPage = lazy(() => import('./pages/admin/StockPage'))
const PredictionPage = lazy(() => import('./pages/admin/PredictionPage'))
const RescuePage = lazy(() => import('./pages/admin/RescuePage'))
const StoreSettingsPage = lazy(() => import('./pages/admin/StoreSettingsPage'))
const CashPage = lazy(() => import('./pages/admin/CashPage'))
const ReportsPage = lazy(() => import('./pages/admin/ReportsPage'))
const NotificationsPage = lazy(() => import('./pages/admin/NotificationsPage'))
const SchedulePage = lazy(() => import('./pages/admin/SchedulePage'))
const AdminLogPage = lazy(() => import('./pages/admin/AdminLogPage'))
const DriverDashboardPage = lazy(() => import('./pages/supir/DashboardPage'))
const TaskDetailPage = lazy(() => import('./pages/supir/TaskDetailPage'))

function RouteFallback() {
  return (
    <div className="pemuat grid min-h-dvh place-items-center">
      <div className="card flex items-center gap-2.5 px-5 py-4 text-sm text-[var(--color-mute)]">
        <Loader2 size={16} className="animate-spin text-[var(--color-lime)]" aria-hidden="true" />
        Memuat halaman...
      </div>
    </div>
  )
}

function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="card max-w-md p-8 text-center">
        <div className="eyebrow mb-3">404</div>
        <h1 className="display text-3xl font-semibold">Halaman tidak ditemukan</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">
          Alamat yang Anda buka tidak tersedia. Silakan kembali ke beranda toko.
        </p>
        <div className="mt-6 flex justify-center">
          <Link to="/" className="btn btn-primary btn-sm">
            Ke beranda
          </Link>
        </div>
      </div>
    </div>
  )
}

function App() {
  return (
    <BrowserRouter>
      <PandaiProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route index element={<HomePage />} />
              <Route path="sumber-foto" element={<SumberFotoPage />} />
              <Route path="chat" element={<Navigate to="/" replace />} />
              <Route path="produk" element={<Navigate to="/" replace />} />
              <Route path="produk/:id" element={<Navigate to="/" replace />} />
            </Route>

            <Route path="internal" element={<LoginPage />} />

            <Route
              path="admin"
              element={
                <RequireRole role="admin">
                  <AdminLayout />
                </RequireRole>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="persetujuan" element={<ApprovalsPage />} />
              <Route path="transaksi" element={<TransactionsPage />} />
              <Route path="transaksi/:id" element={<TransactionDetailPage />} />
              <Route path="kasir" element={<CashierPage />} />
              <Route path="chat" element={<ChatAdminPage />} />
              <Route path="pelanggan" element={<ChatAdminPage />} />
              <Route path="penggantian" element={<ReplacementsPage />} />
              <Route path="hasil-ai" element={<AiResultsPage />} />
              <Route path="rencana" element={<PlansPage />} />
              <Route path="barang" element={<ProductsPageAdmin />} />
              <Route path="kategori" element={<Navigate to="/admin/barang" replace />} />
              <Route path="stok" element={<StockPage />} />
              <Route path="penyelamat" element={<RescuePage />} />
              <Route path="restok" element={<PredictionPage />} />
              <Route path="prediksi" element={<Navigate to="/admin/restok" replace />} />
              <Route path="pengaturan" element={<StoreSettingsPage />} />
              <Route path="ongkir" element={<Navigate to="/admin/pengaturan" replace />} />
              <Route path="info-toko" element={<Navigate to="/admin/pengaturan" replace />} />
              <Route path="kas" element={<CashPage />} />
              <Route path="laporan" element={<ReportsPage />} />
              <Route path="notifikasi" element={<NotificationsPage />} />
              <Route path="jadwal" element={<SchedulePage />} />
              <Route path="log" element={<AdminLogPage />} />
            </Route>

            <Route
              path="sopir"
              element={
                <RequireRole role="supir">
                  <SupirLayout />
                </RequireRole>
              }
            >
              <Route index element={<DriverDashboardPage />} />
              <Route path="tugas/:id" element={<TaskDetailPage />} />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
        <ToastHost />
      </PandaiProvider>
    </BrowserRouter>
  )
}

export default App
