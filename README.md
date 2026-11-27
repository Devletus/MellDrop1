# MELLDROP

MELLDROP is a Telegram Mini App for opening one free collectible gift each day. Players collect teddy bears, crimson roses, and golden gifts, and get a bonus drop when an invited friend opens their first daily gift. Gifts are digital collectibles with no purchase or cash value.

Version 1.1 adds a gift-reel opening animation while preserving the existing daily and referral drop flow. The mobile-first frontend uses HTML, CSS, and JavaScript. A Netlify Server handles game requests, and Drizzle stores player accounts, claims, and referrals in Netlify Database (Postgres). The daily drop resets at midnight UTC.

## Running locally

Use Node.js 24 and the Netlify CLI. From a checkout linked to a Netlify site with Netlify Database, run `npm install` and then `netlify dev --port 8889`. Open the local URL in a browser to try the guest experience. Guest collections and referral links work in the browser and stay separate from Telegram accounts. Apply the supplied migration to the linked development database before exercising the API; Netlify applies committed migrations on deploy.

## Telegram launch

Register the deployed HTTPS URL as the bot's **Main Mini App** in BotFather. MELLDROP uses the bot's public username and numeric bot ID for referral links and Telegram-signed launch verification. No bot token is needed. Open the app from the bot's profile or a Mini App link to use the Telegram account instead of a browser guest account.

To check a referral, share a link from the Friends tab with a Telegram user who has never opened MELLDROP. After that user opens their first daily gift, the inviter's Friends tab shows the completed referral and their Drop Zone shows one bonus drop.
