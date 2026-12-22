import type { Locale, Proposal } from './scheduling.ts'
import { choices } from './scheduling.ts'
const dictionary = {
  en: {
    morning: 'morning',
    afternoon: 'afternoon',
    evening: 'evening',
    ask: 'Which day and slot work for you? Choose morning, afternoon or evening.',
    day: 'Which delivery date works for you?',
    slot: 'Which slot would you like? Morning, afternoon or evening?',
    confirm: 'Shall I reschedule for {when} IST? Reply Yes to confirm or tell me what to change.',
    done: 'Your next delivery attempt is scheduled for {when} IST.',
    invalid:
      'Choose one date from today through the next three days, excluding Sundays. Available dates',
    declined: 'Understood. I have cleared the proposed change. No booking was made.',
    policy: 'I can help with a delivery slot. I cannot offer refunds, discounts or free delivery.',
    pending:
      'I could not verify this change. It is flagged for review. Please do not book it again.',
    stop: 'You have opted out. No further messages will be sent.',
    stale: 'That request is no longer current. Please choose a new date and slot.',
    other:
      'I can help reschedule delivery here. Please contact the delivery desk for other changes.',
  },
  hinglish: {
    morning: 'subah',
    afternoon: 'dopahar',
    evening: 'shaam',
    ask: 'Kaunsi date aur slot chahiye? Subah, dopahar ya shaam?',
    day: 'Kis din delivery chahiye?',
    slot: 'Subah, dopahar ya shaam?',
    confirm: 'Kya {when} IST ke liye delivery book karun? Haan bolein ya change batayein.',
    done: 'Delivery ka agla attempt {when} IST ke liye book ho gaya hai.',
    invalid: 'Aaj se 3 din tak ki ek date chunein. Sunday ko delivery nahi hoti. Available dates',
    declined: 'Theek hai. Proposed change hata diya. Booking nahi hui.',
    policy:
      'Refund, discount ya free delivery offer nahi kar sakte. Delivery slot mein madad kar sakte hain.',
    pending: 'Booking verify nahi hui. Team review karegi. Dobara book mat karein.',
    stop: 'Theek hai. Ab aapko aur messages nahi aayenge.',
    stale: 'Purani request expire ho gayi. Nayi date aur slot batayein.',
    other:
      'Yahan delivery reschedule kar sakte hain. Baaki changes ke liye delivery desk se baat karein.',
  },
  hi: {
    morning: 'सुबह',
    afternoon: 'दोपहर',
    evening: 'शाम',
    ask: 'किस दिन और किस समय डिलीवरी चाहिए? सुबह, दोपहर या शाम?',
    day: 'किस दिन डिलीवरी चाहिए?',
    slot: 'किस समय डिलीवरी चाहिए? सुबह, दोपहर या शाम?',
    confirm: 'क्या मैं {when} IST के लिए डिलीवरी तय कर दूँ? हाँ कहें या बदलाव बताएं।',
    done: 'आपकी अगली डिलीवरी {when} IST के लिए तय हो गई है।',
    invalid: 'आज से अगले तीन दिनों में एक तारीख चुनें। रविवार को डिलीवरी नहीं होती। उपलब्ध तारीखें',
    declined: 'ठीक है। प्रस्ताव हटा दिया गया है। बुकिंग नहीं हुई है।',
    policy: 'हम रिफंड, छूट या मुफ्त डिलीवरी नहीं दे सकते। डिलीवरी का समय बदलने में मदद कर सकते हैं।',
    pending: 'बदलाव की पुष्टि नहीं हो सकी। टीम इसकी जाँच करेगी। कृपया फिर से बुक न करें।',
    stop: 'आपका अनुरोध दर्ज है। अब आपको और संदेश नहीं भेजे जाएंगे।',
    stale: 'पुराना अनुरोध अब मान्य नहीं है। कृपया नई तारीख और समय बताएं।',
    other: 'यहाँ डिलीवरी का समय बदल सकते हैं। अन्य बदलाव के लिए डिलीवरी टीम से संपर्क करें।',
  },
  ta: {
    morning: 'காலை',
    afternoon: 'மதியம்',
    evening: 'மாலை',
    ask: 'எந்த நாளில் எந்த நேரத்தில் பார்சல் வேண்டும்? காலை, மதியம் அல்லது மாலை?',
    day: 'எந்த நாளில் பார்சல் வேண்டும்?',
    slot: 'காலை, மதியம் அல்லது மாலை எது வசதி?',
    confirm:
      '{when} IST நேரத்திற்கு டெலிவரியை மாற்றலாமா? ஆம் என்று உறுதிப்படுத்தவும் அல்லது மாற்றத்தைச் சொல்லவும்.',
    done: 'அடுத்த டெலிவரி {when} IST நேரத்திற்குப் பதிவு செய்யப்பட்டது.',
    invalid: 'இன்று முதல் அடுத்த மூன்று நாட்களில் ஞாயிறு தவிர ஒரு தேதியைத் தேர்வு செய்யவும். கிடைக்கும் தேதிகள்',
    declined: 'சரி. மாற்றத்தைக் கைவிட்டேன். முன்பதிவு செய்யவில்லை.',
    policy:
      'பணம் திரும்ப வழங்கவோ தள்ளுபடி அல்லது இலவச டெலிவரி வழங்கவோ முடியாது. நேரத்தை மாற்ற உதவ முடியும்.',
    pending: 'மாற்றத்தை உறுதிப்படுத்த முடியவில்லை. குழு சரிபார்க்கும். மீண்டும் பதிவு செய்ய வேண்டாம்.',
    stop: 'உங்கள் கோரிக்கை பதிவு செய்யப்பட்டது. இனி செய்திகள் அனுப்பப்படாது.',
    stale: 'முந்தைய கோரிக்கை காலாவதியானது. புதிய தேதி மற்றும் நேரம் கூறவும்.',
    other: 'இங்கே டெலிவரி நேரத்தை மாற்றலாம். பிற மாற்றங்களுக்கு டெலிவரி குழுவைத் தொடர்பு கொள்ளவும்.',
  },
}
export type Reply = Exclude<keyof typeof dictionary.en, 'morning' | 'afternoon' | 'evening'>
export function say(lang: Locale, intent: Reply, p: Proposal = {}, now = new Date()) {
  const d = dictionary[lang]
  const message = d[intent].replace('{when}', p.date + ' · ' + (p.slot ? d[p.slot] : ''))
  return intent === 'invalid' ? message + ' — ' + choices(now).join(', ') : message
}
