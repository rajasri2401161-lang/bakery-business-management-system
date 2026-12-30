import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import Layout from './components/Layout'
import { Loading, Toaster } from './components/ui'
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/AuthPages'
import Dashboard from './pages/Dashboard'
import CalendarPage from './pages/CalendarPage'
import OrdersPage from './pages/Orders'
import { CategoriesPage, CustomersPage, ProductsPage, SuppliersPage } from './pages/Catalogue'
import { ExpiryPage, FinishedInventoryPage, RawInventoryPage } from './pages/Inventory'
import { ProductionPage, RecipesPage } from './pages/Production'
import { DeliveriesPage, PurchasesPage, SalesPaymentsPage } from './pages/Commerce'
import { CostingPage, ExpensesPage, NotificationsPage, ReportsPage, UsersPage, WastePage } from './pages/Operations'

function ProtectedLayout() {
  const { user, loading } = useAuth()
  if (loading) {
    return <main className="auth-page"><Loading label="Checking your session…" /></main>
  }
  if (!user) return <Navigate to="/login" replace />
  return <Layout />
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route element={<ProtectedLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/custom-cakes" element={<OrdersPage customOnly />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route path="/recipes" element={<RecipesPage />} />
            <Route path="/inventory/raw" element={<RawInventoryPage />} />
            <Route path="/inventory/finished" element={<FinishedInventoryPage />} />
            <Route path="/expiry" element={<ExpiryPage />} />
            <Route path="/suppliers" element={<SuppliersPage />} />
            <Route path="/purchases" element={<PurchasesPage />} />
            <Route path="/production" element={<ProductionPage />} />
            <Route path="/sales" element={<SalesPaymentsPage initialTab="sales" />} />
            <Route path="/payments" element={<SalesPaymentsPage initialTab="payments" />} />
            <Route path="/deliveries" element={<DeliveriesPage />} />
            <Route path="/waste" element={<WastePage />} />
            <Route path="/costing" element={<CostingPage />} />
            <Route path="/expenses" element={<ExpensesPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/users" element={<UsersPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
