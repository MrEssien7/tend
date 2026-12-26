# Putting tags, cards and accounts live

In this order. The version that is live now keeps working on the changed database (tried), so the database goes first
and nobody notices the minutes in between.

1. **The privacy page.** The address is in `CONTACT` in `src/about.js`. The date in `CHANGED` becomes launch day.
2. **Email.** In Resend: verify the domain `mail.edimaessien.dev`, make a key that may only send. In Netlify:
   `RESEND_API_KEY`, marked secret, for Functions. Without it everything else works, but nobody new can join and no
   reminders go out.
3. **Database.** Apply `supabase/migrations/20261226010000_way_in.sql`. In the dashboard, Authentication: sign-ups stay
   off, the email code stays 8 numbers (`DIGITS` in `netlify/functions/account.mjs` must match).
4. **Check the database.** `npm run test:api` with the live keys in `.env.local`. It makes throwaway accounts at
   example.com, sends no email, and deletes what it made.
5. **App.** Push `main`. Netlify builds it.
6. **Look, with two phones.** Make a tag and scan it signed out. Make a card, scan it with the other phone, and type the
   code from a real inbox: Gmail, Outlook and the university's. Try the unsubscribe link. Delete that account.
   Print one tag and one card, and scan them off the paper. Open `/try` signed out.

When there's a date: the people in `waiting` get one email, with Edima's name, what it's about and how to write
back, at most 60 a day on the free plan. Delete each address once its email is out. The privacy page promises that.

Before the event: mark the account that gives the plants away, `update profiles set kind = 'organization' where id = …`,
or it stops at 30 codes a day. More than about 90 new people in one day needs a paid Resend plan for that month.

Going back: put the previous deploy live again in Netlify. The database can stay as it is.
