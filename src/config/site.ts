// Every fact about the organisation that may change lives here. Edit this file, then build again.

export interface Account { kind: 'easypaisa' | 'jazzcash' | 'bank'; number: string; name: string }
export interface Site {
  live: { site: string; api: string };
  phone: string; whatsapp: string; email: string; tiktok: string; facebook: string;
  registration: { office: string; number: string };
  donations: { enabled: boolean; accounts: Account[] };
}

export const site: Site = {
  // The two addresses of the finished website. `npm run build:live` needs both. Neither is secret.
  live: {
    site: '', // for example https://syc-website.pages.dev
    api: '', // for example https://abcdefgh.supabase.co/functions/v1/api
  },

  phone: '03355101217',
  whatsapp: '03355101217',
  email: 'info.syc.pakistan@gmail.com',
  tiktok: 'https://www.tiktok.com/@sustainable.youth',
  facebook: '', // The full page link. Left out of the site while empty.

  registration: { office: '', number: '' },

  donations: {
    // While the registration above is empty, the donation page says so. Set to false to hide the accounts.
    enabled: true,
    accounts: [
      { kind: 'easypaisa', number: '03355101217', name: 'Ijazullah' },
      { kind: 'jazzcash', number: '03487843419', name: 'Ijaz Ullah' },
    ],
  },
};

/** Problems that must stop a build. */
export function checkSite(s: Site): string[] {
  const problems: string[] = [];
  if (s.donations.enabled) {
    if (!s.donations.accounts.length) problems.push('Donations are on but there is no account.');
    for (const a of s.donations.accounts) {
      if (!a.name) problems.push(`Donations are on but the ${a.kind} account name is empty.`);
      if (!a.number) problems.push(`Donations are on but the ${a.kind} number is empty.`);
    }
  }
  return problems;
}

/** Accepts the project address as Supabase shows it, or the full API address. */
export function apiAddress(value: string): string {
  const found = /^(?:https:\/\/)?([a-z0-9]+\.supabase\.co)(?:\/.*)?$/i.exec(value.trim());
  if (!found) throw new Error('PUBLIC_API_URL must be the Supabase project address, like https://abcdefgh.supabase.co');
  return `https://${found[1]!.toLowerCase()}/functions/v1/api`;
}

export function checkLive(live: Site['live']): string[] {
  const problems: string[] = [];
  if (!/^https:\/\/[^/]+\.[^/]+$/.test(live.site)) problems.push('live.site must be the website address, starting with https:// and without a final slash.');
  if (!/^https:\/\/[^/]+\/functions\/v1\/api$/.test(live.api)) problems.push('live.api must look like https://YOUR-PROJECT.supabase.co/functions/v1/api');
  return problems;
}

/** 03355101217 -> +923355101217 */
export const international = (n: string) => `+92${n.replace(/^0/, '')}`;
/** 03355101217 -> 0335 5101217 */
export const readable = (n: string) => `${n.slice(0, 4)} ${n.slice(4)}`;
export const whatsappLink = (text = '') =>
  `https://wa.me/${international(site.whatsapp).slice(1)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
