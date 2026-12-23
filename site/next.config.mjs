import { createMDX } from 'fumadocs-mdx/next';

/** @type {import('next').NextConfig} */
const config = {
  turbopack: { root: import.meta.dirname },
  output: 'export',
  // Every published link ends in a slash.
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  experimental: { globalNotFound: true },
};

export default createMDX()(config);
