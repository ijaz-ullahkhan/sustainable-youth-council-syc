import { en, type Dict } from './en.ts';
import { ur } from './ur.ts';

export type Lang = 'ur' | 'en';
export const langs: Lang[] = ['ur', 'en'];
export const dict: Record<Lang, Dict> = { en, ur };
export const langPaths = () => langs.map((lang) => ({ params: { lang } }));
