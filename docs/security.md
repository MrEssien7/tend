# Security model

The browser talks to Supabase with the **publishable key** (the anon role). Anyone can read that key
from the page, so **Row Level Security is the only thing protecting the data**. The **secret key**
(service role, bypasses RLS) exists only in `.env.local` and Netlify's environment variables. It has
no `VITE_` prefix, so Vite can never bundle it, and Supabase refuses it from a browser anyway.

## Rules (Stage 1)

| Table | Signed-in user can | Nobody (from the client) can |
|---|---|---|
| `profiles` | read own; change own `display_name` | read others; change `kind` |
| `plants` | read, add, edit, archive own | read others' plants; delete; set `owner_id`, `sold_at`, `created_at` |
| `checks` | read checks **they wrote**; log on a live plant they own; delete own (undo) while they still own the plant | edit a check; set `owner_id` or `checked_at` |
| `calendar_tokens` | see own token's dates; rotate via `rotate_calendar_token()` | read hashes; insert or edit |
| `claim_tokens` | see state of cards they issued; `create_claim_token()`, `mark_sold()` | read hashes; claim |
| `transfers` | nothing | anything: each row names both owners |

Logged out (anon): no table and no function in `public` at all.

Defence in depth: table privileges are revoked from `anon` and `authenticated` and granted back
column by column. A missing or mistaken policy still can't expose or change a column that isn't
granted.

**Stage 2 (circles)** adds new permissive `select` policies, e.g. "members of a circle I'm in can
read its plants". Permissive policies are OR'd with these, so no table or existing policy changes.

## Plant transfers (schema now, build after Milestone 2)

- **Pot sticker:** the permanent plant link. It opens the check screen for whoever owns the plant
  and never transfers anything.
- **Claim card:** handed over at sale, carrying a one-time token (128-bit, only its SHA-256 is
  stored).
  1. `create_claim_token(plant, days)`: the owner makes a card. It's **inactive** and replaces any
     earlier unused card for that plant.
  2. `mark_sold(plant)`: the card activates, and its expiry clock (`days`, default 90) **starts at
     the sale**, so a card printed early doesn't run down before the plant is sold.
  3. **Sign in, then claim.** The claim page first asks the claim function whether the card can be
     claimed now (`claim_token_claimable`, which doesn't use it up). Only then does it send a
     sign-in or invite link, so the invite path can't be used as an open sign-up. Admin invites
     work with public sign-ups off (verified in the Supabase Auth source and by
     `npm run test:api`).
  4. Signed in, the claimer confirms. The Netlify Function (secret key) takes their user id from
     their verified session, never from the request body, and calls `claim_plant(token, user)`.
     That's one transaction with row locks: it validates the token (exists, active, unused,
     unrevoked, unexpired), checks the plant is still sold by the issuer, reassigns `owner_id`,
     clears `notes` and `room` (both describe the previous home), burns the token and writes a
     `transfers` row. A typo'd email can't send the plant to the wrong account, because nothing
     transfers until the claimer is signed in.
- **History after a sale:** checks stay readable only by whoever wrote them. The new owner sees
  earlier checks only through `previous_checks(plant)`, which returns `checked_at`, `result` and
  `source = 'previous home'`: no notes, no owner ids, nothing else. They **count toward the next
  check date** but **not toward "Watered" or the interval suggestion**, which learn only from the
  new owner's own checks.
- **Event plants** are registered under a dedicated organization account (`profiles.kind =
  'organization'`), not a personal one.
- **Email:** Supabase's built-in sender only delivers to members of the project's team, at 2 emails
  an hour, so it can't invite buyers. A custom SMTP sender must be set up **before any event**.

## Tests

- `npm test`: status rules, plus RLS against the real migrations in an in-process Postgres
  (`tests/db`). Includes a scan of every column the signed-in role can read, so a future table or
  view that leaks a previous owner's id or notes fails the build.
- `npm run test:api`: the same guarantees through the live project's REST, RPC, GraphQL and Auth
  endpoints, plus "sign-ups are off" and "admin invites still work". Uses throwaway `example.com`
  users and deletes them afterwards.
