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

## Done since: trained transcription

Package installs now work in this workspace (Simon's "Allowed websites: standard download sites" already
covered pip and npm). Basic Pitch is bundled into the page (see README). On Simon's recording, played
through tests/listen.py, the bird heard the theme B♭5 C6 D6 B♭5 D6 C6 F5 B♭5 come back nine times
(at roughly 16, 18, 53, 90, 92, 135, 138, 224, 228 s), made it a gem by recurrence, and sang it back.
melodyLine's settings (minimum amplitude 0.3, preference for height 0.12 per semitone, leap 0.12,
change 0.4) were chosen on that recording by how much of it recurs; a lower height preference does better
on the synthetic baroque_long (whose soprano's loud second harmonic makes Basic Pitch report a ghost
octave) but finds the theme far less often in the real recording. Recurrence gems now also need three
distinct pitches and musicality 0.45, so a held note re-struck is not a theme.

## Next step

Simon to hear what the bird keeps from the real recording in the real room, and the judge to name the
gem. If the room (speaker, SM58, reverb) degrades it, the place to look is melodyLine and the
re-strike rule. Ground truth for the aria (a public-domain score) would allow measuring note accuracy
rather than recurrence.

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
