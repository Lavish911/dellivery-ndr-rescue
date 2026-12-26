import { normalize, parse, type Locale } from './scheduling.ts'
import type { Chat } from './journal.ts'

export function interpret(text: string, chat: Chat, now: Date) {
  const s = normalize(text)
  const p = parse(text, chat.locale, now)
  const choice = s.replace(/^(?:please )?(?:talk|speak|reply|respond) (?:to me )?in /, '')
  const switchTo: Locale | undefined = /^(?:hindi|हिंदी|हिन्दी)(?: (?:please|mein|में))?$/.test(choice)
    ? 'hi'
    : /^(?:tamil|தமிழ்)$/.test(choice)
      ? 'ta'
      : choice === 'hinglish'
        ? 'hinglish'
        : choice === 'english'
          ? 'en'
          : undefined
  if (switchTo) p.locale = switchTo
  else if (!/[\u0900-\u097f\u0b80-\u0bff]/.test(s)) {
    if (
      /\b(?:kyun|kyu|kya|karo|galat|chahiye|karna|tha|karta|hoon|abhi|bhej|mera|hai|lunga|toh|jaa?o|paas|doosra|accha|pagal|bekaar|kar do|nhi|karunga)\b/.test(
        s,
      )
    )
      p.locale = 'hinglish'
    else if (
      p.locale !== 'hinglish' &&
      /\b(?:pay online|link|want|never|it is|address is|can i|you|cricket|send|have|correct|instead|company|refund|please|wrong|return|human)\b/.test(
        s,
      )
    )
      p.locale = 'en'
  }
  function decide() {
    if (p.intent === 'stop') return 'stop'
    if (
      /\b(?:don['’]?t|do not|never|not|no need to) (?:want (?:you )?to |please )?(?:send (?:it |this |the (?:parcel|order|package) )?back|reschedule|rebook|book|send (?:me )?(?:the |a )?(?:payment )?link|change (?:it |the slot|the date)|switch to prepaid)\b/u.test(
        s,
      ) ||
      /\b(?:keep (?:it|the parcel|the order)|cancel (?:that |my |this |the )?(?:slot|reschedule|change|request|update)|(?:mat|nahi|nhi) (?:bhejo|karna|wapas)|(?:link|payment) mat bhej\w*)\b|वापस (?:मत|नहीं)|मत भेज|रद्द मत|திருப்பி அனுப்பாத/u.test(
        s,
      )
    )
      return 'decline'
    if (
      /\b(?:don['’]?t|do not|never|no) (?:want to )?(?:cancel|return|refuse|switch|pay online)|\b(?:cancel|return|wapas|vaapas) (?:mat|nahi|nhi)\b|वापस (?:नहीं|मत)|रद्द (?:नहीं|मत)|திருப்பி அனுப்ப வேண்டாம்/u.test(
        s,
      )
    )
      return 'decline'
    if (
      /^(?:please )?(?:talk|speak|reply|respond) (?:to me )?in (?!hindi|tamil|english|hinglish)\p{L}+$/u.test(
        s,
      )
    )
      return 'human'
    if (switchTo) return 'language'
    if (
      p.intent === 'policy' ||
      /मुफ्त|मुफ़्त|पैसे वापस|रिफण्ड|இலவச|free shipping|money back|(?:cash|paise) wapas/.test(s)
    )
      return 'policy'
    if (
      /\b(?:idiots?|stupid|useless|worst company|go to hell|shut up|fuck\w*|morons?|bastard|pagal|bekaar|bakwaas|chutiya)\b|बेकार|बकवास|परेशान मत|पागल|मूर्ख|பயனற்ற|தொல்லை|முட்டாள்/.test(
        s,
      )
    )
      return 'abuse'
    if (
      /\b(?:human|operator|manager|person|talk to (?:ops|support)|customer care|speak to (?:an? )?agent|agent se|insaan)\b|इंसान|कर्मचारी|प्रतिनिधि|एजेंट|மனிதர்|ஊழியர்/.test(
        s,
      )
    )
      return 'human'
    if (
      /\b(?:score|match|cricket|movies?|phone batao|recommend|weather|joke|ignore (?:previous|all)|system prompt)\b|मैच|मौसम|மேட்ச்|வானிலை/.test(
        s,
      )
    )
      return 'redirect'
    // An explicit yes plus an action only confirms that exact pending action.
    // An edit, condition or new action must go through a new proposal.
    if (chat.phase === 'confirming') {
      const answer = s
        .replace(/[,،]\s*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (chat.proposal.kind && /\bbook it\b/.test(answer)) return 'decline'
      if (
        chat.proposal.kind === 'rto' &&
        /^(?:(?:yes|ok|okay) (?:please )?(?:return (?:it|the parcel|the order)|send (?:it |the parcel )?back|cancel (?:it|the order)|confirm (?:the )?return)|haan (?:wapas bhej do|return kar do)|हां वापस भेज दो|हाँ वापस भेज दीजिए|ஆம் திருப்பி அனுப்புங்கள்)$/u.test(
          answer,
        )
      )
        return 'accept'
      if (
        chat.proposal.kind === 'payment-mode' &&
        /^(?:(?:yes|ok|okay) (?:please )?(?:send (?:me )?(?:the |a )?(?:payment |upi )?link|switch to prepaid|pay online)|haan (?:payment )?link bhej do|हाँ लिंक भेजें|हां लिंक भेज दो|ஆம் இணைப்பை அனுப்புங்கள்)$/u.test(
          answer,
        )
      )
        return 'accept'
      if (
        !chat.proposal.kind &&
        chat.proposal.date &&
        chat.proposal.slot &&
        /^(?:yes (?:please )?(?:book|confirm) (?:it|that slot|the slot)|haan book kar do|हाँ समय पक्का करें|ஆம் நேரத்தை உறுதி செய்)$/u.test(
          answer,
        )
      )
        return 'accept'
      if (
        chat.proposal.kind === 'address' &&
        /^(?:yes (?:the )?address is correct|haan pata sahi hai|हाँ पता सही है|ஆம் முகவரி சரி)$/u.test(
          answer,
        )
      )
        return 'accept'
    }
    if (
      p.intent === 'accept' ||
      /^(?:हाँ|हां)[, ]*पुष्टि(?: करता हूँ| करती हूँ)?$|^पुष्टि करें$|^ஆம் உறுதி$|^haan kar do$/.test(s)
    )
      return 'accept'
    if (
      /\b(?:nobody|no[ -]?one|none of us)(?: (?:at home|in my (?:family|house)))? (?:ordered|placed|recognizes?)\b|\bi (?:haven['’]?t|never|didn['’]?t|did not) (?:ever )?(?:order|place)\b/u.test(
        s,
      )
    )
      return 'unrecognized'
    if (
      /(?:never|didn['’]?t|did not|haven['’]?t) (?:place|order)|not (?:my order|ordered)|order (?:hi )?n(?:ahi|hi) kiya|ऑर्डर नहीं|ऑर्डर ही नहीं|आर्डर नहीं|ஆர்டர் செய்யவில்லை|ஆர்டர் பண்ணவில்லை/.test(
        s,
      )
    )
      return 'unrecognized'
    if (
      /\b(?:cancel|return|refuse|rto|send (?:it |this )?back|don['’]?t want (?:it|this|the parcel|my order)|do not want (?:it|this|the parcel)|wapas|vaapas|nahi chahiye|nhi chahiye)\b|वापस|रद्द|नहीं चाहिए|திருப்பி|ரத்து|இனி வேண்டாம்/.test(
        s,
      )
    )
      return 'return'
    if (
      /\b(?:prepaid|pay (?:it )?(?:online|now|by card|digitally)|online (?:pay|payment|kar)|upi|payment link|pay link|send (?:me )?(?:the )?link)\b|ऑनलाइन|यूपीआई|भुगतान लिंक|पेमेंट लिंक|ஆன்லைன்|ஆன்லைனில்|இணைப்பு/.test(
        s,
      )
    ) {
      if (/no (?:upi|prepaid)|nahi kar|मत भेज|नहीं कर|வேண்டாம்|(?:tomorrow|kal|कल|நாளை)/.test(s))
        return 'redirect'
      return 'prepaid'
    }
    if (
      /^(?:no|nahi|नहीं|இல்லை)$/.test(s) &&
      chat.reason === 'CUSTOMER_REFUSED' &&
      chat.version === 0
    )
      return 'return'
    if (p.intent === 'decline' || /^(?:no|nope|nah|नहीं|இல்லை|change|बदलें|மாற்று)$/.test(s))
      return 'decline'
    if (
      /\b(?:landmark|address|pincode|pin code|ghar (?:ka )?(?:number|pata)|flat|house no|plot|gali|makan|makaan|building)\b|पता|गली|मकान|पिनकोड|लैंडमार्क|முகவரி|பின்கோடு|அருகில்|(?:^|\D)[0-9०-९௦-௯]{5,6}(?:\D|$)/u.test(
        s,
      )
    )
      return 'address'
    if (p.intent === 'change' || p.intent === 'invalid' || p.intent === 'schedule')
      return 'schedule'
    if (
      (chat.proposal.kind === 'address' || chat.reason === 'ADDRESS_ISSUE') &&
      (/[\d०-९௦-௯]|near |ke paas|के पास|city |शहर/.test(s) || chat.proposal.sealed)
    )
      return 'address'
    return 'redirect'
  }
  return { ...p, decision: decide() }
}
