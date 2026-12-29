// Verified December 2026 Gemini Model Catalog with automatic failover priority order.

export const CODING_MODELS = [
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    tier: 'ফ্ল্যাগশিপ',
    desc: 'সর্বোচ্চ রিজনিং ও জটিল সফটওয়্যার ইঞ্জিনিয়ারিং (1M কনটেক্সট)',
    defaultEnabled: true,
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    tier: 'প্রো-ফাস্ট',
    desc: 'ফ্রন্টিয়ার বুদ্ধিমত্তা + দ্রুত কোডিং ও টুল এক্সিকিউশন',
    defaultEnabled: true,
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    tier: 'ব্যালান্সড',
    desc: 'উচ্চ গতি ও দক্ষতার সাথে অ্যাপ তৈরি ও সাব-টাস্ক',
    defaultEnabled: true,
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tier: 'জেন-৪',
    desc: 'Gemini 4 সিরিজের আধুনিক মাল্টিমোডাল মডেল',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    tier: 'এজেন্টিক',
    desc: 'সফটওয়্যার ইঞ্জিনিয়ারিং ও অটোনোমাস এজেন্টের জন্য পরীক্ষিত',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro Preview',
    tier: 'প্রো',
    desc: 'গভীর বিশ্লেষণ ও বড় প্রোজেক্ট আর্কিটেকচার',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    tier: 'ফাস্ট',
    desc: 'দৈনন্দিন কোডিং ও মাল্টিমোডাল কাজের জন্য দ্রুত',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash Preview',
    tier: 'প্রিভিউ',
    desc: 'দ্রুত এজেন্টিক কোডিং ফলব্যাক',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    tier: 'লাইট',
    desc: 'উচ্চ গতি ও কম খরচের নির্ভরযোগ্য ফলব্যাক',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    tier: 'লাইট',
    desc: 'হালকা ও দ্রুত রেসপন্স ফলব্যাক',
    defaultEnabled: true,
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    tier: 'লেগ্যাসি',
    desc: 'পুরোনো কী-এর জন্য অতিরিক্ত বাজেট ফলব্যাক',
    defaultEnabled: false,
  },
];

export const LIVE_MODELS = [
  {
    id: 'gemini-live-1',
    label: 'Gemini Live 1',
    tier: 'প্রস্তাবিত',
    desc: 'সবচেয়ে স্থিতিশীল রিয়েল-টাইম বাংলা ভয়েস কল মডেল',
    defaultEnabled: true,
  },
  {
    id: 'gemini-4-live',
    label: 'Gemini 4 Live',
    tier: 'জেন-৪',
    desc: 'Gemini 4 রিয়েল-টাইম অডিও-টু-অডিও WebSocket মডেল',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3.8-live',
    label: 'Gemini 3.8 Live',
    tier: 'স্টেবল',
    desc: 'কম লেটেন্সি লাইভ ভয়েস ফলব্যাক',
    defaultEnabled: true,
  },
  {
    id: 'gemini-3.8-live-extended-thinking',
    label: 'Gemini 3.8 Live Thinking',
    tier: 'রিজনিং',
    desc: 'ব্যাকগ্রাউন্ড রিজনিংসহ লাইভ ভয়েস কল',
    defaultEnabled: false,
  },
  {
    id: 'gemini-3.1-flash-live-preview',
    label: 'Gemini 3.1 Flash Live',
    tier: 'লেগ্যাসি',
    desc: 'পূর্ববর্তী প্রিভিউ লাইভ ভয়েস ফলব্যাক',
    defaultEnabled: true,
  },
  {
    id: 'gemini-2.5-flash-native-audio-preview-12-2025',
    label: 'Gemini 2.5 Native Audio',
    tier: 'লেগ্যাসি',
    desc: 'সাব-সেকেন্ড নেটিভ অডিও ফলব্যাক',
    defaultEnabled: false,
  },
];

export const SPECIALIZED_MODELS = {
  tts: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
  image: ['gemini-nano-banana-3', 'gemini-nano-banana-2.1', 'gemini-3.1-flash-image'],
};

export function getDefaultCodingChain() {
  return CODING_MODELS.filter((m) => m.defaultEnabled).map((m) => m.id);
}

export function getDefaultLiveChain() {
  return LIVE_MODELS.filter((m) => m.defaultEnabled).map((m) => m.id);
}

export function buildOrderedChain(primary, enabledList, catalog) {
  const validIds = new Set(catalog.map((m) => m.id));
  const result = [];
  if (primary && validIds.has(primary)) result.push(primary);
  const source = Array.isArray(enabledList) && enabledList.length > 0
    ? enabledList
    : catalog.filter((m) => m.defaultEnabled).map((m) => m.id);
  for (const id of source) {
    if (validIds.has(id) && !result.includes(id)) result.push(id);
  }
  // Always ensure at least one fallback model remains
  for (const m of catalog) {
    if (!result.includes(m.id)) result.push(m.id);
  }
  return result;
}
