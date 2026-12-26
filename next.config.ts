import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // ตรรกะเดิมของระบบโคเนื้อถูกอ่านตอนรัน (src/server/gas-runtime.ts)
  outputFileTracingIncludes: { "/api/**": ["./gas/Core.gs", "./gas/Bridge.gs"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
