# Twittering Machine

A mechanical songbird that listens to the people around it. When someone whistles, sings or plays a tune,
the bird sings it straight back in its own voice and then learns it: blending it with what it already
knows, slowly losing its flexibility over the run of an exhibition until its song crystallises, and
periodically composing a single, ongoing piece from everything it has been taught. Its body is a
watercolour after Paul Klee's [Twittering Machine](https://www.moma.org/collection/works/37347) (1922),
cut into layers that move, flutter and fracture as it attends, learns and sings.

The whole work is one self-contained page, `index.html`, with no build step needed to run it.

## Running it

Open `index.html` in Chrome. Run locally, it works straight from the file; for the cleanest audio
capture, serve the folder instead (`python -m http.server`) and open `http://localhost:8000`.

Click the painting to wake the machine and allow the microphone. Then whistle or sing a short tune and
leave a second of quiet: the bird sings it back, and the notes fly into its gears as it learns.

Browsers only allow the microphone on secure pages, so anywhere other than your own machine the page
must be served over **https**.

## Hosting

**Any static host.** Upload `index.html` and nothing else. GitHub Pages works: in this repository's
Settings → Pages, choose *Deploy from a branch*, `main`, `/ (root)`, and the page appears at
`https://<user>.github.io/twittering-machine/`. Hosts that show your page inside their own frame (some
"instant HTML" services do) block the microphone; use one that serves the page at its own address.

**Netlify, with the API key kept off the page.** The repository also contains a Netlify function,
`netlify/functions/compose.mjs`, which holds the composer's API key on the server. Deploy with the
Netlify CLI (`npx netlify-cli deploy --prod`; drag-and-drop deploys do not run functions), set
`OPENAI_API_KEY` (and optionally `OPENAI_MODEL`, or `PROVIDER=anthropic` with `ANTHROPIC_API_KEY` and
`ANTHROPIC_MODEL`) in the site's environment variables, and set **Use server composer** to *automatic*
in the control panel. The function only accepts the bird's own arrangement requests. Set a monthly
budget on the API project as well, since the function is publicly reachable.

Each browser that runs the page has its own bird: what it learns is stored in that browser
(`localStorage` and IndexedDB). For a gallery that is what you want — the kiosk's bird learns from the
room — but visitors opening the site on their own phones each get a separate, empty bird.

## Controls

On your own computer every control below is available. On a public address they only work when the
address ends in `?admin` (or `#admin`), so visitors get only the painting and the touch to wake it.

| Key / gesture | Action |
|---|---|
| `P` (or `` ` `` / `§`) | open or close the control panel |
| ⚙ button, top right (admin addresses only) | open the panel on a phone |
| five taps in the top-left corner | open the panel on a touch screen |
| `D` | diagnostics on the painting: attention meter, pitch, the notes it last heard |
| `Z` | sleep / wake |
| `F` | fullscreen |
| `Esc` | close the panel |

While asleep the bird stops listening, singing and replaying, its eye closes, and the painting invites
a touch to wake it; it keeps everything it has learned.

## How it works

**Attention.** The microphone is analysed continuously (about every 21 ms). Each moment gets a
*salience* score from how unlike the recent sound of the room it is (the bird habituates to steady
noise over about 12 seconds), how loud it is above the noise floor, and what kind of sound MediaPipe's
YAMNet classifier says it is (whistling, singing and birdsong count for more; hum and traffic for
less). When salience crosses the threshold, the bird starts attending; one second of quiet ends the
passage. Its own voice is recognised by pitch and ignored, and anything heard over its own replays is
treated as itself.

**Finding the melody.** Pitch is tracked with YIN, falling back to a harmonic-product-spectrum estimate
of the strongest line when the sound is accompanied. The bird does not transcribe: it looks for the
simplest plausible melody. The pitch track is smoothed over a vibrato cycle, folded into one register,
corrected for the singer's own tuning, and then a Viterbi search finds the sequence of notes that
explains it most cheaply, where every change of note and every leap costs something, changes are
cheaper where a note is audibly re-sung, and notes outside the phrase's key cost a little more. The
key is chosen by trying all twelve over the whole phrase. Vibrato, scoops, drift and octave errors cost
more to follow than to ignore, so they disappear; out-of-key notes the voice really sings survive.

**Trained transcription for continuous music.** Hand-tuned peak picking cannot separate a tune from a
dense ensemble, so in continuous listening each twenty-second stretch is transcribed by Spotify's
[Basic Pitch](https://github.com/spotify/basic-pitch) (Apache 2.0), which writes out every note in a
mixed recording. It is bundled with TensorFlow.js and its model is inlined into the page
(assets/basicpitch, rebuilt by tools/build-basicpitch.sh), so it works offline; it loads in the background
when the bird wakes and falls back to the top-line tracker described below if it can't. `melodyLine` then
picks the tune from those notes: a Viterbi path over pitches in 50 ms steps that prefers loud notes,
prefers higher ones a little, pays for every change and leap so it follows one line rather than hopping
between voices, and only starts a repeated note where it is really struck again. Played a real ensemble
recording of *Sheep May Safely Graze*, the bird heard its main theme (B♭ C D B♭ D C F B♭) come back nine
times, made it a gem and sang it back. *Trained note transcription* in the panel switches it off.

**Continuous music.** A record, a busker or someone noodling on the guitar never leaves the second of
quiet that ends a phrase. After ten seconds of unbroken music (*Long listening* in the panel) the bird
stops waiting for gaps and listens at length, for up to ten minutes. It follows the top line of the
texture: every peak of the harmonic-product spectrum strong enough to be a voice is a candidate, any that
is only an overtone of a louder lower note is dropped, and the highest that remains is the melody, so a
soprano is followed over recorders and continuo rather than whichever is loudest at the moment. Octaves
are not folded, because here an octave change is real; instead a short run that leaps about an octave
away and straight back (a soprano's second harmonic outshouting her fundamental) is put back in place.
The noise floor is held still while it listens, so minutes of music never become the floor. Every twenty seconds it turns what it has heard
into notes and keeps a few seconds of the sound itself. When the music stops it reduces trills and
mordents to the notes they decorate, then cuts the whole stream into phrases at rests and long notes,
and at the edges of anything that comes back: a passage heard twice (at any transposition) is cut the
same way each time, so a refrain or ritornello is recognised as one phrase and reinforced by every
return. Repeats are found by aligning the stream with
itself, allowing for the odd wrong, extra or missing note, because no two hearings of a passage are
transcribed alike. The phrases that are the same passage come back are grouped, and each group is learned
through its most typical hearing (the one closest to all the others, which has the fewest mistakes),
reinforced once for every return. It then sings back the phrase that came back most often, or the most
musical, and learns the rest.

A phrase that came back *Gem if it recurs* times (three by default) in one listening becomes a gem
automatically, like a phrase above the push threshold: a theme is what music returns to, whatever the
musicality score makes of it. The judge only names it. A continuous line of sixteen seconds or less is still echoed whole.

**Replying.** Every melody it hears is sung straight back at its own pitch names and timing, lifted
into the bird's whistling register — then it is learned.

**Learning.** A phrase is stored as intervals and relative durations. If it is close to a phrase the
bird already knows, the two merge and the known phrase gains weight and drifts towards the new
performance; otherwise it is added. How readily new phrases are admitted, and how far merges drift,
both follow *plasticity*, which falls over the run (14 days by default). Phrases that sound like
finished music — a clear key, an ending that lands, mostly stepwise movement, simple rhythm, a figure
that recurs, sung with conviction — gain up to twice the weight; trills, two-note flickers and
unsingably fast notes score low. Weights decay slowly and unreinforced phrases are forgotten.
Non-melodic sounds that catch its attention are kept as short recordings (speech only ever replayed
chopped up beyond intelligibility).

**Gems.** Slow plasticity is right for ordinary learning but wrong for the rare phrase that is truly
memorable, so those are handled separately. Any phrase whose musicality score reaches the nomination
level (0.6) is kept, exactly as heard, as a candidate — even if the bird is too set in its ways to learn
it. Candidates scoring 0.85 or more become gems automatically. Every few minutes a judge model decides
the rest from the notes alone: it sees each candidate in ABC notation beside the existing gems, but not
its musicality score (judging is blind by default, so its taste is its own), and is asked whether a
listener would carry it away and hum it later. It names every gem (including the automatic ones),
explains its choice, notes any melody it recognises, and can demote an older gem when the collection
(12 by default) is full. A gem never changes and is never forgotten: the bird sings it when it is
minted, and every composition quotes each gem intact at least once (the arranger adds it if the model
leaves it out). The judge can use a different model, and a higher reasoning effort, from the composer.

**Singing.** Under a constant drone whose harmony follows the pitches the room has produced, the bird
sings learned phrases, recombinations of them (accepted only when they resolve), and chopped or
filtered replays of the sounds it has kept — one thing at a time, and only when the room has been quiet
for a few seconds. If someone starts making music while it sings, it stops.

**Composing.** Every hour, if something new has been learned since the last arrangement (or at once on
*Arrange now*), two composers work from the same material — the gems and the strongest twelve phrases,
in ABC notation — and each produces its own version:

- The **plan composer** returns an arrangement: sections built on particular phrases, with
  transformations, harmony, dynamics and texture. The bird's renderer turns that plan into music by its
  own fixed rules (repeating each phrase to fill its bars, one chord per bar). Without a model, a
  rule-based plan is used. Its music has the renderer's character: loops, ostinati, stock progressions.
- The **score composer** writes the music itself: a complete two-voice score in ABC (melody with chord
  symbols and dynamics, and a bass line), with a derivation saying where each passage comes from — which
  gem or phrase, and what was done to it — or that it is the bird's own. The bird checks the claim: it
  reports what share of the melody is made of five-note figures found in the visitors' material
  (as heard, transposed, inverted or reversed), whether each gem is quoted (all its pitches in order, rhythm kept
  to within a sixteenth's rounding) and at its own pitch, and how much of each claimed source each passage
  really contains. A score with a gem missing, or with its rhythm lost, gets one revision, like a score whose
  bars don't add up. The composer is told the title and outline (bars, source, treatment) of its previous
  score as memory, never its notes or its own comments on them.

Every gem must be quoted intact in both. Each version comes with a thought in the bird's voice that
fades in over the painting, and can be auditioned and exported as MIDI, MusicXML, ABC (scores), a guide
WAV, a melody-only WAV, or a *Bird WAV*: the composition sung in the bird's own voice, optionally over
the drone (which follows the chords), its bass line, and fragments of the session's kept sounds, each switchable. Choose plan, score or both in the panel; each
composer has its own reasoning-effort setting, and the score composer can use its own model (default gpt-6.1-sol, OpenAI only; blank uses the main model).

At the foot of the panel, *Export all kept sounds* writes every sound the bird has stored this run as one
mono WAV, in the order they were heard, with half a second of silence between them. It reads the browser's
store directly, so the machine doesn't need to be awake.

## Repository layout

```
index.html                  the work: built, self-contained, ready to host
src/main.js                 everything the page does
src/shell.html              page markup, styles and control panel
assets/painting.png         the source painting
assets/plate.webp           the painting with its moving parts removed
assets/atlas.webp/.json     the moving parts as sprites, with positions and pivots
build.py                    inlines src/ and assets/ into index.html
tools/make_layers.py        cuts the painting into plate + sprites (only if the painting changes)
tools/regions.json          outlines used for the cut
tests/make_test_audio.py    synthetic whistled, sung, off-key and minor-key recordings
tests/listen.py             plays a recording into the page and prints what the bird heard
netlify/, netlify.toml      optional server-side composer for Netlify
```

## Building and testing

Edit `src/main.js` or `src/shell.html`, then run `python build.py` to regenerate `index.html`.
If the painting or the cut-outs change, run `python tools/make_layers.py` first (needs `opencv-python`
and `numpy`).

To check the listening pipeline, generate the test recordings and play one in:

```
python tests/make_test_audio.py
python tests/listen.py tests/audio/minor.wav
```

`listen.py` needs Python Playwright and Chrome; it prints each event with the notes the bird took from
it. The expected melodies are noted beside each phrase in `make_test_audio.py`; `baroque.wav` is
continuous accompanied music (soprano, recorder a third below, walking bass, ritornello form) for testing
long listening, and its soprano line is in `BAROQUE`. `baroque_long.wav` runs it three times (two minutes) with a soprano whose second harmonic is louder than its fundamental, and `baroque_real.wav` is that as a performance in a hall: each return decorated and paced differently, wide vibrato, reverb. Each has a `.truth.json` of the soprano line. Set `ALL=1` to print the whole log.
