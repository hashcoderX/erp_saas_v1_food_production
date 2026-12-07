/**
 * Ceylon ERP supplier directory (Stock → Supplier directory). Off until launched; turn on with
 * NEXT_PUBLIC_SUPPLIER_DIRECTORY=true in frontend/.env.local (restart or rebuild) and
 * SUPPLIER_DIRECTORY_ENABLED=true in backend/.env. The website has the same switch.
 */
export const supplierDirectoryEnabled = process.env.NEXT_PUBLIC_SUPPLIER_DIRECTORY === 'true';
