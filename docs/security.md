# Security model

The browser talks to Supabase with the **publishable key** (the anon role). Anyone can read that key
from the page, so **Row Level Security is the only thing protecting the data**. The **secret key**
(service role, bypasses RLS) exists only in `.env.local` and Netlify's environment variables. It has
no `VITE_` prefix, so Vite can never bundle it, and Supabase refuses it from a browser anyway.

## Who may do what from the browser

| Table | Signed-in user can | Nobody (from the client) can |
|---|---|---|
| `profiles` | read own; change own `display_name` and `reminders` | read others; change `kind` or `quiet_key` |
| `plants` | read, add, edit, archive own, including `public_name` and `grower` | read others' plants; delete; set `owner_id`, `sold_at`, `tag_code`, `since`, `created_at` |
| `checks` | read checks **they wrote**; log on a live plant they own; delete own (undo) while they still own the plant | edit a check; set `owner_id` or `checked_at` |
| `calendar_tokens` | see own token's dates; rotate via `rotate_calendar_token()` | read hashes; insert or edit |
| `claim_tokens` | see the state of cards they made; `give_plant()`, `keep_plant()` | read hashes; claim |
| `transfers`, `tag_words`, `code_sends`, `waiting`, `devices`, `email_sends` | nothing | anything |

Logged out (anon): no table and no function in `public` at all.

Defence in depth: table privileges are revoked from `anon` and `authenticated` and granted back
column by column. A missing or mistaken policy still can't expose or change a column that isn't
granted.

**Stage 2 (circles)** adds new permissive `select` policies, e.g. "members of a circle I'm in can
read its plants". Permissive policies are OR'd with these, so no table or existing policy changes.

## What other people see

A plant has two sets of words. `public_name`, `grower` and the kind of plant are written for others.
`name`, `room` and `notes` are the owner's, and never leave the account, not even to the next owner.

The next owner also gets the days the plant was checked, as noon of that day (`day_only()`): the hour would say when
somebody is up. `tag_words` remembers whose words are on a tag, in a table the next owner can't read.

- **Tag** (`/t/<8 characters>`, printed on the pot, permanent): anyone who scans it gets the public words
  and the care facts. Not who has the plant, not when it was checked. The code is not a secret.
- **Card** (`/#/c/<32 hex>`): whoever holds it can take the plant. 128 random bits, works at once, once, for 90
  days; making a new one switches off the old one. Only its SHA-256 is stored, and the token sits after
  the `#`, so it never reaches a server log or a link preview.

## Taking a plant, and signing in

There is no open sign-up. An account starts with a working card, or in the Supabase dashboard.

1. `card/look` says what the card may show. Only a card that could be used right now shows the plant.
2. `card/code` emails a code, and only for a working card. A new address gets an invited account, an existing one
   gets a sign-in code. `account/code` does the same for people without a card, and answers in the same words after
   the same wait: an account or not, sent or not, slow or not.
3. `card/take` reads who is asking from their verified session, never from the request, and calls
   `claim_plant()`: one transaction with row locks that moves the plant, clears the last owner's words,
   burns the card and counts the hand-over. Pressing twice gives the same person the same plant.

**A code, not a link.** Links opened inside a mail app sign that app's browser in, not yours, and some mail
filters open links before the person does, which uses them up. A code can only be typed by whoever reads it.

**How often** (`code_slot()`): 40 seconds between codes, 5 an hour and 10 a day per address, 10 a day per card, 30 a day
for all of one person's cards, and nothing past 95 emails a day, which everybody hears in the same words. An account
marked `kind = 'organization'` has no limit of its own, because an event gives dozens of plants away in an afternoon.
On top of that, 120 requests a minute per internet address on the card and account functions. Supabase limits wrong
guesses itself.

**Staying signed in.** Safari deletes what a site saved after seven days without a visit, and many plants wait
longer. So the server also sets `__Host-tend` (HttpOnly, Secure, SameSite=Strict, one year), and `devices` holds its
hash. A browser that lost its session trades it for a new one. Signing out deletes the row, and "Sign out everywhere" in Settings deletes them all. Ten browsers per person. Somebody
who used a card in the camera app's own browser finds a way to sign in on the "used" page and on the tag.

## Leaving

`erase_account()` deletes the person's plants, checks, notes, cards and calendar link, then the sign-in itself goes,
and the profile, devices and send log with it. A plant they gave away keeps the dates it was checked, with no
owner or note, and the grower's name goes if this person wrote it. The name on the tag stays: it's what the plant is
called now. A hand-over stays as a date with nobody in it, because "how many plants found a home"
is the one number the event needs. If the second step fails, pressing the button again finishes it.

The hourly job (`sweep()`) deletes addresses that asked for a code and never used it after a week, hashes of addresses
after a day, addresses waiting to hear when they can join once they have joined or after 240 days, browsers not seen for a year, and the list of reminder days after 60 days.

What the privacy page promises is in `src/ui/pages.js` (`privacyPage`). **If you change what is stored or who sees
it, change that page and its date in `src/about.js` too.**

## Email

Everything goes out through Resend from the Functions, so Supabase's own sender (2 emails an hour) isn't used.
Reminders carry an unsubscribe link that works without signing in. Tend writes the morning a plant is due, three days
later, then weekly for three weeks, then not again until it's checked (`worthWriting()` in `src/digest.js`). Free plan:
100 emails a day. Reminders stop at 60 so people can still sign in; who misses one gets it the next morning.

## Tests

- `npm test`: status rules, plus RLS against the real migrations in an in-process Postgres
  (`tests/db`). Includes a scan of every column the signed-in role can read, so a future table or
  view that leaks a previous owner's id or notes fails the build.
- `tests/functions.test.js`: the Functions with the real migrations behind them (`tests/stack`): new and
  existing people, used, called-back and made-up cards, email failures, half-finished deletions.
- `npm run test:e2e`: the built app, the Functions and the database rules together, played in Chrome by three
  people with a browser each. Needs no live project.
- `npm run test:api`: the same guarantees through the live project's REST, RPC, GraphQL and Auth
  endpoints, plus "sign-ups are off" and "admin invites still work". Uses throwaway `example.com`
  users and deletes them afterwards.
