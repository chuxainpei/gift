"""Procedural chiptune-ish music and SFX (original, generated from note lists). Pure python, 22.05 kHz mono 16-bit WAV."""
import math
import struct
import wave

SR = 22050


def note_freq(n):
    # n: semitones from A4
    return 440.0 * (2 ** (n / 12))


NOTES = {'C': -9, 'D': -7, 'E': -5, 'F': -4, 'G': -2, 'A': 0, 'B': 2}


def nf(name):
    if name in ('-', None):
        return None
    letter, octave = name[0], int(name[-1])
    acc = 1 if '#' in name else (-1 if 'b' in name[1:-1] else 0)
    return note_freq(NOTES[letter] + acc + (octave - 4) * 12)


def tone(buf, start, dur, freq, vol, kind='tri', attack=0.01, release=0.08):
    n0, n = int(start * SR), int(dur * SR)
    for i in range(n):
        if n0 + i >= len(buf):
            break
        t = i / SR
        ph = (freq * t) % 1.0
        if kind == 'tri':
            v = 4 * abs(ph - 0.5) - 1
        elif kind == 'sq':
            v = 0.6 if ph < 0.5 else -0.6
        elif kind == 'pulse':
            v = 0.5 if ph < 0.25 else -0.5
        else:
            v = math.sin(2 * math.pi * ph)
        env = min(1.0, t / attack) if attack else 1.0
        rel = dur - t
        if rel < release:
            env *= max(0.0, rel / release)
        buf[n0 + i] += v * vol * env


def write(path, buf):
    peak = max(1e-6, max(abs(x) for x in buf))
    g = 0.85 / peak if peak > 0.85 else 1.0
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, x * g)) * 32767)) for x in buf))


def music(path, bpm=92, melody=None, chords=None, bars=16, soft=1.0):
    beat = 60 / bpm
    total = bars * 4 * beat
    buf = [0.0] * int(total * SR + SR * 0.2)
    # chords: list of (root, third, fifth) per bar ; arpeggiated in eighths
    for b in range(bars):
        ch = chords[b % len(chords)]
        for e in range(8):
            f = nf(ch[e % 3] if e % 4 != 3 else ch[1])
            tone(buf, b * 4 * beat + e * beat / 2, beat / 2 * 0.95, f, 0.07 * soft, 'sine', 0.005, 0.12)
        tone(buf, b * 4 * beat, beat * 2 * 0.95, nf(ch[0][:-1] + str(int(ch[0][-1]) - 1)), 0.12 * soft, 'tri', 0.01, 0.2)
        tone(buf, b * 4 * beat + 2 * beat, beat * 2 * 0.95, nf(ch[2][:-1] + str(int(ch[2][-1]) - 1)), 0.1 * soft, 'tri', 0.01, 0.2)
    t = 0.0
    for (n, d) in melody:
        f = nf(n)
        if f:
            tone(buf, t, d * beat * 0.92, f, 0.13 * soft, 'pulse', 0.01, 0.1)
            tone(buf, t, d * beat * 0.92, f * 2, 0.02 * soft, 'sine', 0.01, 0.1)
        t += d * beat
    write(path, buf)
    return total


THEME_CHORDS = [('C4', 'E4', 'G4'), ('A3', 'C4', 'E4'), ('F3', 'A3', 'C4'), ('G3', 'B3', 'D4')]
THEME_MELODY = [
    ('E5', 1), ('G5', 1), ('A5', 1), ('G5', 1), ('E5', 2), ('C5', 1), ('D5', 1), ('E5', 1.5), ('D5', 0.5), ('C5', 1), ('A4', 1), ('C5', 4),
    ('A4', 1), ('C5', 1), ('D5', 1), ('E5', 1), ('G5', 2), ('E5', 2), ('D5', 1), ('C5', 1), ('D5', 1), ('E5', 1), ('D5', 4),
    ('E5', 1), ('G5', 1), ('A5', 1), ('C6', 1), ('B5', 2), ('A5', 1), ('G5', 1), ('A5', 1.5), ('G5', 0.5), ('E5', 1), ('D5', 1), ('E5', 4),
    ('C5', 1), ('D5', 1), ('E5', 1), ('G5', 1), ('E5', 1), ('D5', 1), ('C5', 2), ('D5', 1), ('E5', 1), ('D5', 1), ('B4', 1), ('C5', 4),
]
ENDING_CHORDS = [('F3', 'A3', 'C4'), ('G3', 'B3', 'D4'), ('E3', 'G3', 'B3'), ('A3', 'C4', 'E4')]
ENDING_MELODY = [
    ('A4', 2), ('C5', 1), ('D5', 1), ('E5', 3), ('D5', 1), ('C5', 2), ('D5', 2), ('B4', 4),
    ('C5', 2), ('E5', 1), ('G5', 1), ('A5', 3), ('G5', 1), ('E5', 2), ('D5', 1), ('C5', 1), ('A4', 4),
    ('A4', 2), ('C5', 1), ('D5', 1), ('E5', 3), ('G5', 1), ('A5', 2), ('G5', 2), ('E5', 4),
    ('D5', 2), ('E5', 1), ('C5', 1), ('D5', 3), ('B4', 1), ('C5', 2), ('B4', 1), ('G4', 1), ('A4', 4),
]


def sfx(path, kind):
    if kind == 'blip':
        buf = [0.0] * int(0.06 * SR); tone(buf, 0, 0.05, nf('A5'), 0.25, 'sq', 0.002, 0.02)
    elif kind == 'select':
        buf = [0.0] * int(0.14 * SR); tone(buf, 0, 0.06, nf('E5'), 0.3, 'pulse', 0.002, 0.02); tone(buf, 0.06, 0.07, nf('A5'), 0.3, 'pulse', 0.002, 0.03)
    elif kind == 'item':
        buf = [0.0] * int(0.6 * SR)
        for i, n in enumerate(('C5', 'E5', 'G5', 'C6')):
            tone(buf, i * 0.09, 0.2 if i < 3 else 0.32, nf(n), 0.3, 'pulse', 0.003, 0.08)
    elif kind == 'door':
        buf = [0.0] * int(0.3 * SR); tone(buf, 0, 0.12, nf('G4'), 0.3, 'tri', 0.003, 0.05); tone(buf, 0.12, 0.16, nf('C5'), 0.3, 'tri', 0.003, 0.08)
    elif kind == 'swap':
        buf = [0.0] * int(0.1 * SR); tone(buf, 0, 0.09, nf('C6'), 0.22, 'sine', 0.002, 0.05); tone(buf, 0.02, 0.07, nf('G5'), 0.15, 'sine', 0.002, 0.04)
    elif kind == 'tick':
        buf = [0.0] * int(0.03 * SR); tone(buf, 0, 0.025, nf('E6'), 0.2, 'sq', 0.001, 0.015)
    elif kind == 'success':
        buf = [0.0] * int(1.0 * SR)
        for i, n in enumerate(('G4', 'C5', 'E5', 'G5', 'E5', 'G5', 'C6')):
            tone(buf, i * 0.1, 0.18 if i < 6 else 0.4, nf(n), 0.28, 'pulse', 0.003, 0.08)
    elif kind == 'locked':
        buf = [0.0] * int(0.25 * SR); tone(buf, 0, 0.1, nf('E4'), 0.3, 'sq', 0.002, 0.04); tone(buf, 0.11, 0.12, nf('C4'), 0.3, 'sq', 0.002, 0.05)
    write(path, buf)


SFX = ['blip', 'select', 'item', 'door', 'swap', 'tick', 'success', 'locked']
