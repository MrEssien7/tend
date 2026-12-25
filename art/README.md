# The plants

Every plant in Tend is modelled and rendered from the scripts in this folder. No photos, no bought models, no stock,
so there is nothing to license.

- `species.py` builds each plant. `lib.py` has the leaves, pots, soil, lights and camera it's made from.
- `make.py` renders one: `python make.py pothos out.png --light studio`. `cutdry_pothos` and `cutmoist_pothos` are the
  same plant with its pot cut open.
- `hand.py` renders the finger and the wooden stick you feel the soil with.
- `draw.sh` renders all of them, then `pack.py` trims them, saves three sizes and writes `src/plants/sizes.json`,
  which says how big each picture is and where the foot of its pot sits.

## Adding a plant

1. Add a function to `species.py` and an entry to the `POTS` and `CUT` tables in `make.py`. Look at it small first:
   `--w 360 --h 450 --s 12` takes a few seconds.
2. Add it to `KINDS` in `pack.py` and to `draw.sh`, then render and pack.
3. In the app, add it to `STANDS` in `src/ui/pictures.js` (how large it stands) and `KINDS` in `src/look.js` (which
   words mean this plant). If it wants the whole pot dry before water, add those words to `THIRSTLESS` too, and to the
   list in `make.py` that draws dry soil all the way down.
