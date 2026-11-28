import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Slotly",
  description: "Appointment booking for a small salon",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
