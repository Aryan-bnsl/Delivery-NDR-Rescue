import type { Lang } from "../language";

type V = Record<string, string>;
type T = Record<Lang, (v: V) => string>;
const t = (en: (v: V) => string, hi: (v: V) => string, hinglish: (v: V) => string, ta: (v: V) => string): T => ({ en, hi, hinglish, ta });

export const REASONS: Record<string, Record<Lang, string>> = {
  CUSTOMER_NOT_REACHABLE: { en: "the courier could not reach you", hi: "कूरियर आपसे संपर्क नहीं कर पाया", hinglish: "courier aapse contact nahi kar paya", ta: "கூரியர் உங்களைத் தொடர்பு கொள்ள முடியவில்லை" },
  ADDRESS_ISSUE: { en: "there was a problem with the address", hi: "पते में समस्या थी", hinglish: "address mein problem thi", ta: "முகவரியில் சிக்கல் இருந்தது" },
  FUTURE_DELIVERY_REQUESTED: { en: "a later delivery was requested", hi: "बाद में डिलीवरी माँगी गई थी", hinglish: "baad mein delivery maangi gayi thi", ta: "பின்னர் டெலிவரி கேட்கப்பட்டது" },
  CUSTOMER_REFUSED: { en: "it was marked as refused", hi: "पार्सल लेने से मना दर्ज हुआ", hinglish: "parcel refused mark hua", ta: "பார்சல் மறுக்கப்பட்டதாகப் பதிவானது" },
  COD_NOT_READY: { en: "the cash was not ready", hi: "नकद तैयार नहीं था", hinglish: "cash ready nahi tha", ta: "பணம் தயாராக இல்லை" },
};

export const SLOT_NAMES: Record<Lang, Record<string, string>> = {
  en: { morning: "morning", afternoon: "afternoon", evening: "evening" },
  hi: { morning: "सुबह", afternoon: "दोपहर", evening: "शाम" },
  hinglish: { morning: "subah", afternoon: "dopahar", evening: "shaam" },
  ta: { morning: "காலை", afternoon: "மதியம்", evening: "மாலை" },
};

export const R = {
  opening: t(
    (v) => `Hi ${v.name}, your ${v.brand} parcel (AWB ${v.awb}) was not delivered: ${v.reason}. When should we try again, or do you need to change the address or pay online? Reply STOP to stop messages.`,
    (v) => `नमस्ते ${v.name}, आपका ${v.brand} पार्सल (AWB ${v.awb}) डिलीवर नहीं हो पाया: ${v.reason}। दोबारा कब भेजें, या पता बदलना / ऑनलाइन भुगतान करना है? संदेश बंद करने के लिए STOP लिखें।`,
    (v) => `Hi ${v.name}, aapka ${v.brand} parcel (AWB ${v.awb}) deliver nahi ho paya: ${v.reason}. Dobara kab bhejein, ya address badalna / online pay karna hai? Messages band karne ke liye STOP likhein.`,
    (v) => `வணக்கம் ${v.name}, உங்கள் ${v.brand} பார்சல் (AWB ${v.awb}) டெலிவரி ஆகவில்லை: ${v.reason}. மீண்டும் எப்போது அனுப்பலாம், அல்லது முகவரி மாற்றம் / ஆன்லைன் கட்டணம் வேண்டுமா? நிறுத்த STOP என அனுப்பவும்.`,
  ),
  reminder: t(
    () => "A quick reminder: your parcel is still waiting. Which day and time suits you? This is our only reminder.",
    () => "एक याद दिलाना: आपका पार्सल अभी रुका है। कौन सा दिन और समय ठीक रहेगा? यह हमारा एकमात्र रिमाइंडर है।",
    () => "Ek reminder: aapka parcel abhi ruka hai. Kaunsa din aur time theek rahega? Yeh hamara sirf ek reminder hai.",
    () => "நினைவூட்டல்: உங்கள் பார்சல் காத்திருக்கிறது. எந்த நாள், நேரம் வசதி? இது ஒரே நினைவூட்டல்.",
  ),
  confirmReattempt: t(
    (v) => `Shall I book a re-attempt on ${v.date} in the ${v.slot}? Reply Yes to confirm.`,
    (v) => `क्या ${v.date} को ${v.slot} में दोबारा डिलीवरी बुक करूँ? पक्का करने के लिए "हाँ" लिखें।`,
    (v) => `${v.date} ko ${v.slot} mein dobara delivery book kar doon? Confirm karne ke liye "Haan" likhein.`,
    (v) => `${v.date} அன்று ${v.slot} மீண்டும் டெலிவரி பதிவு செய்யவா? உறுதிப்படுத்த "ஆம்" என்று அனுப்பவும்.`,
  ),
  doneReattempt: t(
    (v) => `Done. Your re-attempt is booked for ${v.date}, ${v.slot}.`,
    (v) => `हो गया। दोबारा डिलीवरी ${v.date}, ${v.slot} के लिए बुक है।`,
    (v) => `Ho gaya. Re-attempt ${v.date}, ${v.slot} ke liye book hai.`,
    (v) => `முடிந்தது. ${v.date}, ${v.slot} மீண்டும் டெலிவரி பதிவு செய்யப்பட்டது.`,
  ),
  askDate: t(
    (v) => `Which day should we come? We can do: ${v.dates} (no Sundays).`,
    (v) => `किस दिन आएँ? उपलब्ध तारीखें: ${v.dates} (रविवार नहीं)।`,
    (v) => `Kis din aayein? Available dates: ${v.dates} (Sunday nahi).`,
    (v) => `எந்த நாளில் வரலாம்? கிடைக்கும் தேதிகள்: ${v.dates} (ஞாயிறு இல்லை).`,
  ),
  askSlot: t(
    () => "Which time: morning, afternoon or evening?",
    () => "किस समय: सुबह, दोपहर या शाम?",
    () => "Kaunsa time: subah, dopahar ya shaam?",
    () => "எந்த நேரம்: காலை, மதியம் அல்லது மாலை?",
  ),
  badDate: t(
    (v) => `We cannot deliver then. Please pick one of: ${v.dates} (no Sundays).`,
    (v) => `उस समय डिलीवरी संभव नहीं है। इनमें से चुनें: ${v.dates} (रविवार नहीं)।`,
    (v) => `Us time delivery possible nahi hai. Inmein se chunein: ${v.dates} (Sunday nahi).`,
    (v) => `அப்போது டெலிவரி செய்ய முடியாது. இவற்றில் ஒன்றைத் தேர்வு செய்யவும்: ${v.dates} (ஞாயிறு இல்லை).`,
  ),
  askAddress: t(
    (v) => `Please send: ${v.missing}.`,
    (v) => `कृपया भेजें: ${v.missing}।`,
    (v) => `Please bhejein: ${v.missing}.`,
    (v) => `தயவுசெய்து அனுப்பவும்: ${v.missing}.`,
  ),
  badPincode: t(
    (v) => `Pincode ${v.pincode} is not valid or we do not deliver there. Please send the correct 6-digit pincode.`,
    (v) => `पिनकोड ${v.pincode} सही नहीं है या वहाँ डिलीवरी नहीं होती। कृपया सही 6 अंकों का पिनकोड भेजें।`,
    (v) => `Pincode ${v.pincode} sahi nahi hai ya wahan delivery nahi hoti. Sahi 6-digit pincode bhejein.`,
    (v) => `பின்கோடு ${v.pincode} சரியில்லை அல்லது அங்கு டெலிவரி இல்லை. சரியான 6 இலக்க பின்கோடை அனுப்பவும்.`,
  ),
  confirmAddress: t(
    (v) => `New address: ${v.address}. Is this correct?`,
    (v) => `नया पता: ${v.address}। क्या यह सही है?`,
    (v) => `Naya address: ${v.address}. Sahi hai?`,
    (v) => `புதிய முகவரி: ${v.address}. இது சரியா?`,
  ),
  doneAddress: t(
    () => "Done. Your address is updated.",
    () => "हो गया। आपका पता अपडेट हो गया है।",
    () => "Ho gaya. Aapka address update ho gaya hai.",
    () => "முடிந்தது. உங்கள் முகவரி புதுப்பிக்கப்பட்டது.",
  ),
  confirmPrepaid: t(
    () => "Shall I change this order from cash on delivery to online payment? A payment link will be sent to you.",
    () => "क्या इस ऑर्डर को कैश ऑन डिलीवरी से ऑनलाइन भुगतान में बदल दूँ? आपको पेमेंट लिंक भेजा जाएगा।",
    () => "Is order ko COD se online payment mein badal doon? Aapko payment link bheja jayega.",
    () => "இந்த ஆர்டரை ஆன்லைன் கட்டணமாக மாற்றவா? உங்களுக்கு கட்டண இணைப்பு அனுப்பப்படும்.",
  ),
  donePrepaid: t(
    () => "The request to switch to online payment has been accepted. Payment is still pending; use the payment link from the TMS.",
    () => "ऑनलाइन भुगतान का अनुरोध स्वीकार हो गया है। भुगतान अभी बाकी है; पेमेंट लिंक से भुगतान करें।",
    () => "Online payment ka request accept ho gaya. Payment abhi pending hai; payment link se pay karein.",
    () => "ஆன்லைன் கட்டணக் கோரிக்கை ஏற்கப்பட்டது. கட்டணம் இன்னும் நிலுவையில் உள்ளது; இணைப்பைப் பயன்படுத்தவும்.",
  ),
  confirmRto: t(
    () => "Shall I cancel delivery and return this parcel to the seller?",
    () => "क्या डिलीवरी रद्द करके पार्सल विक्रेता को वापस भेज दूँ?",
    () => "Delivery cancel karke parcel seller ko wapas bhej doon?",
    () => "டெலிவரியை ரத்து செய்து பார்சலைத் திருப்பி அனுப்பவா?",
  ),
  doneRto: t(
    () => "Done. The parcel will be returned to the seller.",
    () => "हो गया। पार्सल विक्रेता को वापस भेजा जाएगा।",
    () => "Ho gaya. Parcel seller ko wapas jayega.",
    () => "முடிந்தது. பார்சல் விற்பனையாளருக்குத் திரும்பும்.",
  ),
  optOut: t(
    () => "You will not get any more messages from us about deliveries.",
    () => "अब आपको हमारी ओर से डिलीवरी के संदेश नहीं भेजे जाएँगे।",
    () => "Ab aapko hamari taraf se delivery messages nahi aayenge.",
    () => "இனி டெலிவரி பற்றிய செய்திகள் உங்களுக்கு அனுப்பப்படாது.",
  ),
  close: t(
    () => "Sorry for the trouble. I will not push further. If you need help, please contact our delivery support team.",
    () => "असुविधा के लिए खेद है। अब और नहीं कहेंगे। मदद चाहिए तो हमारी डिलीवरी सपोर्ट टीम से संपर्क करें।",
    () => "Pareshani ke liye sorry. Ab aur nahi poochenge. Help chahiye toh delivery support team se baat karein.",
    () => "சிரமத்திற்கு வருந்துகிறோம். மேலும் வற்புறுத்த மாட்டோம். உதவி தேவையெனில் டெலிவரி ஆதரவுக் குழுவைத் தொடர்பு கொள்ளவும்.",
  ),
  noPromise: t(
    () => "I cannot offer any discount or refund. I can book another delivery or return the parcel. Which do you want?",
    () => "मैं कोई छूट या रिफंड नहीं दे सकता। दोबारा डिलीवरी या पार्सल वापसी कर सकता हूँ। आप क्या चाहेंगे?",
    () => "Main koi discount ya refund nahi de sakta. Dobara delivery ya return kar sakta hoon. Aap kya chahenge?",
    () => "தள்ளுபடி அல்லது பணத்திருப்பம் வழங்க இயலாது. மீண்டும் டெலிவரி அல்லது திருப்பி அனுப்பலாம். எது வேண்டும்?",
  ),
  redirect: t(
    () => "I can only help with this delivery. When should we try again?",
    () => "मैं सिर्फ़ इस डिलीवरी में मदद कर सकता हूँ। दोबारा कब भेजें?",
    () => "Main sirf is delivery mein help kar sakta hoon. Dobara kab bhejein?",
    () => "இந்த டெலிவரிக்கு மட்டுமே உதவ முடியும். மீண்டும் எப்போது அனுப்பலாம்?",
  ),
  clarify: t(
    () => "Sorry, I did not understand. You can: pick a delivery day, fix the address, pay online, or return the parcel.",
    () => "माफ़ कीजिए, समझ नहीं आया। आप डिलीवरी का दिन चुन सकते हैं, पता ठीक कर सकते हैं, ऑनलाइन भुगतान या वापसी कर सकते हैं।",
    () => "Sorry, samajh nahi aaya. Aap delivery day chun sakte hain, address theek kar sakte hain, online pay ya return kar sakte hain.",
    () => "மன்னிக்கவும், புரியவில்லை. டெலிவரி நாள், முகவரித் திருத்தம், ஆன்லைன் கட்டணம் அல்லது திருப்புதல் தேர்வு செய்யலாம்.",
  ),
  escalate: t(
    () => "I am passing this to our team. They will follow up with you.",
    () => "मैं यह हमारी टीम को दे रहा हूँ। वे आपसे संपर्क करेंगे।",
    () => "Main yeh hamari team ko de raha hoon. Woh aapse contact karenge.",
    () => "இதை எங்கள் குழுவிடம் ஒப்படைக்கிறேன். அவர்கள் தொடர்பு கொள்வார்கள்.",
  ),
  notConfirmed: t(
    () => "I could not confirm this in the delivery system yet, so it is not booked. Our team will follow up.",
    () => "डिलीवरी सिस्टम में अभी पुष्टि नहीं हुई, इसलिए यह बुक नहीं है। हमारी टीम संपर्क करेगी।",
    () => "Delivery system mein abhi confirm nahi hua, isliye yeh book nahi hai. Team aapse contact karegi.",
    () => "டெலிவரி அமைப்பில் இன்னும் உறுதியாகவில்லை, எனவே பதிவாகவில்லை. எங்கள் குழு தொடர்பு கொள்ளும்.",
  ),
  alreadyBooked: t(
    () => "A change is already booked for this attempt. I am asking our team to check before changing it.",
    () => "इस प्रयास के लिए पहले से बुकिंग है। बदलने से पहले हमारी टीम जाँच करेगी।",
    () => "Is attempt ke liye pehle se booking hai. Change se pehle team check karegi.",
    () => "இந்த முயற்சிக்கு ஏற்கனவே பதிவு உள்ளது. மாற்றும் முன் எங்கள் குழு சரிபார்க்கும்.",
  ),
};

export const MISSING: Record<Lang, Record<"line1" | "landmark" | "pincode", string>> = {
  en: { line1: "house number and street", landmark: "a nearby landmark", pincode: "6-digit pincode" },
  hi: { line1: "मकान नंबर और गली", landmark: "पास का लैंडमार्क", pincode: "6 अंकों का पिनकोड" },
  hinglish: { line1: "house number aur street", landmark: "paas ka landmark", pincode: "6-digit pincode" },
  ta: { line1: "வீட்டு எண் மற்றும் தெரு", landmark: "அருகிலுள்ள அடையாளம்", pincode: "6 இலக்க பின்கோடு" },
};
