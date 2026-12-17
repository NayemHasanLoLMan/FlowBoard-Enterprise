import { useCallback, useEffect, useState } from 'react';

export type Locale = 'en' | 'bn';

const LOCALE_KEY = 'flowboard_locale_v1';
const LOCALE_EVENT = 'flowboard:locale-change';

const MESSAGES = {
  en: {
    workspace: 'Workspace',
    today: 'Today',
    portfolio: 'Portfolio',
    calendar: 'Calendar',
    myWork: 'My work & time',
    teamAccess: 'Team & access',
    securityApi: 'Security & API',
    platformAdmin: 'Platform Admin',
    projects: 'Projects',
    light: 'Light',
    dark: 'Dark',
    signOut: 'Sign out',
    newTask: 'New task',
    searchPlaceholder: 'Search tasks, specs, docs...',
    comfortable: 'Comfortable',
    compact: 'Compact',
    overview: 'Overview',
    requirements: 'Requirements',
    sprints: 'Sprints',
    board: 'Board',
    timeline: 'Timeline',
    releases: 'Releases',
    reports: 'Reports',
    issues: 'RAID & issues',
    repo: 'Repository',
    docs: 'Pages & files',
    meetings: 'Meetings',
    people: 'People',
    budget: 'Budget',
    automation: 'Automation',
  },
  bn: {
    workspace: 'ওয়ার্কস্পেস',
    today: 'আজকের কাজ',
    portfolio: 'পোর্টফোলিও',
    calendar: 'ক্যালেন্ডার',
    myWork: 'আমার কাজ ও সময়',
    teamAccess: 'টিম ও অ্যাক্সেস',
    securityApi: 'নিরাপত্তা ও এপিআই',
    platformAdmin: 'প্ল্যাটফর্ম অ্যাডমিন',
    projects: 'প্রজেক্টসমূহ',
    light: 'লাইট',
    dark: 'ডার্ক',
    signOut: 'লগ আউট',
    newTask: 'নতুন টাস্ক',
    searchPlaceholder: 'টাস্ক, স্পেক, ডক খুঁজুন...',
    comfortable: 'স্বাভাবিক',
    compact: 'সংক্ষিপ্ত',
    overview: 'সারসংক্ষেপ',
    requirements: 'রিকোয়ারমেন্টস',
    sprints: 'স্প্রিন্ট',
    board: 'বোর্ড',
    timeline: 'টাইমলাইন',
    releases: 'রিলিজ',
    reports: 'রিপোর্ট',
    issues: 'ঝুঁকি ও ইস্যু',
    repo: 'রিপোজিটরি',
    docs: 'ডক ও ফাইল',
    meetings: 'মিটিং',
    people: 'সদস্য',
    budget: 'বাজেট',
    automation: 'অটোমেশন',
  },
} as const;

export type I18nKey = keyof typeof MESSAGES.en;

export function getStoredLocale(): Locale {
  try {
    return localStorage.getItem(LOCALE_KEY) === 'bn' ? 'bn' : 'en';
  } catch {
    return 'en';
  }
}

export function setStoredLocale(next: Locale): void {
  try {
    localStorage.setItem(LOCALE_KEY, next);
  } catch {
    // ignore storage errors
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOCALE_EVENT, { detail: next }));
  }
}

export function translate(locale: Locale, key: I18nKey): string {
  return MESSAGES[locale][key] || MESSAGES.en[key];
}

export function useLocale(): { locale: Locale; setLocale: (l: Locale) => void; t: (k: I18nKey) => string } {
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());

  useEffect(() => {
    const handler = (ev: Event) => {
      const next = (ev as CustomEvent<Locale>).detail;
      if (next === 'en' || next === 'bn') setLocaleState(next);
    };
    window.addEventListener(LOCALE_EVENT, handler);
    return () => window.removeEventListener(LOCALE_EVENT, handler);
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setStoredLocale(next);
    setLocaleState(next);
  }, []);

  const t = useCallback((key: I18nKey) => translate(locale, key), [locale]);

  return { locale, setLocale, t };
}
