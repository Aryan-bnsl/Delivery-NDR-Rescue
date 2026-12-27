export type Lang = "en" | "hi" | "hinglish" | "ta";

const HINGLISH =
  /\b(hai|hain|haan|nahi|nahin|kal|parso|aaj|subah|dopahar|shaam|sham|mein|mai|main|karo|kar|kya|kyun|bhej|bhejo|chahiye|jao|abhi|lunga|doon|wapas|ghar|paas|tha|thi|ho|tum|aap|kaun|batao|accha|theek|sahi|galat|band|mat|phir|pehle|toh|bhaiya)\b/gi;

export function detectLanguage(text: string, previous: Lang = "en"): Lang {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  const hits = text.match(HINGLISH)?.length ?? 0;
  if (hits >= 2 || (hits === 1 && text.trim().split(/\s+/).length <= 3)) return "hinglish";
  // very short Latin replies ("STOP", "ok", a pincode) keep the current language
  if (text.trim().split(/\s+/).length <= 2) return previous;
  return "en";
}

export const toLang = (v: string | null | undefined): Lang => (v === "hi" || v === "ta" || v === "hinglish" ? v : "en");
