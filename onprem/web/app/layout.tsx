import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "فارس",
  description: "مساعد موظفي مجموعة الفارس على سيرفر الشركة",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
