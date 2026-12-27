import type { Metadata } from "next";
import Nav from "@/components/nav";
import "./globals.css";

export const metadata: Metadata = { title: "Delivery NDR Rescue", description: "Failed-delivery recovery for D2C brands" };
export const dynamic = "force-dynamic";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {process.env.DEMO_MODE === "true" && (
          <div className="bg-amber-200 px-4 py-1 text-center text-xs font-semibold text-amber-900">
            DEMO MODE · Simulated messages and TMS writes. No real shipment is changed.
          </div>
        )}
        {process.env.DEMO_MODE !== "true" && <div className="bg-[#E8DCCB] px-4 py-1 text-center text-xs text-[#382419]">TMS sandbox mode · Web chat is simulated; provider outreach requires explicit consent and configuration.</div>}
        <div className="flex min-h-screen flex-col md:flex-row">
          <Nav />
          <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
        </div>
      </body>
    </html>
  );
}
