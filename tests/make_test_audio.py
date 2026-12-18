"""Synthetic recordings for testing the listening pipeline (written to tests/audio/, not committed).

  whistles.wav   whistled phrases: a tune, a noise burst, the tune transposed, a second tune, the tune again
  sung.wav       sung tune with a repeated note; a long line with a rest; a melody over a chord pad; tune 1 transposed
  wobbly.wav     badly sung: every note off-key, wide vibrato, scoops, drift, strong overtones
  minor.wav      minor melodies whose minor key only shows late, with raised sevenths; then a major tune
  baroque_real.wav  as baroque_long, performed: each return decorated and paced differently, wide vibrato, reverb
  baroque_long.wav  the same three times over (two minutes), with a soprano louder in its second harmonic
  baroque.wav    continuous accompanied music with no gaps: a soprano line over a recorder a third below and a
                 walking bass, ritornello A B A C A, with a trill; the soprano is the melody to recover

Requires numpy.
"""
import wave
from pathlib import Path
import numpy as np

OUT = Path(__file__).resolve().parent / 'audio'
SR = 48000


def write(name, x):
    OUT.mkdir(exist_ok=True)
    y = (np.clip(x, -1, 1) * 32767).astype(np.int16)
    with wave.open(str(OUT / name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes())
    print('wrote', OUT / name)


def whistles():
    x = np.random.randn(SR * 32) * 0.0015
    def tone(t0, notes, dur=0.18, gap=0.04, base=79):
        t = t0
        for m, dd in notes:
            f = 440 * 2 ** ((base + m - 69) / 12); n = int(SR * dur * dd); tt = np.arange(n) / SR
            ph = 2 * np.pi * np.cumsum(f * (1 + 0.004 * np.sin(2 * np.pi * 6 * tt))) / SR
            env = np.minimum(1, np.minimum(tt / 0.01, (tt[-1] - tt) / 0.02))
            i = int(t * SR); x[i:i + n] += 0.25 * np.sin(ph) * env
            t += dur * dd + gap
    a = [(0, 1), (2, 1), (4, 1), (7, 2), (4, 1), (0, 2)]
    b = [(0, 1), (-3, 1), (-5, 2), (-1, 1), (2, 1), (0, 1), (-5, 2)]
    tone(2, a); tone(12, a, base=82); tone(18, b); tone(25, a)
    i = int(7 * SR); n = int(0.12 * SR); x[i:i + n] += np.random.randn(n) * 0.4 * np.exp(-np.arange(n) / SR / 0.03)
    write('whistles.wav', x)


def sung():
    x = np.random.randn(SR * 44) * 0.0015
    def sing(t0, notes, beat=0.32, base=67, tune=-0.3, amp=0.22, gap=0.03):
        t = t0
        for m, dd in notes:
            if m is None: t += beat * dd; continue
            f0 = 440 * 2 ** ((base + m + tune - 69) / 12); n = int(SR * beat * dd); tt = np.arange(n) / SR
            f = f0 * (1 - 0.03 * np.exp(-tt / 0.04)) * (1 + 0.017 * np.sin(2 * np.pi * 5.5 * tt) * np.minimum(1, tt / 0.15))
            ph = 2 * np.pi * np.cumsum(f) / SR
            sig = np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.25 * np.sin(3 * ph)
            env = np.minimum(1, np.minimum(tt / 0.03, (tt[-1] - tt) / 0.05))
            i = int(t * SR); x[i:i + n] += amp * sig * env / 1.75
            t += beat * dd + gap
    sing(2, [(0, 1), (0, 1), (2, 1), (4, 2), (2, 1), (0, 2)])
    sing(10, [(0, 1), (4, 1), (7, 1), (9, 2), (7, 2), (None, 1.6), (5, 1), (4, 1), (2, 1), (0, 3)])
    tt = np.arange(int(SR * 4.5)) / SR
    pad = sum(np.sin(2 * np.pi * 440 * 2 ** ((m - 69) / 12) * tt) for m in [48, 55, 60, 64]) * 0.05 * np.minimum(1, tt / 0.3)
    i = int(22 * SR); x[i:i + len(pad)] += pad
    sing(22.3, [(7, 1), (9, 1), (11, 1), (12, 2), (11, 1), (7, 2)], tune=0, amp=0.14)
    sing(34, [(0, 1), (0, 1), (2, 1), (4, 2), (2, 1), (0, 2)], base=70, tune=0.2)
    write('sung.wav', x)


def wobbly():
    rng = np.random.default_rng(3); x = np.random.randn(SR * 34) * 0.002
    def sing(t0, notes, beat=0.36, base=57, amp=0.2):
        t = t0
        for m, dd in notes:
            n = int(SR * beat * dd); tt = np.arange(n) / SR
            off = rng.uniform(-0.45, 0.45)
            drift = np.cumsum(rng.normal(0, 0.004, n)); drift -= drift.mean()
            vib = 0.6 * np.sin(2 * np.pi * rng.uniform(5, 6.5) * tt + rng.uniform(0, 6)) * np.minimum(1, tt / 0.12)
            mid = base + m + off + vib - 1.5 * np.exp(-tt / 0.06) + np.clip(drift * 8, -0.4, 0.4)
            ph = 2 * np.pi * np.cumsum(440 * 2 ** ((mid - 69) / 12)) / SR
            sig = 0.7 * np.sin(ph) + rng.uniform(0.8, 1.4) * np.sin(2 * ph) + 0.5 * np.sin(3 * ph) + 0.3 * np.sin(4 * ph)
            env = np.minimum(1, np.minimum(tt / 0.04, (tt[-1] - tt) / 0.06)) * (1 + 0.15 * np.sin(2 * np.pi * 3 * tt))
            i = int(t * SR); x[i:i + n] += amp * sig * env / 2.5 + np.random.randn(n) * 0.01 * env
            t += beat * dd + 0.02
    sing(2, [(0, 1), (2, 1), (4, 1), (5, 1), (4, 1), (2, 1), (0, 2)])          # A B C# D C# B A
    sing(11, [(7, 2), (5, 1), (4, 1), (2, 2), (0, 3)], beat=0.45)              # E D C# B A
    sing(21, [(0, 1), (0, 1), (0, 1), (4, 1), (7, 2), (4, 1), (0, 2)], beat=0.3, base=52)  # E E E G# B G# E
    write('wobbly.wav', x)


def minor():
    rng = np.random.default_rng(5); x = np.random.randn(SR * 26) * 0.002
    def sing(t0, notes, beat=0.36, base=57, amp=0.2, offk=0.3):
        t = t0
        for m, dd in notes:
            n = int(SR * beat * dd); tt = np.arange(n) / SR
            mid = base + m + rng.uniform(-offk, offk) + 0.5 * np.sin(2 * np.pi * 5.5 * tt) * np.minimum(1, tt / 0.12) - 1.2 * np.exp(-tt / 0.06)
            ph = 2 * np.pi * np.cumsum(440 * 2 ** ((mid - 69) / 12)) / SR
            sig = 0.7 * np.sin(ph) + 1.1 * np.sin(2 * ph) + 0.5 * np.sin(3 * ph)
            env = np.minimum(1, np.minimum(tt / 0.04, (tt[-1] - tt) / 0.06))
            i = int(t * SR); x[i:i + n] += amp * sig * env / 2.3
            t += beat * dd + 0.02
    sing(2, [(0, 1), (2, 1), (0, 1), (2, 1), (5, 1), (3, 2), (2, 1), (0, 1), (-1, 1), (0, 2)])  # A B A B D C B A G# A
    sing(10, [(7, 1), (5, 1), (3, 1), (2, 1), (0, 1), (-1, 1), (0, 2), (3, 1), (7, 2)])          # E D C B A G# A C E
    sing(18, [(0, 1), (4, 1), (7, 1), (4, 1), (9, 1), (7, 2), (5, 1), (4, 2)], base=60)          # C E G E A G F E
    write('minor.wav', x)


# soprano lines for baroque(), as (midi, eighths); 'tr' is a trill on the note (alternating with the step above)
BAROQUE = {
    'A': [(71, 2), (74, 2), (79, 3), (78, 1), (76, 2), (74, 2), (72, 2), (71, 2),
          (69, 2), (71, 1), (72, 1), (74, 2), (72, 1), (71, 1), (69, 2, 'tr'), (67, 6)],
    'B': [(74, 1), (76, 1), (78, 2), (81, 2), (78, 2), (79, 2), (76, 2), (74, 4),
          (76, 1), (78, 1), (79, 2), (83, 2), (81, 1), (79, 1), (78, 2), (76, 2), (74, 4)],
    'C': [(72, 2), (76, 2), (79, 2), (76, 2), (74, 2), (78, 2), (81, 2), (78, 2),
          (79, 1), (81, 1), (83, 2), (81, 1), (79, 1), (78, 2), (79, 4), (74, 4)],
}
BAROQUE_FORM = 'ABACA'
BAROQUE_BASS = {'A': [43, 48, 50, 43], 'B': [50, 43, 45, 50], 'C': [48, 50, 43, 50]}


def baroque(name='baroque.wav', form=BAROQUE_FORM, harm=(1, 0.6, 0.3, 0.15), real=False):
    """Continuous, legato, accompanied: no silence anywhere between the first note and the last."""
    rng = np.random.default_rng(7); e8 = 0.25
    total = sum(sum(n[1] for n in BAROQUE[k]) for k in form) * e8
    x = np.random.randn(int(SR * (total + 5))) * 0.002
    G = [0, 2, 4, 5, 7, 9, 11]
    def below_third(m):  # diatonic third below in G major
        pcs = [(p + 7) % 12 for p in G]
        for d in (3, 4):
            if (m - d) % 12 in pcs: return m - d
        return m - 3
    def voice(t0, line, amp, harm, vib, legato=0.02):
        t = t0
        for n in line:
            m, d = n[0], n[1]; dur = d * e8; nn = int(SR * dur); tt = np.arange(nn) / SR
            if len(n) > 2:  # trill: alternate with the step above every 1/16 of a beat, end on the main note
                k = (np.floor(tt / (e8 / 4)).astype(int) % 2 == 0) & (tt < dur * 0.75)
                mid = m + 2 * k.astype(float)
            else:
                mid = m + vib * np.sin(2 * np.pi * 5.3 * tt + rng.uniform(0, 6)) * np.minimum(1, tt / 0.2)
            ph = 2 * np.pi * np.cumsum(440 * 2 ** ((mid - 69) / 12)) / SR
            sig = sum(a * np.sin((h + 1) * ph) for h, a in enumerate(harm))
            env = np.minimum(1, np.minimum(tt / 0.02, (tt[-1] - tt + legato) / 0.04))
            i = int(t * SR); x[i:i + nn] += amp * sig * env / sum(harm)
            t += dur
    t = 2.0; truth = []
    for k in form:
        line = BAROQUE[k]
        if real:  # a performance: each return is decorated differently and taken at its own tempo
            dec = []
            for n in line:
                if n[1] >= 2 and len(n) == 2 and rng.random() < 0.25: dec += [(n[0], n[1] - 1), (n[0] + 2 if rng.random() < 0.5 else n[0] - 1, 1)]
                else: dec.append(n)
            line = dec
            e8 = 0.25 * rng.uniform(0.9, 1.1)
        ln = sum(n[1] for n in line) * e8
        tt = t
        for n in line: truth.append((round(tt, 4), round(tt + n[1] * e8, 4), n[0])); tt += n[1] * e8
        voice(t, line, 0.22, list(harm), 0.45 if real else 0.25)                  # soprano
        voice(t, [(below_third(n[0]), n[1]) for n in line], 0.13, [1, 0.12, 0.2], 0.05)     # recorder
        bass = [(b + o, 2) for b in BAROQUE_BASS[k] for o in (0, 7, 12, 7)]                # walking quarters
        voice(t, bass[:int(ln / (2 * e8))], 0.16, [1, 0.8, 0.5, 0.3], 0.0)
        t += ln
    if real:  # a hall: 1.6 s of reverb, a little room noise
        n = int(SR * 1.6); ir = rng.standard_normal(n) * np.exp(-np.arange(n) / (SR * 0.35)); ir[0] = 6
        L = len(x) + n; F = 1 << (L - 1).bit_length()
        y = np.fft.irfft(np.fft.rfft(x, F) * np.fft.rfft(ir / np.abs(ir).sum() * 8, F), F)[:len(x)]
        x[:] = y / np.abs(y).max() * 0.5 + rng.standard_normal(len(x)) * 0.004
    write(name, x)
    import json; json.dump(truth, open(OUT / name.replace('.wav', '.truth.json'), 'w'))  # the soprano line, for scoring


if __name__ == '__main__':
    whistles(); sung(); wobbly(); minor(); baroque()
    # two minutes, three times through, with a soprano whose second harmonic is louder than its fundamental
    baroque('baroque_long.wav', BAROQUE_FORM * 3, (0.6, 1.0, 0.45, 0.2))
    # the same as a performance in a hall: every return decorated differently, rubato, wide vibrato, reverb
    baroque('baroque_real.wav', BAROQUE_FORM * 3, (0.6, 1.0, 0.45, 0.2), real=True)
