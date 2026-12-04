/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Single API tree: root /api (Vercel Serverless Functions).
  // Do not add pages/api handlers — dual trees caused misrouting (see RESPONSE-0915).
  output: 'standalone',
  env: {
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA || '',
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF || '',
  },
};

module.exports = nextConfig;
