import type { Metadata } from "next";
import "@fontsource/kanit/400.css";
import "@fontsource/kanit/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "ตำบลไฟต์ · TambonFight",
  description: "ศึกรวมตัวตึงประจำตำบล จับลงสนามแล้วให้ฟิสิกส์ตัดสิน",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body className="bg-ink font-sans text-white antialiased">{children}</body>
    </html>
  );
}
