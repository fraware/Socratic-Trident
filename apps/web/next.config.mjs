/** @type {import('next').NextConfig} */
const nextConfig = {
  // Allow environment variables to be passed to client
  env: {
    NEXT_PUBLIC_TRIDENT_API_BASE_URL: process.env.NEXT_PUBLIC_TRIDENT_API_BASE_URL || 'http://localhost:4000',
    NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL: process.env.NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL || 'http://localhost:4001',
  },
};

export default nextConfig;
