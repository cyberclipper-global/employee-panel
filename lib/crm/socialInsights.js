// Facebook Page + Instagram insights for one connected account.
// Meta retires individual metrics from time to time, so every metric is
// requested on its own: a retired metric shows as "not available" instead of
// breaking the whole page.
import { refs } from './firestore';
import { notFound, badRequest } from './errors';
import { openSecret } from '../auth/secrets';
import { graph } from './social';

export const PAGE_METRICS = [
  { key: 'page_impressions_unique', label: 'Reach', hint: 'People who saw any content from the Page' },
  { key: 'page_post_engagements', label: 'Post engagement', hint: 'Reactions, comments, shares and clicks on posts' },
  { key: 'page_views_total', label: 'Page views' },
  { key: 'page_daily_follows_unique', label: 'New follows' },
  { key: 'page_daily_unfollows_unique', label: 'Unfollows' },
  { key: 'page_video_views', label: 'Video views' },
  { key: 'page_actions_post_reactions_total', label: 'Reactions', sumObject: true },
];

// Instagram metrics reported as one total for the period.
export const IG_TOTAL_METRICS = [
  { key: 'reach', label: 'Reach' },
  { key: 'views', label: 'Views' },
  { key: 'profile_views', label: 'Profile views' },
  { key: 'accounts_engaged', label: 'Accounts engaged' },
  { key: 'total_interactions', label: 'Interactions' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'shares', label: 'Shares' },
  { key: 'saves', label: 'Saves' },
  { key: 'follows_and_unfollows', label: 'Follows' },
];

const DAY = 24 * 3600;
export const PERIODS = [7, 28, 90];

function range(days) {
  const until = Math.floor(Date.now() / 1000);
  return { since: until - days * DAY, until };
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const valueOf = (v, sumObject) => (sumObject && v && typeof v === 'object' ? Object.values(v).reduce((a, b) => a + num(b), 0) : num(v));

// Graph limits period=day ranges to ~93 days per call; we never ask for more.
async function pageMetric(pageId, token, m, { since, until }) {
  try {
    const r = await graph('GET', `${pageId}/insights`, { access_token: token, metric: m.key, period: 'day', since, until });
    const values = r.data?.[0]?.values || [];
    const series = values.map((v) => ({ date: String(v.end_time || '').slice(0, 10), value: valueOf(v.value, m.sumObject) }));
    return { key: m.key, label: m.label, hint: m.hint || null, total: series.reduce((a, p) => a + p.value, 0), series };
  } catch (err) {
    return { key: m.key, label: m.label, hint: m.hint || null, unavailable: true, reason: err.message };
  }
}

async function igTotal(igId, token, m, { since, until }) {
  try {
    const r = await graph('GET', `${igId}/insights`, { access_token: token, metric: m.key, period: 'day', metric_type: 'total_value', since, until });
    const d = r.data?.[0];
    return { key: m.key, label: m.label, total: num(d?.total_value?.value ?? d?.values?.reduce?.((a, v) => a + num(v.value), 0)) };
  } catch (err) {
    return { key: m.key, label: m.label, unavailable: true, reason: err.message };
  }
}

// Instagram only returns follower_count for the last 30 days.
async function igFollowerSeries(igId, token, days) {
  try {
    const span = Math.min(days, 30);
    const { since, until } = range(span);
    const r = await graph('GET', `${igId}/insights`, { access_token: token, metric: 'follower_count', period: 'day', since, until });
    const series = (r.data?.[0]?.values || []).map((v) => ({ date: String(v.end_time || '').slice(0, 10), value: num(v.value) }));
    return { key: 'follower_count', label: 'New followers per day', total: series.reduce((a, p) => a + p.value, 0), series, days: span };
  } catch (err) {
    return { key: 'follower_count', label: 'New followers per day', unavailable: true, reason: err.message };
  }
}

const safe = (p) => p.catch((err) => ({ __error: err.message }));

export async function getInsights(companyId, accountId, { days = 28 } = {}) {
  const period = PERIODS.includes(Number(days)) ? Number(days) : 28;
  const snap = await refs.company(companyId).collection('crmSocialAccounts').doc(String(accountId || '').slice(0, 64)).get();
  if (!snap.exists) throw notFound('Account not found');
  const acct = snap.data();
  if (!acct.tokenEnc) throw badRequest('This account has no token; add it again');
  const token = openSecret(acct.tokenEnc);
  const span = range(period);
  const ig = acct.instagram?.id || null;

  const [page, pageMetrics, pagePosts, igProfile, igMetrics, igFollowers, igMedia] = await Promise.all([
    safe(graph('GET', acct.pageId, { access_token: token, fields: 'name,fan_count,followers_count,link,picture{url}' })),
    Promise.all(PAGE_METRICS.map((m) => pageMetric(acct.pageId, token, m, span))),
    safe(graph('GET', `${acct.pageId}/posts`, {
      access_token: token, limit: 12,
      fields: 'id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)',
    })),
    ig ? safe(graph('GET', ig, { access_token: token, fields: 'username,name,followers_count,follows_count,media_count,profile_picture_url' })) : null,
    ig ? Promise.all(IG_TOTAL_METRICS.map((m) => igTotal(ig, token, m, span))) : null,
    ig ? igFollowerSeries(ig, token, period) : null,
    ig ? safe(graph('GET', `${ig}/media`, { access_token: token, limit: 12, fields: 'id,caption,media_type,media_product_type,timestamp,permalink,thumbnail_url,media_url,like_count,comments_count' })) : null,
  ]);

  const posts = Array.isArray(pagePosts?.data) ? pagePosts.data.map((p) => ({
    id: p.id,
    message: String(p.message || '').slice(0, 300),
    createdAt: p.created_time || null,
    url: p.permalink_url || null,
    image: p.full_picture || null,
    reactions: num(p.reactions?.summary?.total_count),
    comments: num(p.comments?.summary?.total_count),
    shares: num(p.shares?.count),
  })) : [];
  const media = Array.isArray(igMedia?.data) ? igMedia.data.map((m) => ({
    id: m.id,
    caption: String(m.caption || '').slice(0, 300),
    type: m.media_product_type === 'REELS' ? 'Reel' : m.media_product_type === 'STORY' ? 'Story' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carousel' : m.media_type === 'VIDEO' ? 'Video' : 'Post',
    createdAt: m.timestamp || null,
    url: m.permalink || null,
    image: m.thumbnail_url || (m.media_type === 'IMAGE' || m.media_type === 'CAROUSEL_ALBUM' ? m.media_url : null) || null,
    likes: num(m.like_count),
    comments: num(m.comments_count),
  })) : [];

  return {
    period,
    since: new Date(span.since * 1000).toISOString(),
    until: new Date(span.until * 1000).toISOString(),
    facebook: {
      name: page?.name || acct.name,
      link: page?.link || null,
      picture: page?.picture?.data?.url || acct.picture || null,
      followers: page && !page.__error ? num(page.followers_count) : null,
      likes: page && !page.__error ? num(page.fan_count) : null,
      error: page?.__error || null,
      metrics: pageMetrics,
      posts,
      postsError: pagePosts?.__error || null,
    },
    instagram: ig ? {
      username: igProfile?.username || acct.instagram.username,
      picture: igProfile?.profile_picture_url || null,
      followers: igProfile && !igProfile.__error ? num(igProfile.followers_count) : null,
      following: igProfile && !igProfile.__error ? num(igProfile.follows_count) : null,
      posts: igProfile && !igProfile.__error ? num(igProfile.media_count) : null,
      error: igProfile?.__error || null,
      metrics: igMetrics,
      followerSeries: igFollowers,
      media,
      mediaError: igMedia?.__error || null,
    } : null,
  };
}
