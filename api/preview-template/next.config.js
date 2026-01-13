/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true },
  turbopack: {
    // Set turbopack root to this directory to avoid lockfile detection issues
    root: __dirname,
  },
}
module.exports = nextConfig
