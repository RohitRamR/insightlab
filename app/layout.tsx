import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Shell } from "@/components/shell";
import { currentProject, hasSampleData, listProjects } from "@/lib/project";
import { aiProvider } from "@/lib/analysis/engine";
import { ensureScheduler } from "@/lib/connectors";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Mosaic InsightLab", template: "%s · Mosaic InsightLab" },
  description: "From customer voice to business intelligence.",
};
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  ensureScheduler(); // starts the automatic-collection timer once per server process
  const p = await currentProject();
  const projects = listProjects().filter((x) => x.status !== "archived" || x.id === p?.id).map((x) => ({ id: x.id, name: x.name, is_sample: x.is_sample }));
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <Shell projects={projects} current={p?.id ?? null} sample={hasSampleData()} provider={aiProvider()}>{children}</Shell>
      </body>
    </html>
  );
}
