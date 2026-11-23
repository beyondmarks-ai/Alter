import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Alter",
  icons: { icon: "/alter-logo.svg" },
  description: "A Next.js chat dashboard connected to Azure Foundry models with adjustable reasoning.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="dark" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: `try{const theme=localStorage.getItem("alter-theme");if(theme==="light"||theme==="dark")document.documentElement.dataset.theme=theme}catch{}` }} /></head><body>{children}</body></html>;
}
