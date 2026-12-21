// Reads the Medium RSS feed and keeps articles.json up to date.
// The feed only lists the newest 10 posts, so older entries already in
// articles.json are kept, never removed.
import { readFile, writeFile } from 'node:fs/promises';

const FEED = 'https://medium.com/feed/@basharraed';
const OUT = 'articles.json';

const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
const strip = s => decode(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml, t) => (xml.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1] || '';

function parse(item) {
  const link = decode(tag(item, 'link')).split('?')[0];
  const id = (link.match(/-([0-9a-f]{10,16})$/) || [])[1] || link;
  const html = decode(tag(item, 'content:encoded'));
  const firstHeading = (html.match(/^\s*<h4>([\s\S]*?)<\/h4>/) || [])[1];
  const firstPara = (html.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '';
  let subtitle = strip(firstHeading || firstPara);
  if (subtitle.length > 200) subtitle = subtitle.slice(0, 197).replace(/\s+\S*$/, '') + '…';
  const words = strip(html).split(' ').length;
  return {
    id,
    title: strip(tag(item, 'title')),
    subtitle,
    url: link,
    date: new Date(tag(item, 'pubDate')).toISOString(),
    image: (html.match(/<img[^>]*src="([^"]+)"/) || [])[1] || '',
    tags: [...item.matchAll(/<category><!\[CDATA\[(.*?)\]\]><\/category>/g)].map(m => m[1]),
    readMin: Math.max(1, Math.round(words / 230)),
  };
}

const res = await fetch(FEED, { headers: { 'User-Agent': 'medium-sync (github action)' } });
if (!res.ok) throw new Error(`Feed request failed: ${res.status}`);
const xml = await res.text();
const fresh = xml.split('<item>').slice(1).map(parse)
  // keep only real Medium post links and https images
  .filter(a => /^https:\/\/([a-z0-9-]+\.)*medium\.com\//i.test(a.url))
  .map(a => ({ ...a, image: /^https:\/\//i.test(a.image) ? a.image : '' }));
if (!fresh.length) throw new Error('Feed had no posts; leaving articles.json alone.');

let old = [];
try { old = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
const byId = new Map(old.map(a => [a.id, a]));
for (const a of fresh) byId.set(a.id, { ...byId.get(a.id), ...a });
const all = [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));

const text = JSON.stringify(all, null, 2) + '\n';
const before = await readFile(OUT, 'utf8').catch(() => '');
if (text === before) console.log(`No change (${all.length} articles).`);
else { await writeFile(OUT, text); console.log(`Updated ${OUT}: ${all.length} articles.`); }
