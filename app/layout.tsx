import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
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
  return (
    <html lang="en">
      <body className="text-foreground bg-background font-mono">
        <ConvexClientProvider>{children}</ConvexClientProvider>
        <Analytics />
      </body>
    </html>
  );
}
