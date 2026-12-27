# ShipLab setup
1. Supabase: run supabase.sql. Then in Auth > URL Configuration set Site URL to your live domain and add https://YOURDOMAIN/** to Redirect URLs.
   In Auth > Email Templates > Confirm signup, set the link to:
   `<a href="{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=email">Confirm your email</a>`
   Then run supabase-v2.sql (required before deploying this code).
   In Auth > Email Templates > Reset password, set the link to:
   `<a href="{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=recovery">Reset password</a>`
2. Dodo Payments: create a one-time payment product at 149 (INR if your account supports it, otherwise set the price in the dashboard). Copy the product id.
3. Dodo webhook: add https://YOURDOMAIN/api/dodo-webhook and subscribe to the payment.succeeded event. Copy the signing secret.
4. Fill the two values at the top of integrations.js.
5. Vercel: import this folder. Add the variables from .env.example. Use DODO_ENV=live_mode for real payments.
6. Replace YOURDOMAIN in index.html, robots.txt, sitemap.xml, llms.txt.
7. Sign up on the site, then run the admin SQL at the bottom of supabase.sql.
8. Add sessions and Meet links from the Admin panel. Members never read session_links. They get a link only through join_session.
Check endpoint and field names against docs.dodopayments.com before going live.
No autopay: each payment adds 30 days to the member's access. Renewing early stacks on top of the days left.
Analytics: the page pushes events (cta_hero, cta_pricing, cta_sticky, cta_header, cta_sprint, cta_curriculum, cta_footer, cta_resume, login) to window.dataLayer and to Plausible if loaded. Add your GTM or Plausible snippet to index.html to see them.

## Tests
cd tests && npm install && npm test
- unit.test.js: page logic (link window, attendance rule, team scoring, matching, A/B bucketing)
- api.test.js: checkout and webhook handlers with a fake Dodo and in-memory database
- sql.test.js: supabase.sql on a real Postgres engine (access rules, row-level security)
- e2e.test.js: the page driven through buttons and inputs
- static.test.js: robots.txt, sitemap.xml, llms.txt, secrets, config
A/B test: add ?ab=A or ?ab=B to the URL to force a variant. Events carry the variant.

Set COMMUNITY_URL in index.html to your group invite link.

In Supabase Auth password settings, require 8+ characters with upper case and symbols.
Admin panel: https://ai-with-rsk.vercel.app/#admin (needs role='admin').
