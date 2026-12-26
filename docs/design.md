# How Tend looks, and why

**The idea:** every plant stands on the day you next feel its soil. Answering moves it to its next day.

A screen is always the same three things: a card where plants stand, one sentence, one button. The week is the home of
it; the month, the shelves and a plant's own page repeat the pattern.

## Rules that decide small questions

1. **Never say a plant is thirsty.** Tend can't know that. It says "feel its soil" and "check", and the person decides.
2. **A plant stands only on its own day.** On a day nobody stands on, the next plant looks in from the right edge, a
   little further in with each day that passes. Never fill an empty day with plants: a plant in the middle of the card
   means "check me today".
3. **Say who's next in words, too.** The pale giant date is decoration; the line above it says the same thing. The
   number of days on a plant's page is not repeated anywhere, so that one uses `--rhythm` and can be read.
4. **Terracotta marks the day you're on, or the thing you chose.** Nothing else gets that colour.
5. **Neither answer is the default,** in words or in the picture. Dry and Moist are the same size and weight, and the
   soil in the cut-open pot is half way between them until you answer.
6. **Dry means it has been watered,** so the question says "water it, then press Dry", and Undo is there from the
   first moment.
7. **Things move from where they were.** Plants travel between days, the marker stretches to the next one, the pot you
   pressed is the pot that opens. Everything settles within about a second, then stays still. With other plants still
   waiting nothing lingers.
8. **Nothing moves on until it's saved.** The water soaks in while the answer is being stored. If that fails, the
   question comes back and says so.
9. **An unknown plant gets the plain leafy drawing,** never a wrong one, and never a look-alike (`src/look.js`). When
   nobody has said what a plant is, the question adds the one warning that could save it.
10. **The second half of a double press never counts.** Nothing new takes a press in its first half second.

11. **A tag is the plant's own words.** It looks the same on a pot, on paper and on a phone: name, water, light, pets,
    who grew it. If a plant can kill a cat or a dog, that line comes first, on both sides of the paper and on the card.
    Anything called a lily gets it, however it's spelled, unless it's a kind we know is harmless. A kind without a
    drawing gets an empty pot, never another plant's leaves.
12. **Nothing covers a code somebody has to scan.** On that page the panel sits below it, not on top.
13. **Someone holding a plant sees the plant before they see a form.** First what it is and when to feel its soil, then
    one button, then an address, then the code.
14. **Ask twice before something that can't be undone,** on the same button, in words that say what goes.

## Where the plant advice comes from

What a tag says about each kind of plant is in `src/care.js`, every line with its source next to it. The table below is
for the rest of the app.

Checked on December 25, 2026. If you change a sentence about water, check it against these first.

| What Tend says | Source |
|---|---|
| Finger to the first knuckle; water if it's dry; until some runs out of the bottom; tip out the saucer; too much water is the main reason potted plants die | [Clemson Extension, watering indoor plants](https://hgic.clemson.edu/factsheet/indoor-plants-watering/) |
| About an inch down | [UConn Extension, watering houseplants](https://soiltesting.cahnr.uconn.edu/watering-houseplants) |
| Snake plants: let the soil dry right out | [Illinois Extension, mother-in-law's tongue](https://extension.illinois.edu/houseplants/mother-law-tongue) |
| Succulents store water and need it less often | Clemson, as above |
| A pot needs a hole; empty the pot around it | [Penn State Extension](https://extension.psu.edu/to-buy-or-not-to-buy-the-gear-your-houseplants-really-need) |
| A wooden stick for depths a finger doesn't reach | [Ask Extension](https://ask.extension.org/kb/faq.php?id=799752), an answer to a question, so weaker than the rest |

Colours, sizes and timing are in `src/styles/tokens.css`: one ground, one ink, one accent, six text sizes. The typeface
is Onest (SIL Open Font License), self-hosted. The plants are drawn in `art/`.

## Looking at it without the database

`npm run demo` runs the same app with made-up plants and a bar for switching situations: one plant, three on one day,
sixteen, none, signed out. `npm run test:ui` plays every flow in it with a real browser.
