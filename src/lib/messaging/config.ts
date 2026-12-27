import { env } from "../env";
import { TwilioProvider, type Channel } from "./provider";
import { makeCtx } from "../tenant";
export function messagingConfig(){
  return {provider:process.env.MESSAGING_PROVIDER||"none", enabled:process.env.MESSAGING_SEND_ENABLED==="true",
    accountSid:(process.env.TWILIO_ACCOUNT_SID||"").trim(),authToken:(process.env.TWILIO_AUTH_TOKEN||"").trim(),
    smsFrom:process.env.TWILIO_SMS_FROM||"",whatsappFrom:(process.env.TWILIO_WHATSAPP_FROM||"").trim(),
    waOpening:process.env.TWILIO_WHATSAPP_OPENING_CONTENT_SID||"",waReminder:process.env.TWILIO_WHATSAPP_REMINDER_CONTENT_SID||"",
    appUrl:env().APP_URL.replace(/\/$/,"")};
}
export function messagingReady() {
  const c=messagingConfig();return !env().DEMO_MODE && c.provider==="twilio" && c.enabled && /^AC[a-f0-9]{32}$/i.test(c.accountSid)&&!!c.authToken&&c.appUrl.startsWith("https://");
}
export function provider(){return new TwilioProvider(messagingConfig());}
export function messagingCtx(){
  // Single configured provider account, bound to the configured TMS tenant, never request-controlled tenant.
  const e=env();if(e.DEMO_MODE || !e.TMS_API_KEY) throw Error("Messaging requires configured non-demo TMS tenant");
  return makeCtx(e.TMS_API_KEY);
}
export function sender(channel:Channel){const c=messagingConfig();return channel==="sms"?c.smsFrom:c.whatsappFrom;}
