import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['three'],
  async rewrites() {
    const api = process.env.TERRAFORGE_API_ORIGIN ?? 'http://127.0.0.1:8000';
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default config;
