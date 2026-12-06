import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { QueueAgent } from "@/components/QueueAgent";

export const metadata: Metadata = {
  title: "Mi comunidad late",
  description: "Registro de Promoción y Defensa en Almoloya del Río",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#166534",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-MX">
      <body>
        <QueueAgent />
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
