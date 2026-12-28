import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import { preload } from "react-dom";
import { ConvexClientProvider } from "~/app/convex-client-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Garmish",
  description: "A 2-player grid game",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  preload("/font/NewCM10-Bold.woff", { as: "font", type: "font/woff" });
  preload("/font/BerkeleyMono-Bold.otf", { as: "font", type: "font/otf" });

  return (
    <html lang="en">
      <body className="text-foreground bg-background font-mono">
        <ConvexClientProvider>{children}</ConvexClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
