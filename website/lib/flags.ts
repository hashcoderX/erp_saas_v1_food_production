/**
 * Supplier directory (/suppliers sign-up, Admin → Suppliers). Off until launched; turn on with
 * NEXT_PUBLIC_SUPPLIER_DIRECTORY=true in website/.env.local (restart or rebuild the website) and
 * SUPPLIER_DIRECTORY_ENABLED=true in backend/.env. The ERP frontend has the same switch.
 */
export const supplierDirectoryEnabled = process.env.NEXT_PUBLIC_SUPPLIER_DIRECTORY === 'true';
