import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Link from "next/link";
import { Button } from "@/components/ui/button";

const inter = Inter({ subsets: ["latin"] });

import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "TCG Tracker",
  description: "Ne manque plus aucune inscription aux tournois TCG majeurs",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className="dark">
      <body className={`${inter.className} min-h-screen bg-background font-sans antialiased flex flex-col`}>
        <Header />

        <main className="flex-1 flex flex-col items-center p-8">
          {children}
        </main>

        <footer className="py-6 md:px-8 md:py-0 border-t">
          <div className="container mx-auto flex flex-col items-center justify-between gap-4 md:h-24 md:flex-row">
            <p className="text-balance text-center text-sm leading-loose text-muted-foreground md:text-left">
              Bâti pour les joueurs compétitifs. Les données proviennent des annonces officielles.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
