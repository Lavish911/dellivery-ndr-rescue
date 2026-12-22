import type { Report } from './tms.ts'
import type { reasons } from '../shared/reasons.ts'
import { greeting, policy } from './brands.ts'
import { phrase } from './messages.ts'

const templates = {
  en: {
    CUSTOMER_NOT_REACHABLE:
      'We could not reach you. Would you still like delivery? Which day and time window works for you?',
    ADDRESS_ISSUE:
      'We had trouble finding the address. Please share your house number, street, landmark, city and six-digit pincode.',
    FUTURE_DELIVERY_REQUESTED:
      'Which day would suit you for delivery? You can choose morning, afternoon or evening.',
    CUSTOMER_REFUSED:
      'Our courier recorded a refusal. Would you like to receive the parcel or return it?',
    COD_NOT_READY:
      'Would you like to switch to online payment or arrange another cash-on-delivery attempt?',
  },
  hi: {
    CUSTOMER_NOT_REACHABLE:
      'हम आपसे संपर्क नहीं कर पाए। क्या आप अभी भी पार्सल लेना चाहते हैं? कौन सा दिन और समय ठीक रहेगा?',
    ADDRESS_ISSUE:
      'हमें पता ढूँढने में दिक्कत हुई। कृपया मकान नंबर, गली, नज़दीकी पहचान, शहर और छह अंकों का पिनकोड बताएं।',
    FUTURE_DELIVERY_REQUESTED: 'आप किस दिन डिलीवरी चाहते हैं? सुबह, दोपहर या शाम चुन सकते हैं।',
    CUSTOMER_REFUSED:
      'कूरियर के अनुसार आपने पार्सल लेने से मना किया था। क्या आप इसे लेना चाहते हैं या वापस भेजना चाहते हैं?',
    COD_NOT_READY: 'क्या आप ऑनलाइन भुगतान करना चाहेंगे या किसी और समय नकद देकर पार्सल लेना चाहेंगे?',
  },
  ta: {
    CUSTOMER_NOT_REACHABLE:
      'உங்களைத் தொடர்பு கொள்ள முடியவில்லை. பார்சல் இன்னும் வேண்டுமா? எந்த நாள், நேரம் உங்களுக்கு வசதி?',
    ADDRESS_ISSUE:
      'முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம், நகரம் மற்றும் ஆறு இலக்க அஞ்சல் குறியீட்டைப் பகிரவும்.',
    FUTURE_DELIVERY_REQUESTED: 'எந்த நாளில் பார்சல் வேண்டும்? காலை, மதியம் அல்லது மாலையைத் தேர்வு செய்யலாம்.',
    CUSTOMER_REFUSED:
      'பார்சலை வாங்க மறுத்ததாகப் பதிவு செய்யப்பட்டுள்ளது. பார்சலைப் பெற விரும்புகிறீர்களா அல்லது திருப்பி அனுப்ப வேண்டுமா?',
    COD_NOT_READY:
      'ஆன்லைனில் பணம் செலுத்த விரும்புகிறீர்களா அல்லது பிறகு பணம் கொடுத்து பார்சலைப் பெற விரும்புகிறீர்களா?',
  },
  hinglish: {
    CUSTOMER_NOT_REACHABLE:
      'Aapse contact nahi ho paaya. Kya aapko parcel abhi bhi chahiye? Kaunsa din aur time theek rahega?',
    ADDRESS_ISSUE:
      'Address nahi mila. House number, street, landmark, city aur 6-digit pincode bata sakte hain?',
    FUTURE_DELIVERY_REQUESTED: 'Kis din delivery chahiye? Subah, dopahar ya shaam?',
    CUSTOMER_REFUSED: 'Courier ne refusal mark kiya hai. Parcel lena chahenge ya return karna hai?',
    COD_NOT_READY: 'Online payment karna chahenge ya baad mein cash dekar parcel lena hai?',
  },
} satisfies Record<string, Record<keyof typeof reasons, string>>

export function opener(x: Report) {
  const lang =
    x.language && Object.hasOwn(templates, x.language)
      ? (x.language as keyof typeof templates)
      : null
  const rules = policy(x.brand)
  const locale = lang && rules.languages.includes(lang) ? lang : rules.languages[0]
  const messages = templates[locale]
  const question = Object.hasOwn(messages, x.reason)
    ? messages[x.reason as keyof typeof reasons]
    : 'Our delivery team will review this attempt.'
  return (
    greeting(x.brand, locale) +
    ' ' +
    x.brand +
    ' · ' +
    (x.reason === 'COD_NOT_READY' && !rules.allowed.includes('payment-mode')
      ? phrase(locale, 'choose')
      : question) +
    (lang && rules.languages.includes(lang)
      ? ''
      : '\n\n' +
        rules.languages
          .map((l) => ({ en: 'English', hi: 'हिंदी', ta: 'தமிழ்', hinglish: 'Hinglish' })[l])
          .join(' · '))
  )
}
