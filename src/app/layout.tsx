import type { Metadata, Viewport } from "next";
import { Source_Sans_3, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const ui = Source_Sans_3({ subsets: ["latin"], display: "swap", variable: "--font-ui" });
const recipe = Source_Serif_4({ subsets: ["latin"], display: "swap", variable: "--font-recipe" });

export const metadata: Metadata = {
  title: "Recipe reader",
  description: "Paste a messy recipe, get back ingredients that were checked against the text.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f5f6" },
    { media: "(prefers-color-scheme: dark)", color: "#121416" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${recipe.variable}`}>
      <body>{children}</body>
    </html>
  );
}
