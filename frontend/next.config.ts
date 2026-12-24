import type { NextConfig } from "next";

// The browser only ever talks to this Next.js server. /api/* is proxied to FastAPI, so the
// session cookie is first-party and httpOnly, and the backend needs no public CORS.
const backend = process.env.BACKEND_URL ?? "http://localhost:8000";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
  async headers() {
    return [{ source: "/:path*", headers: [...securityHeaders, { key: "X-Frame-Options", value: "DENY" }] }];
  },
};

export default nextConfig;
