import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site-config';

/**
 * Explicit allow-list for indexable hubs (Google uses longest match vs disallow).
 * Cloudflare may prepend AI-bot blocks; these lines keep Search crawlers unambiguous.
 */
const PUBLIC_ALLOW = [
  '/',
  '/news/',
  '/league-tables',
  '/live-scores',
  '/matches/',
  '/tipsters/',
  '/marketplace',
  '/leaderboard',
  '/resources/',
  '/guides/',
  '/coupons/',
  '/buy-football-tips',
  '/football-tips-ghana',
  '/football-predictions-today',
  '/ghana-premier-league-predictions',
  '/btts-predictions',
  '/over-2-5-goals-predictions',
  '/track-record',
  '/guides/ghana-free-tips-vs-protected',
  '/how-it-works',
  '/learn',
  '/about',
  '/contact',
  '/support',
  '/rollover',
  '/acca-generator',
  '/coupons/archive',
  '/llms.txt',
  '/agent-brief.md',
  '/feed.xml',
  '/news-sitemap.xml',
];

const PRIVATE_PATHS = [
  '/admin/',
  '/fr/admin/',
  '/dashboard',
  '/fr/dashboard',
  '/dashboard/sell',
  '/fr/dashboard/sell',
  '/profile',
  '/fr/profile',
  '/wallet',
  '/fr/wallet',
  '/my-picks',
  '/fr/my-picks',
  '/my-purchases',
  '/fr/my-purchases',
  '/notifications',
  '/fr/notifications',
  '/create-pick',
  '/fr/create-pick',
  '/earnings',
  '/fr/earnings',
  '/subscriptions/checkout',
  '/fr/subscriptions/checkout',
  '/forgot-password',
  '/fr/forgot-password',
  '/verify-email',
  '/fr/verify-email',
  '/api-proxy/',
];

export default function robots(): MetadataRoute.Robots {
  const crawlRule = {
    allow: PUBLIC_ALLOW,
    disallow: PRIVATE_PATHS,
  };

  /** AI search / answer engines that cite the live web (not training scrapers). */
  const aiSearchAgents = [
    'OAI-SearchBot',
    'ChatGPT-User',
    'PerplexityBot',
    'ClaudeBot',
    'Claude-User',
    'Applebot-Extended',
  ];

  return {
    rules: [
      { userAgent: 'Googlebot', ...crawlRule },
      { userAgent: 'Googlebot-Image', ...crawlRule },
      ...aiSearchAgents.map((userAgent) => ({ userAgent, ...crawlRule })),
      { userAgent: '*', ...crawlRule },
    ],
    sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/news-sitemap.xml`],
    host: SITE_URL,
  };
}
