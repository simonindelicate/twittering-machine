# Handover: where the Twittering Machine stands

This file is for picking the work up in a new session without losing what has been learned. Read it
alongside README.md, which documents how everything works. This file records what the work is *for*,
the decisions that were made and why, what has been tried and failed, and the next step.

## What the work is

A harness artwork for Simon Indelicate's practice-based PhD at Brighton. A mechanical bird, animated
from Simon's Klee-style watercolour of the Twittering Machine, learns melodies from gallery visitors.

The installation: the bird is on a screen in front of an adjustable mic stand with an SM58, which is the
machine's only input. The stand and the space behind it are lit by a spotlight from above. A sign asks
visitors to teach the bird. Simple melody instruments (a recorder, a guitar and so on) are left in the
room.

One final output is an MP3: the Bird WAV export is covered by Suno as minimalist classical music, and
Simon mixes and masters the chosen take in Ableton with the Bird WAV and an ElevenLabs-voiced reading of
the bird's fable (the canon, below).

## What the bird must do (Simon's requirements, all settled)

- Answer at once: any phrase it hears is sung straight back in its own whistling register, then learned.
  People must feel they have met an entity. This immediate echo is vital and must survive every change.
- Sing one thing at a time, never interrupt music being played in the room, and wait for a definite end.
- Never duck or dip the drone.
- Make as much melodic sense of what it hears as it can. Visitors will not sing neat punctuated phrases.
- Keep memorable phrases ("gems") forever.
- Compose from what it heard, so that the composition is truly a function of the performance's data.
  Both composers stay: the plan composer with its renderer, and the score composer writing ABC. They
  produce separate outputs.
- The canon is Simon's fable "There was once a mechanical bird who dearly wished to sing…", ending "I do,
  sang the bird. I sing it. I sing it to god." It is pasted into the Canon setting (a browser setting, not
  in the code).

## Decisions and why

- Models: OpenAI. Gem judge and plan composer on gpt-6-luna (judge at high effort, plan composer low).
  The score composer on gpt-6.1-sol at medium: Luna could not do the notation bookkeeping (it corrupted
  three of four gems and gamed the checks); Sol, from the same prompt, wrote clean, exact scores.
- The judge is blind to the musicality score. Phrases at musicality 0.85 or above are forced in as gems,
  and (since 18 Dec) so is any passage that recurs three times in one long listening. The judge only names
  forced gems.
- No "literality traps" in prompts. Simon was explicit: nothing that smothers the model's creativity by
  inviting it to copy. The previous score is shown only as memory (title, and per passage the bars,
  source and treatment; never its notes or its own comments). A rejected score is not sent back to be
  patched; the model is told why and writes a new one. Gems must be quoted with all pitches in order, but
  their rhythm may be rounded to sixteenths at the score's tempo (the recordings' shortest notes are
  wobbles). A missing gem triggers the one revision.
- The note-finder is a chromatic Viterbi search with an out-of-key cost, trying all twelve keys over the
  whole phrase. An earlier version that picked a key and snapped notes to it distorted minor tunes whose
  key showed late; do not go back to key-forcing.
- Bird WAV renders the bird's voice, the drone following the score's actual chords, the bass line, and
  fragments of kept sounds, each switchable.

## Continuous music (the current work)

Simon's test: play the bird "Sheep May Safely Graze" (BWV 208) and see whether the tune makes it into its
repertoire as a gem. His point: if it cannot keep one of the greatest melodies of all time, it is hard to
argue that its learning is not random. This is the bar the work now has to clear.

Built so far (all in src/main.js, documented in README under "Continuous music"): after ten seconds of
unbroken music the bird listens at length; it follows the top voice (predominantTop: harmonic-product
peaks, overtones of louder lower notes dropped with a 6 dB-per-harmonic allowance, highest remaining
wins); turns frames into notes every twenty seconds without folding octaves; holds the noise floor while
listening; repairs octave flips; reduces trills and mordents; finds repeats by Smith-Waterman alignment of
the note stream with itself (findRepeats); cuts phrases at rests, long notes and repeat edges; groups the
returns of a passage and learns its medoid hearing once per return; and sings back the most-recurring
phrase when the music stops.

It works on the synthetic tests (tests/make_test_audio.py: baroque, baroque_long, baroque_real, each
with a .truth.json of the soprano line). It fails on Simon's real recording, a dense ensemble arrangement
in B flat major (an MP3 he uploaded; not in the repo, so ask him for it again). Result of playing all of
it through tests/listen.py: 271 s heard, 664 notes, 96 phrases, 88 memories, only seven passages
recurring twice, and some memories are accompaniment figures (C F C F A C A C). The spectrum shows eight
to twelve strong pitches at once with the melody rarely the strongest, so hand-tuned peak picking cannot
separate tune from texture.

## Next step

Use a trained transcription model, then choose the melody among clean note events.

1. Install Spotify's Basic Pitch here (pip install basic-pitch; it can run on ONNX) and transcribe the
   MP3. Package installs were blocked in the previous session; Simon has been asked to enable them.
2. Get ground truth for the aria (a public-domain score or MIDI of BWV 208/9) and measure, offline, how
   well "uppermost line that moves smoothly from note to note" over Basic Pitch's notes recovers the
   melody, and whether its ritornello returns are found by findRepeats and grouped.
3. Port it to the page: @spotify/basic-pitch with TensorFlow.js from a CDN (the page already loads
   MediaPipe from jsDelivr), used in continuous listening in place of predominantTop, on the audio of
   each twenty-second chunk. Keep the existing path as a fallback when the model can't load.
4. Re-run every test recording (expected results below) and the MP3 through tests/listen.py.

## Testing

- `python3 tests/make_test_audio.py`, then `python3 tests/listen.py tests/audio/<name>.wav [seconds]`
  (set ALL=1 for the whole log). Headless Chrome runs at 44.1 kHz, not 48 kHz; some timing-sensitive
  behaviour differs between the two, so check both offline and live.
- Expected: whistles G5 A5 B5 D6 B5 G5, then the same transposed (recognised), then G5 E5 D5 F#5 A5 G5 D5;
  sung phrases correct, the one over a chord pad D E F G F# E D (true D E F# G F# D); wobbly phrase 1
  sometimes gains a repeated C#4 from run to run (pre-existing), phrase 3 ends on D# not E; minor all
  exact. baroque: the ritornello recognised three times and sung back.
- tests/audio is gitignored; never commit recordings.

## Conventions

- Build with `python3 build.py` (inlines src/ into index.html). Commit as Simon
  (`-c user.name="Simon Indelicate" -c user.email="simonindelicate@users.noreply.github.com"`) with the
  session's attribution trailers, then `git fetch --depth=50 origin main; git rebase FETCH_HEAD;
  git -c push.negotiate=true push origin HEAD:main`. Leave bird-model.html alone (not part of this work).
- After every change, send Simon the rebuilt index.html.
- runDays is set very short while Simon tests; it is deliberate, so don't comment on it.
