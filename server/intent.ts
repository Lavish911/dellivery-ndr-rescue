// A two-class multinomial Naive Bayes model for incomplete requests.
// It can only pick a follow-up question. It cannot propose a date, confirm or write.
const examples = {
  schedule: [
    'please reschedule the delivery',
    'can you try again',
    'another delivery attempt',
    'i missed my delivery',
    'bring it again',
    'can i get another slot',
    'i was away please come back',
    'please deliver later',
    'change the delivery time',
    'dobara delivery chahiye',
    'phir se aao',
    'baad mein bhejna',
    'फिर से डिलीवरी चाहिए',
    'दोबारा भेज दीजिए',
    'फिर से आओ',
    'மீண்டும் அனுப்புங்கள்',
    'மறுபடியும் டெலிவரி செய்யவும்',
    'வேறு நேரத்தில் வாருங்கள்',
    'தயவுசெய்து மீண்டும் முயற்சிக்கவும்',
    'பார்சலை மறுபடியும் அனுப்புங்கள்',
    'மீண்டும் வர முடியுமா',
  ],
  other: [
    'where is my delivery',
    'wrong address',
    'i need help with payment',
    'pay online',
    'parcel damaged',
    'when did you call',
    'talk to a human',
    'this is not my order',
    'another question',
    'i have a complaint',
    'track my delivery',
    'return my parcel',
    'nahi chahiye',
    'payment karna hai',
    'pata badalna hai',
    'पता बदलना है',
    'पार्सल कहाँ है',
    'எங்கே உள்ளது',
    'முகவரி மாற்ற வேண்டும்',
    'பணம் செலுத்த வேண்டும்',
  ],
}

const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []
function fit(lines: string[]) {
  const words = lines.flatMap(tokens)
  const frequencies = new Map<string, number>()
  for (const word of words) frequencies.set(word, (frequencies.get(word) ?? 0) + 1)
  return { frequencies, total: words.length }
}
const schedule = fit(examples.schedule)
const other = fit(examples.other)
const vocabulary = new Set([...schedule.frequencies.keys(), ...other.frequencies.keys()])

// A fixed vocabulary excludes names, identifiers and free-form address text.
// Nothing is sent to a service. No customer input updates the fitted model.
export function asksForAnotherAttempt(message: string) {
  const observed = [...new Set(tokens(message).filter((word) => vocabulary.has(word)))]
  if (observed.length < 2) return false
  const likelihood = (model: ReturnType<typeof fit>) =>
    observed.reduce(
      (sum, token) =>
        sum + Math.log(((model.frequencies.get(token) ?? 0) + 1) / (model.total + vocabulary.size)),
      0,
    )
  return likelihood(schedule) - likelihood(other) > Math.log(4)
}
