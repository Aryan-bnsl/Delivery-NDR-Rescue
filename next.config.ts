import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["pg","twilio"],
  // the demo-mode mock reads this file at runtime
  outputFileTracingIncludes: { "/api/**": ["./data/ndr_events.jsonl"] },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline'"+(process.env.NODE_ENV==="development"?" 'unsafe-eval'":"")+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
      ...(process.env.NODE_ENV==="production"?[{key:"Strict-Transport-Security",value:"max-age=31536000; includeSubDomains"}]:[]),
    ] },{source:"/api/:path*",headers:[{key:"Cache-Control",value:"no-store"}]}];
  },
};
export default config;
