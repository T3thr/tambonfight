import type { Metadata } from "next";
import "@fontsource/kanit/400.css";
import "@fontsource/kanit/700.css";
import "@fontsource/kanit/900.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "ตำบลไฟต์ · TambonFight",
  description: "ศึกรวมตัวตึงประจำตำบล จับลงสนามแล้วให้ฟิสิกส์ตัดสิน",
  icons: "/sprites/fighters/temple_dog/idle.png",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // Browser extensions write attributes onto these two elements before React hydrates. Nothing below them is exempt.
    <html lang="th" suppressHydrationWarning>
      <body className="bg-asphalt font-sans text-paper antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
