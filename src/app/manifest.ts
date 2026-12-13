import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ระบบบริหารจัดการ | Web App",
    short_name: "My Web App",
    description: "เว็บแอปพลิเคชันพัฒนาด้วย Next.js บน Vercel",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#047857",
    icons: [
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}