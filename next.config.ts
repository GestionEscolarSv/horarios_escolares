import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "@react-pdf/renderer"],
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
};

export default nextConfig;
