import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ระบบบริหารจัดการโคเนื้อ | WC Beef Cattle",
    short_name: "WC Beef Cattle",
    description: "ระบบบริหารจัดการโคเนื้อ (Beef Cattle Management System)",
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