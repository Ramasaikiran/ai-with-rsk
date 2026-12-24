// BLACK BOX on the shipped files.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const f=n=>fs.readFileSync(new URL('../'+n,import.meta.url),'utf8');
test('robots.txt: allows pages, blocks api, lists sitemap, welcomes AI crawlers',()=>{
  const r=f('robots.txt');assert.match(r,/Disallow: \/api\//);assert.match(r,/Sitemap: https:\/\/.+\/sitemap\.xml/);
  for(const b of ['GPTBot','ClaudeBot','PerplexityBot','Google-Extended'])assert.match(r,new RegExp('User-agent: '+b));
  assert.doesNotMatch(r,/Disallow: \/\s*$/m);
});
test('sitemap.xml is well formed with one URL',()=>{
  const s=f('sitemap.xml');assert.match(s,/^<\?xml/);assert.equal((s.match(/<url>/g)||[]).length,1);assert.equal((s.match(/<\/url>/g)||[]).length,1);assert.match(s,/<loc>https:\/\/.+<\/loc>/);
});
test('llms.txt follows the format and matches the offer',()=>{
  const l=f('llms.txt');assert.match(l,/^# ShipLab/);assert.match(l,/^> /m);assert.match(l,/No autopay/);assert.match(l,/₹149/);assert.doesNotMatch(l,/Razorpay|auto-renew/i);
});
test('no secrets reach the browser',()=>{
  for(const n of ['index.html','integrations.js'])assert.doesNotMatch(f(n),/SERVICE_KEY|DODO_PAYMENTS_API_KEY|WEBHOOK_SECRET|bearerToken/);
});
test('config is consistent',()=>{
  const e=f('.env.example');for(const k of ['DODO_PAYMENTS_API_KEY','DODO_PRODUCT_ID','DODO_WEBHOOK_SECRET','SITE_URL','SUPABASE_SERVICE_KEY'])assert.match(e,new RegExp(k));
  const p=JSON.parse(f('package.json'));assert.ok(p.dependencies.dodopayments&&!p.dependencies.razorpay);
  assert.doesNotMatch(f('supabase.sql'),/razorpay/i);
});
