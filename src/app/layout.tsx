import type { Metadata } from "next";
import "./globals.css";
import { Nav } from "@/components/nav";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Work Pulse — Institutional Memory System",
  description:
    "Biến những cuộc trò chuyện rải rác thành trí nhớ tổ chức có cấu trúc.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
  return (
    <html lang="vi" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <Nav user={user} />
        <div className="flex-1">{children}</div>
      </body>
    </html>
  );
}
