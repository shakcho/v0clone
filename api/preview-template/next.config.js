/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true },
  experimental: {
    // Set turbopack root to this directory to avoid lockfile detection issues
    turbo: {
      root: './',
    },
  },
}
module.exports = nextConfig

