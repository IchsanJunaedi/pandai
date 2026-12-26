import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { AdminLayout, PublicLayout, RequireRole, SupirLayout } from './components/layouts'
import { PandaiProvider } from './lib/store'
import { HomePage } from './pages/public/HomePage'
import { ChatPage } from './pages/public/ChatPage'
import { LoginPage } from './pages/public/LoginPage'
import DashboardPage from './pages/admin/DashboardPage'
import ApprovalsPage from './pages/admin/ApprovalsPage'
import TransactionsPage from './pages/admin/TransactionsPage'
import TransactionDetailPage from './pages/admin/TransactionDetailPage'
import CashierPage from './pages/admin/CashierPage'
import ChatAdminPage from './pages/admin/ChatAdminPage'
import ReplacementsPage from './pages/admin/ReplacementsPage'
import PlansPage from './pages/admin/PlansPage'
import ProductsPageAdmin from './pages/admin/ProductsPage'
import StockPage from './pages/admin/StockPage'
import PredictionPage from './pages/admin/PredictionPage'
import StoreSettingsPage from './pages/admin/StoreSettingsPage'
import CashPage from './pages/admin/CashPage'
import ReportsPage from './pages/admin/ReportsPage'
import NotificationsPage from './pages/admin/NotificationsPage'
import SchedulePage from './pages/admin/SchedulePage'
import AdminLogPage from './pages/admin/AdminLogPage'
import DriverDashboardPage from './pages/supir/DashboardPage'
import TaskDetailPage from './pages/supir/TaskDetailPage'

function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="card max-w-md p-8 text-center">
        <div className="eyebrow mb-3">404</div>
        <h1 className="display text-3xl font-semibold">Halaman tidak ditemukan</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">
          Alamat yang Anda buka tidak tersedia. Kembali ke beranda atau simulasi chat WhatsApp.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Link to="/" className="btn btn-primary btn-sm">
            Ke beranda
          </Link>
          <Link to="/chat" className="btn btn-outline btn-sm">
            Simulasi chat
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
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<HomePage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="produk" element={<Navigate to="/chat" replace />} />
            <Route path="produk/:id" element={<Navigate to="/chat" replace />} />
          </Route>

          <Route path="login" element={<LoginPage />} />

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
            <Route path="rencana" element={<PlansPage />} />
            <Route path="barang" element={<ProductsPageAdmin />} />
            <Route path="kategori" element={<Navigate to="/admin/barang" replace />} />
            <Route path="stok" element={<StockPage />} />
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
      </PandaiProvider>
    </BrowserRouter>
  )
}

export default App
