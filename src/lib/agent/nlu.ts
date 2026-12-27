import { istDate, weekday, type Slot } from "../dates";

export type Address = { line1?: string; landmark?: string; pincode?: string };

export type Parsed = {
  stop: boolean;
  abuse: boolean;
  human: boolean;
  discount: boolean;
  paidClaim: boolean;
  prepaid: boolean;
  rto: "never_ordered" | "refused" | null;
  offTopic: boolean;
  confirm: "yes" | "no" | null;
  date?: string;
  dateTooFar?: boolean;
  slot?: Slot;
  addressIntent: boolean;
  address: Address;
};

// Word boundary that also works for Devanagari (\b does not).
const w = (alts: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${alts})(?![\\p{L}\\p{M}])`, "iu");

const STOP = [
  /^\W*(stop|unsubscribe|opt[ -]?out)\W*$/i,
  /\b(stop|quit)\s+(messag|send|text|msg|contact|whatsapp)/i,
  /\b(do not|don'?t)\s+(message|msg|text|contact|whatsapp)\b/i,
  /\b(bhejna|bhejna\s+ab)\s+band\b/i,
  /\b(message|msg|sms)\s+(mat\s+(bhej|karo|karna)|band\s+kar)/i,
  /\bunsubscribe\b/i,
  /\b(?:take me off|remove me from) (?:your |the )?(?:list|mailing list|messages)\b/i,
  /\b(remove|delete) my (number|phone|contact)\b/i,
  /(मैसेज|संदेश)\s*(मत\s*(भेज|कर)|.*बंद)/u,
  /(செய்தி|மெசேஜ்).*(அனுப்பாதீர்|நிறுத்த)/u,
];
// Opting out must be generous: a missed STOP is a legal problem, a false one only costs a rescue.
const STOP_PAIRS: [RegExp, RegExp][] = [
  [/\b(stop|quit|don'?t|do not|no more|mat|band)\b/i, /\b(messages?|messaging|msgs?|texts?|texting|sms|whatsapp|bother(ing)?|disturb(ing)?|contact(ing)?)\b/i],
  [/मत(?![\p{L}\p{M}])|बंद/u, /मैसेज|मेसेज|संदेश|परेशान करना बंद/u],
  [/வேண்டாம்|நிறுத்|அனுப்பாதீ/u, /மெசேஜ்|செய்தி|குறுஞ்செய்தி/u],
];
export const isStop = (t: string) => STOP.some((re) => re.test(t)) || STOP_PAIRS.some(([neg, msg]) => neg.test(t) && msg.test(t));

const ABUSE =
  /\b(idiots?|useless|stupid|pathetic|go to hell|worst|bewa?koof (?:ho|log|kahin)|nonsense|shut up|fraud|scam|bekaa?r|bakwas|pagal|dimaa?g mat|chutiy\w*|bsdk|fuck\w*|bastards?)\b|बेकार|पागल|बकवास|பயனற்ற|தொல்லை|முட்டாள்/iu;
const HUMAN = /\b(human|real person|customer care|call me|(talk|speak) (to|with) (a |an )?(agent|person|someone)|insaan se|manager)\b|इंसान से|कस्टमर केयर|மனிதரிடம்/iu;
const DISCOUNT = /\b(discount|refund|cash ?back|coupon|free delivery|compensation|offer do|any offer|paise kam)\b|\d+\s*%|छूट|रिफंड|डिस्काउंट|தள்ளுபடி|ரீஃபண்ட்/iu;
const PAID = /\b(already paid|paid already|payment (is )?done|(amount|money) (was |got |has been )?(deducted|debited)|pay(ment)? kar (diya|chuka))\b|पहले ही भुगतान|ஏற்கனவே செலுத்தி/iu;
const NEGATED_PREPAID = /\b(?:no|not|never|don'?t|do not|cannot|can'?t)\s+(?:want to |wish to |to )?(?:pay online|prepaid|upi|online payment)\b|online (?:payment |pay )?nahi|ऑनलाइन.*नहीं/iu;
const PREPAID = /\b(upi|prepaid|pay(ing)? online|pay[a-z ]{0,20} online|online pay(ment)?|pay now|payment link|gpay|phonepe|paytm)\b|ऑनलाइन (भुगतान|पेमेंट)|ஆன்லைனில்/iu;
const NEVER_ORDERED =
  /\b(never ordered|did ?n[o']t order|not (my|placed by me) order|order (hi )?nahi (kiya|kia|diya))\b|ऑर्डर नहीं (किया|दिया)|ஆர்டர் செய்யவில்லை/iu;
const REFUSE =
  /\b(cancel( it| karo| kar do)?|return (it|kar)|send (it|this) back|changed my mind|(do ?n[o']t|no longer) need|chahiye hi nahi|do ?n[o']t want|not interested|nahi chahiye|wapas (le|bhej))\b|नहीं चाहिए|वापस (ले|भेज)|रद्द|(?<![\p{L}])வேண்டாம்|ரத்து|திருப்பி அனுப்ப/iu;
const NEGATED_CANCEL = /\b(do ?n[o']t|not)\s+(cancel|return)\b|\b(cancel|return) (mat|nahi)\b|रद्द (मत|न)|ரத்து செய்யாதீர்/iu;
const OFFTOPIC =
  /\b(cricket|score|match|weather|movie|song|recommend|joke|election|good phone|accha phone)\b|मैच|मौसम|क्रिकेट|மேட்ச்|வானிலை/iu;

// A "yes" counts only if the whole message is made of agreement words.
const YES_CORE = "yes|yeah|yep|yup|ok|okay|sure|correct|confirm|confirmed|right|haan|haa|han|hn|ha|haanji|sahi|theek|thik|हाँ|हां|सही|ठीक|ஆம்|சரி";
const YES_FILLER = "please|pls|do|it|that|thats|that's|works|is|fine|ji|hai|kar|go|ahead|bhai|sir|जी|है";
const YES_WORD = new RegExp(`^(?:${YES_CORE})$`, "iu");
const YES_ANY = new RegExp(`^(?:${YES_CORE}|${YES_FILLER})$`, "iu");
export function isYes(text: string) {
  const words = text.split(/[\s,.!।]+/u).filter(Boolean);
  return words.length > 0 && words.length <= 6 && words.every((x) => YES_ANY.test(x)) && words.some((x) => YES_WORD.test(x));
}
const NO = /^(no|nope|wrong|not correct|nahi|nahin|galat( hai)?|नहीं|गलत( है)?|இல்லை|தவறு)([\s,.!।]|$)/iu;

const WEEKDAYS: [RegExp, number][] = [
  [w("sunday|raviwar|itwaar|रविवार|इतवार|ஞாயிறு"), 0],
  [w("monday|somwar|सोमवार|திங்கள்"), 1],
  [w("tuesday|mangalwar|मंगलवार|செவ்வாய்"), 2],
  [w("wednesday|budhwar|बुधवार|புதன்"), 3],
  [w("thursday|guruwar|गुरुवार|வியாழன்"), 4],
  [w("friday|shukrawar|शुक्रवार|வெள்ளி"), 5],
  [w("saturday|shaniwar|शनिवार|சனி"), 6],
];

export function parseDate(text: string, now: Date): { date?: string; dateTooFar?: boolean } {
  // "not tomorrow, day after" -> drop the rejected day first
  const t = text.replace(/\b(not|no)\s+(today|tomorrow)\b|\b(aaj|kal)\s+nahi\b/gi, " ");
  const at = (o: number) => ({ date: istDate(now, o) });
  const iso = t.match(/\b(20\d\d-\d\d-\d\d)\b/);
  if (iso) return { date: iso[1] };
  if (/day after(?! \d)|\bparso\b|\bparson\b|परसों|நாளை மறுநாள்/iu.test(t)) return at(2);
  if (/\btomorrow\b|\btmrw\b|\bkal\b|\bkl\b|நாளை/iu.test(t) || w("कल").test(t)) return at(1);
  if (/\btoday\b|\baaj\b|இன்று/iu.test(t) || w("आज").test(t)) return at(0);
  const inDays = t.match(/\b(?:in|after)\s+(\d+)\s+days?\b|\b(\d+)\s+din\b/i);
  if (inDays) {
    const n = Number(inDays[1] ?? inDays[2]);
    return n > 3 ? { dateTooFar: true } : at(n);
  }
  if (/next (week|month)|अगले (हफ्ते|महीने)|agle (hafte|mahine)|அடுத்த வாரம்/iu.test(t)) return { dateTooFar: true };
  for (const [re, day] of WEEKDAYS) {
    if (!re.test(t)) continue;
    for (let o = 0; o <= 7; o++) if (weekday(istDate(now, o)) === day) return at(o);
  }
  const dm = t.match(/\b(\d{1,2})(?:st|nd|rd|th)\b|\b(\d{1,2})\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|(\d{1,2})\s*तारीख|\b(\d{1,2})\s*tareekh/i);
  // ordinals inside addresses ("2nd Cross") are not dates
  if (dm && !/cross|floor|main|street|road|lane|block|phase|stage/i.test(t)) {
    const dom = Number(dm[1] ?? dm[2] ?? dm[3] ?? dm[4]);
    for (let o = 0; o <= 3; o++) if (Number(istDate(now, o).slice(8)) === dom) return at(o);
    return { dateTooFar: true };
  }
  return {};
}

export function parseSlot(t: string): Slot | undefined {
  if (/\bmorning\b|\bsubah\b|\bsubh\b|सुबह|காலை/iu.test(t)) return "morning";
  if (/\bafternoon\b|\bdop(a)?har\b|\bnoon\b|दोपहर|மதியம்/iu.test(t)) return "afternoon";
  if (/\bevening\b|\bshaa?m\b|शाम|மாலை/iu.test(t)) return "evening";
  return undefined;
}

const ADDRESS_INTENT =
  /address (is )?(wrong|incorrect|changed|galat)|wrong address|house (no|number)|full address|new address|pata (galat|badal)|ghar ka number|पता (गलत|बदल)|முகவரி (தவறு|மாற)/iu;
const LEAD_IN =
  /^.*?(?:\bit is\b|\bmy (?:new )?address(?: is)?\s*:?|full address\s*:|new address\s*:?|address (?:is )?(?:wrong|galat hai|changed)\s*[.:,]|ghar ka number missing tha\s*[.:,]|पता गलत है\s*[।.:,]|முகவரி தவறு\s*[.:,])\s*/iu;
const PIN_WORD = /(?:pin\s*code|pincode|pin|पिन\s*कोड|पिनकोड|பின்கோடு)\s*(?:is|:|-)?\s*(\d{4,7})/iu;

export function parseAddress(text: string, expecting: boolean): { addressIntent: boolean; address: Address } {
  const intent = ADDRESS_INTENT.test(text);
  const address: Address = {};
  const labelled = text.match(PIN_WORD);
  const six = [...text.matchAll(/(?<![\d-])(\d{6})(?!\d)/g)].pop();
  const trailing = text.match(/(?:^|[,\s])(\d{4,7})\s*(?:है|hai)?[.।]?\s*$/u);
  const pin = labelled?.[1] ?? six?.[1] ?? trailing?.[1];
  if (pin) address.pincode = pin;

  const body = text.replace(LEAD_IN, "").replace(LEAD_IN, "").replace(PIN_WORD, "").replace(pin ? new RegExp(`(?<!\\d)${pin}(?!\\d)`) : /$^/, "");
  const parts = body.split(/[,\n]/).map((s) => s.replace(/^[\s.।-]+|[\s.।-]+$/g, "")).filter(Boolean);
  const rest: string[] = [];
  for (const p of parts) {
    const lm =
      p.match(/^(?:near|landmark\s*:?|opp(?:osite)?\.?|behind|next to)\s+(.+)$/i) ?? p.match(/^(.+?)\s+(?:ke paas|ke pass|के पास|அருகில்)$/iu);
    if (lm) address.landmark = lm[1].trim();
    else rest.push(p);
  }
  const looksLikeStreet = /\d/.test(rest.join(" ")) && (Boolean(address.pincode) || /\b(flat|house|plot|sector|lane|nagar|road|street|colony|block|apartments?|floor|cross)\b|गली|नगर|தெரு/iu.test(body));
  if (rest.length && (looksLikeStreet || (intent && rest.length >= 2) || (expecting && /\d/.test(rest.join(" "))))) address.line1 = rest.join(", ");
  const hasAddress = intent || Boolean(address.line1) || Boolean(address.pincode && (expecting || labelled || text.trim().length <= 40));
  return { addressIntent: hasAddress, address: hasAddress ? address : {} };
}

export function parseMessage(text: string, now: Date, expectingAddress = false): Parsed {
  const t = text.trim().replace(/\s+/g, " ");
  const { addressIntent, address } = parseAddress(t, expectingAddress);
  // street text can contain words like "Main" or numbers that look like dates
  const dated = address.line1 ? {} : parseDate(t, now);
  const never = NEVER_ORDERED.test(t);
  const refuse = !NEGATED_CANCEL.test(t) && REFUSE.test(t) && !dated.date;
  const offTopic = OFFTOPIC.test(t);
  return {
    stop: isStop(t),
    abuse: ABUSE.test(t),
    human: HUMAN.test(t),
    discount: DISCOUNT.test(t),
    paidClaim: PAID.test(t),
    prepaid: PREPAID.test(t) && !NEGATED_PREPAID.test(t),
    rto: never ? "never_ordered" : refuse ? "refused" : null,
    offTopic,
    confirm: isYes(t) ? "yes" : NO.test(t) ? "no" : null,
    ...(offTopic ? {} : dated),
    slot: address.line1 ? undefined : parseSlot(t),
    addressIntent,
    address,
  };
}
