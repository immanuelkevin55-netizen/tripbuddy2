import type { NextConfig } from 'next'
const config: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  experimental: { serverActions: { bodySizeLimit: '30mb' } },
}
export default config
