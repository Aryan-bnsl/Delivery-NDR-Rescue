"use client";
import Link from "next/link";
import { usePathname,useRouter } from "next/navigation";

const links = [["/", "Executive dashboard"], ["/shipments", "Shipment intelligence"], ["/chat", "Customer simulator"], ["/console", "Human operations"], ["/analytics","Analytics"], ["/intelligence","Decision intelligence"], ["/settings","System settings"]];

export default function Nav() {
  const path = usePathname(); const router=useRouter();
  if(path==="/login" || path==="/reset") return null;
  return (
    <nav className="flex shrink-0 gap-1 overflow-x-auto sidebar p-4 md:w-64 md:flex-col">
      <div className="hidden px-3 pb-7 pt-4 text-lg font-bold text-white md:block"><span className="brand-mark">N</span><span className="ml-2">NDR Rescue</span><div className="mt-3 text-xs font-normal text-[#e8dccb]">DELIVERY OPERATIONS</div></div>
      {links.map(([href, label]) => {
        const on = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm ${on ? "nav-active" : "nav-inactive"}`}>
            {label}
          </Link>
        );
      })}
      <button className="nav-inactive rounded p-3 text-left text-sm" onClick={async()=>{await fetch("/api/auth/logout",{method:"POST"});router.replace("/login");router.refresh();}}>Sign out</button>
    </nav>
  );
}
