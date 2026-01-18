import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gridlock",
  description: "A 2-player grid game",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`bg-white font-mono text-black`}>{children}</body>
    </html>
  );
}
