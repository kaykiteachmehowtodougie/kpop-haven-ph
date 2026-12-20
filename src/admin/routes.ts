export const adminNavigation = [
  { path: '', label: 'Overview', icon: 'grid' },
  { path: 'orders', label: 'Orders', icon: 'bag' },
  { path: 'products', label: 'Products', icon: 'box', adminOnly: true },
  { path: 'inventory', label: 'Inventory', icon: 'box' },
  { path: 'customers', label: 'Customers', icon: 'users' },
  { path: 'vouchers', label: 'Vouchers', icon: 'ticket', adminOnly: true },
  { path: 'staff', label: 'Staff', icon: 'users', adminOnly: true },
  { path: 'reports/sales', label: 'Sales report', icon: 'chart', adminOnly: true },
  { path: 'reports/best-sellers', label: 'Best sellers', icon: 'chart', adminOnly: true },
  { path: 'reports/inventory', label: 'Inventory report', icon: 'box', adminOnly: true },
  { path: 'reports/customers', label: 'Customer report', icon: 'users', adminOnly: true },
]
