import type { Locale } from './scheduling.ts'
// Approved responses, indexed in English, Hinglish, Hindi and Tamil order.
const messages = {
  pay: [
    'Switch this order from cash to prepaid? The delivery system will send a payment link. Please confirm.',
    'Cash se prepaid kar dein? Payment link delivery system bhejega. Confirm karein.',
    'क्या नकद की जगह ऑनलाइन भुगतान चुनें? डिलीवरी सिस्टम भुगतान का लिंक भेजेगा। कृपया पुष्टि करें।',
    'பணத்திற்கு பதில் ஆன்லைன் கட்டணத்திற்கு மாற்றலாமா? டெலிவரி சேவை பணம் செலுத்தும் இணைப்பை அனுப்பும். உறுதி செய்யவும்.',
  ],
  paid: [
    'The delivery system has sent a payment link. Payment is still pending.',
    'Payment link bhej diya gaya hai. Payment abhi pending hai.',
    'डिलीवरी सिस्टम ने भुगतान का लिंक भेज दिया है। भुगतान अभी बाकी है।',
    'பணம் செலுத்தும் இணைப்பு அனுப்பப்பட்டது. பணம் இன்னும் செலுத்தப்படவில்லை.',
  ],
  rto: [
    'Shall I return this parcel to the sender? Please confirm the return.',
    'Parcel wapas bhej dein? Return confirm karein.',
    'क्या यह पार्सल भेजने वाले को वापस कर दें? कृपया वापसी की पुष्टि करें।',
    'பார்சலை அனுப்பியவருக்குத் திருப்பி அனுப்பலாமா? உறுதி செய்யவும்.',
  ],
  unrecognized: [
    'Please check with others at home. If nobody recognizes this order, shall I return the parcel to the sender?',
    'Pehle ghar mein pooch lein. Agar kisi ne order nahi kiya, toh parcel wapas bhej dein?',
    'कृपया घर में एक बार पूछ लें। अगर किसी ने ऑर्डर नहीं किया, तो क्या पार्सल वापस भेज दें?',
    'வீட்டில் ஒருமுறை விசாரிக்கவும். யாரும் ஆர்டர் செய்யவில்லை என்றால் பார்சலைத் திருப்பி அனுப்பலாமா?',
  ],
  returned: [
    'Understood. The return to the sender is confirmed. Thank you.',
    'Theek hai, parcel ka return confirm ho gaya. Dhanyavaad.',
    'ठीक है, पार्सल की वापसी की पुष्टि हो गई है। धन्यवाद।',
    'சரி, பார்சலைத் திருப்பி அனுப்புவது உறுதியானது. நன்றி.',
  ],
  address: [
    'Please confirm this delivery address or tell me what to change.',
    'Delivery address confirm karein ya correction batayein.',
    'कृपया इस पते की पुष्टि करें या सुधार बताएं।',
    'இந்த முகவரியை உறுதி செய்யவும் அல்லது மாற்றத்தைத் தெரிவிக்கவும்.',
  ],
  updated: [
    'Your delivery address has been updated. Thank you.',
    'Delivery address update ho gaya hai. Dhanyavaad.',
    'आपका डिलीवरी पता अपडेट हो गया है। धन्यवाद।',
    'டெலிவரி முகவரி புதுப்பிக்கப்பட்டது. நன்றி.',
  ],
  line1: [
    'House number and street',
    'Ghar number aur gali',
    'मकान नंबर और गली',
    'வீட்டு எண் மற்றும் தெரு',
  ],
  landmark: ['Nearby landmark', 'Paas ka landmark', 'पास की पहचान', 'அருகிலுள்ள அடையாளம்'],
  city: ['City', 'Shehar', 'शहर', 'நகரம்'],
  pincode: ['Six-digit pincode', '6 digit pincode', 'छह अंकों का पिनकोड', 'ஆறு இலக்க அஞ்சல் குறியீடு'],
  missing: ['Please share', 'Kripya bhejein', 'कृपया बताएं', 'பகிரவும்'],
  invalidPin: [
    'That pincode is invalid. Please enter six digits.',
    'Pincode galat hai. 6 digit ka pin bhejein.',
    'पिनकोड सही नहीं है। कृपया छह अंक भेजें।',
    'அஞ்சல் குறியீடு தவறு. ஆறு இலக்கங்கள் அனுப்பவும்.',
  ],
  unserved: [
    'We cannot deliver to that pincode. Please share another serviceable pincode.',
    'Is pincode par delivery nahi hai. Doosra pincode bhejein.',
    'इस पिनकोड पर डिलीवरी उपलब्ध नहीं है। कृपया दूसरा पिनकोड बताएं।',
    'இந்த அஞ்சல் குறியீட்டில் சேவை இல்லை. வேறு குறியீட்டை அனுப்பவும்.',
  ],
  unavailable: [
    'I can’t verify service right now. Please retry the pincode or ask for the desk.',
    'Abhi check nahi ho pa raha. Pin phir bhejein ya team se baat karein.',
    'अभी सेवा की जाँच नहीं हो पा रही है। पिन फिर भेजें या टीम से संपर्क करें।',
    'சேவையை இப்போது சரிபார்க்க முடியவில்லை. குறியீட்டை மீண்டும் அனுப்பவும் அல்லது உதவி கேட்கவும்.',
  ],
  abuse: [
    'I’m sorry for the trouble. I’ll close this chat. Our delivery desk can help if needed.',
    'Takleef ke liye maafi. Chat yahin band karte hain. Zaroorat ho toh delivery team se baat karein.',
    'असुविधा के लिए क्षमा करें। मैं बातचीत यहीं समाप्त करता हूँ। मदद के लिए डिलीवरी टीम से संपर्क कर सकते हैं।',
    'சிரமத்திற்கு மன்னிக்கவும். உரையாடலை இங்கே முடிக்கிறேன். உதவிக்கு டெலிவரி குழுவைத் தொடர்பு கொள்ளலாம்.',
  ],
  redirect: [
    'I can help with your delivery. Would you like to change the time, address or payment method?',
    'Main delivery mein madad kar sakta hoon. Time, address ya payment badalna hai?',
    'मैं डिलीवरी में मदद कर सकता हूँ। क्या समय, पता या भुगतान का तरीका बदलना है?',
    'டெலிவரி நேரம், முகவரி அல்லது கட்டண முறையை மாற்ற உதவலாம். எது வேண்டும்?',
  ],
  policy: [
    'I can’t offer refunds, discounts or free delivery. Would you like another delivery attempt or a return?',
    'Refund, discount ya free delivery nahi de sakte. Dobara delivery chahiye ya return?',
    'मैं रिफंड, छूट या मुफ्त डिलीवरी नहीं दे सकता। दोबारा डिलीवरी चाहिए या वापसी?',
    'பணம் திரும்ப வழங்கவோ தள்ளுபடி அல்லது இலவச டெலிவரி தரவோ முடியாது. மீண்டும் டெலிவரி வேண்டுமா அல்லது திருப்பி அனுப்பலாமா?',
  ],
  handoff: [
    'I’ve passed this to the delivery desk for help.',
    'Delivery team ko madad ke liye bhej diya hai.',
    'मदद के लिए डिलीवरी टीम को सूचित कर दिया है।',
    'உதவிக்காக டெலிவரி குழுவிற்கு அனுப்பியுள்ளேன்.',
  ],
  reminder: [
    'A quick reminder about your missed delivery. Do you still need help with the parcel?',
    'Delivery ke baare mein ek reminder. Parcel ke liye madad chahiye?',
    'आपके पार्सल की डिलीवरी नहीं हो पाई थी। क्या आपको अभी भी मदद चाहिए?',
    'டெலிவரி தொடர்பான நினைவூட்டல். பார்சலுக்கு உதவி வேண்டுமா?',
  ],
  changed: [
    'No change made. Tell me what you would like to change.',
    'Koi change nahi hua. Kya badalna hai?',
    'कोई बदलाव नहीं हुआ। क्या बदलना चाहेंगे?',
    'மாற்றம் செய்யவில்லை. என்ன மாற்ற வேண்டும்?',
  ],
  choose: [
    'How can I help with your delivery?',
    'Delivery mein kaise madad karun?',
    'डिलीवरी में कैसे मदद करूँ?',
    'டெலிவரிக்கு எப்படி உதவலாம்?',
  ],
} as const
export type Message = keyof typeof messages
export function phrase(lang: Locale, name: Message): string {
  return messages[name][{ en: 0, hinglish: 1, hi: 2, ta: 3 }[lang]]
}
