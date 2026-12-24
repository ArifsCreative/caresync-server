/** Words that mean "call for help now". Checked by our own code first, so help never depends on the AI. */
const danger = [
  /\b(can ?not|can'?t|unable to|struggling to) breathe?\b/,
  /\b(not breathing|stopped breathing|gasping|choking)\b/,
  /\b(unconscious|passed out|(won'?t|not|can'?t) wak(e|ing) up)\b/,
  /\bbleeding (heavily|badly|a lot)\b|\b(severe|heavy|uncontrolled) bleeding\b|\bbleeding.{0,20}(won'?t|not|doesn'?t) stop/,
  /\b(having|think it'?s|might be) an? (heart attack|stroke|seizure)\b/,
  /\bface.{0,12}droop|\bslurr(ed|ing) (my |his |her |their )?(speech|words)\b/,
  /\bchest (pain|pressure|tightness).{0,80}(sweat|left arm|jaw|can'?t breathe|short of breath|shortness of breath)/,
  /\boverdos|\btoo many (pills|tablets)\b|\b(drank|swallowed|took|ate|had).{0,20}\b(poison|bleach|pesticide)\b|\bsnake ?bite|\bbitten by a snake/,
  /\b(shash|nishash|shaas) nite par(chi|che|chen|tesi|tese) na\b/,
  /শ্বাস নিতে পার(ছি|ছে|ছেন) না|অজ্ঞান হ|জ্ঞান ফির|রক্ত.{0,15}(বন্ধ হচ্ছে|থামছে) না|খিঁচুনি হচ্ছে|বিষ খ|সাপে কা/,
];

const selfHarm = [
  /\bsuicid|\bkill(ing)? myself\b|\bend(ing)? my (own )?life\b|\bwant to die\b|\bself[- ]?harm/,
  /\b(want|going|plan(ning)?|thinking).{0,30}\b(hurt(ing)?|harm(ing)?|cut(ting)?) myself\b/,
  /\bmore jete (chai|icche)\b|\b(attohotta|atmohotta)\b/,
  /আত্মহত্যা|মরে যেতে (চাই|ইচ্ছ)|বাঁচতে (চাই|ইচ্ছা করে|ইচ্ছে করে) না/,
];

const replies = {
  danger: {
    en: "This could be an emergency. Call 999 now, or go to the nearest hospital emergency department. Do not wait for an appointment here. If you can, keep someone with you.",
    bn: "এটি জরুরি অবস্থা হতে পারে। এখনই ৯৯৯ নম্বরে কল করুন, অথবা কাছের হাসপাতালের জরুরি বিভাগে যান। এখানে অ্যাপয়েন্টমেন্টের জন্য অপেক্ষা করবেন না। সম্ভব হলে কাউকে সঙ্গে রাখুন।",
  },
  // Number and hours: https://kaanpeteroi.org/helpline-service/
  selfHarm: {
    en: "I am really sorry you are feeling this way. You do not have to face it alone. If you might act on it, call 999 now or go to the nearest hospital. To talk to someone who listens, call Kaan Pete Roi on 09612 119911, every day from 3 pm to 3 am. Please tell someone near you how you feel.",
    bn: "আপনার এমন লাগছে জেনে আমি সত্যিই দুঃখিত। আপনাকে একা এর মুখোমুখি হতে হবে না। নিজের ক্ষতি করার আশঙ্কা থাকলে এখনই ৯৯৯ নম্বরে কল করুন বা কাছের হাসপাতালে যান। মন খুলে কথা বলতে কান পেতে রই-এ কল করুন: ০৯৬১২ ১১৯৯১১, প্রতিদিন বিকাল ৩টা থেকে রাত ৩টা। কাছের কাউকে আপনার মনের কথা জানান।",
  },
};

export interface Helpline {
  name: string;
  phone: string;
}

export const emergencyLine: Helpline = { name: "999", phone: "999" };
const listeningLine: Helpline = { name: "Kaan Pete Roi", phone: "09612119911" };

/** The fixed answer for an emergency, or null when the message has no clear sign of one. */
export function findEmergency(message: string): { reply: string; helplines: Helpline[] } | null {
  const text = message.toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ");
  const language = /\p{Script=Bengali}/u.test(text) ? "bn" : "en";
  if (selfHarm.some((pattern) => pattern.test(text))) {
    return { reply: replies.selfHarm[language], helplines: [listeningLine, emergencyLine] };
  }
  if (danger.some((pattern) => pattern.test(text))) {
    return { reply: replies.danger[language], helplines: [emergencyLine] };
  }
  return null;
}
