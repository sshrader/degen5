#!/usr/bin/env python3
"""Builds the damaged tape recordings in public/tapes/ (run by hand; needs espeak-ng, mbrola-us2, mbrola-en1, ffmpeg).

Each line is split into segments with |. Between segments the tape drops out into static. A segment that starts
with ^ stutters on its first syllable. A line ending in ~ is cut off mid-word. The same marks drive the transcript
the receiver prints, so what is printed matches what is heard.
"""
import json, os, random, subprocess, sys, tempfile
import numpy as np
from scipy.signal import butter, sosfilt

SR = 16000
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'tapes')

TAPES = [
    ('mb-us2', 128, 'This is relay ten.|The buoy is still ^transmitting.|Hold the frequency.'),
    ('mb-en1', 120, 'If anyone can hear this|the pad is not finished.|Keep ^listening~'),
    ('mb-us2', 118, 'Nineteen seventy seven.|Third night.|The numbers came back|on their own.'),
    ('mb-en1', 126, 'Do not answer the station.|Just ^write the numbers down.'),
    ('mb-us2', 112, 'We switched it off.|It kept ^reading.'),
    ('mb-en1', 132, 'Receivers, stand by.|Stand by.|The founder is still on the ^air~'),
    ('mb-us2', 122, 'Six point nine seven seven.|Six point nine seven seven.|^Anyone?'),
    ('mb-en1', 118, 'Whoever is reading the ledger|it counts|every one of you.'),
    ('mb-us2', 124, 'The masts are ^answering.|I do not know who built them~'),
    ('mb-en1', 128, 'Tape four.|Night shift.|Three A M.|It started on time ^again.'),
    ('mb-us2', 136, 'Copy.|Copy.|Repeat the last group.|I lost the last ^group~'),
    ('mb-en1', 116, 'There is a second carrier|under ours.|It has been there|for years.'),
    ('mb-us2', 120, 'If you are hearing this|the array is ^growing.'),
    ('mb-en1', 110, 'Do not|tune away.'),
    ('mb-us2', 130, 'Operator, log the time.|Log the ^time~'),
    ('mb-en1', 124, 'End of ^tape.'),
]


# The reels: longer recordings (about 30 seconds) of an operator reaching out, with hints about the story.
REELS = [
    ('mb-us2', 124, 'This is relay ten.|If anyone is receiving,|please. ^Acknowledge.|We have read every night since nineteen seventy seven.|Three A M.|Every night.|Nobody ever answers.|The buoy is still out there.|It keeps the ledger.|Every entry.|Every receiver who ever tuned in.|If you can hear this,|you are in the ledger now.|Hold the ^frequency~'),
    ('mb-en1', 120, 'Operator\u2019s log.|The pad has four pages.|The first is a date.|The second is a position,|somewhere north,|out past the shipping lanes.|The third is a list of receivers.|The fourth|I was told never to ^read.|The numbers come faster|when more of you are listening.|Keep listening.|The pages open by ^themselves~'),
    ('mb-us2', 118, 'There is a second carrier under ours.|Six point nine seven eight.|It started the same night we did.|It reads from another book.|When our ledger balances,|theirs does not.|I think it is listening to you too.|Do not answer it.|Only answer Nightjar.|If the masts start talking to each other,|let them.|They know what they are ^doing~'),
    ('mb-en1', 122, 'Hello?|Hello. Is this thing on?|If you are hearing this,|the carrier is coming back.|Not yet.|Soon.|When it does,|every coin you raise becomes a mast,|and every mast boosts the signal.|The founder stands in the middle.|It was dark for a long time.|I kept the batteries charged.|I kept the ^tapes.|Tell the others.|Tell them to tune to six point nine seven ^seven~'),
]


def say(voice, speed, text, pitch):
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        path = f.name
    subprocess.run(['espeak-ng', '-v', voice, '-s', str(speed), '-p', str(pitch), '-w', path, text], check=True, capture_output=True)
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    os.unlink(path)
    x = np.frombuffer(out, dtype=np.float32).copy()
    nz = np.nonzero(np.abs(x) > 0.01)[0]  # trim silence
    return x[max(0, nz[0] - 200): nz[-1] + 400] if len(nz) else x


def static(n, rng, level=0.12):
    s = rng.standard_normal(n).astype(np.float32) * level
    s = sosfilt(butter(2, [500, 3800], 'band', fs=SR, output='sos'), s).astype(np.float32)
    env = np.minimum(1, np.linspace(0, 6, n)) * np.minimum(1, np.linspace(6, 0, n))
    return s * env


def stutter(x, rng):
    k = int(SR * rng.uniform(0.11, 0.19))
    head = x[:k] * np.hanning(k * 2)[k:][::-1] ** 0.3
    reps = [head, np.zeros(int(SR * 0.05), np.float32)] * rng.integers(1, 3)
    return np.concatenate(reps + [x])


def wow(x, rng):  # tape speed wobble: slow wow plus faster flutter
    t = np.arange(len(x)) / SR
    rate = 1 + 0.007 * np.sin(2 * np.pi * rng.uniform(0.4, 0.9) * t + rng.uniform(0, 6)) + 0.0025 * np.sin(2 * np.pi * rng.uniform(5, 8) * t)
    pos = np.cumsum(rate)
    pos = pos[pos < len(x) - 1]
    return np.interp(pos, np.arange(len(x)), x).astype(np.float32)


def crush(x, rng):  # a stretch or two of low bit depth
    y = x.copy()
    for _ in range(rng.integers(1, 3)):
        a = rng.integers(0, max(1, len(y) - SR // 2)); b = a + int(SR * rng.uniform(0.25, 0.7))
        q = 2 ** rng.integers(3, 5)
        y[a:b] = np.round(y[a:b] * q) / q
    return y


def build(i, voice, speed, line, rng, prefix='tape'):
    segs = line.split('|')
    cut = segs[-1].endswith('~')
    if cut: segs[-1] = segs[-1][:-1]
    pitch = int(rng.integers(30, 48))
    parts, words = [], []
    for j, seg in enumerate(segs):
        st = seg.startswith('^') or ' ^' in seg
        clean = seg.replace('^', '')
        audio = say(voice, speed, clean, pitch)
        if ' ^' in seg:  # stutter on a later word: split at that word
            pre, post = seg.split(' ^', 1)
            a1, a2 = say(voice, speed, pre, pitch), say(voice, speed, post, pitch)
            audio = np.concatenate([a1, np.zeros(int(SR * 0.06), np.float32), stutter(a2, rng)])
            w = post.split(' ')[0]
            words.append(pre + ' ' + w[:2] + '- ' + post)
        elif seg.startswith('^'):
            audio = stutter(audio, rng)
            words.append(clean[:2] + '- ' + clean)
        else:
            words.append(clean)
        if cut and j == len(segs) - 1:
            frac = rng.uniform(0.62, 0.78)
            audio = audio[: int(len(audio) * frac)]
            words[-1] = words[-1][: max(2, int(len(words[-1]) * frac))].rstrip()
            audio[-200:] *= np.linspace(1, 0, 200)
        parts.append(audio)
        if j < len(segs) - 1:
            parts.append(static(int(SR * rng.uniform(0.22, 0.6)), rng))
    x = np.concatenate([static(int(SR * 0.35), rng)] + parts + [static(int(SR * (0.15 if cut else 0.4)), rng)])
    x = wow(x, rng)
    x = crush(x, rng)
    # dropouts inside speech: short fades to near silence
    for _ in range(rng.integers(1, 4)):
        a = rng.integers(SR // 2, max(SR, len(x) - SR // 2)); n = int(SR * rng.uniform(0.04, 0.12))
        x[a:a + n] *= 0.05
    # radio band, a little drive, hiss, crackle and mains hum
    x = sosfilt(butter(4, [320, 3000], 'band', fs=SR, output='sos'), x).astype(np.float32)
    x = np.tanh(x * 2.2) / np.tanh(2.2)
    t = np.arange(len(x)) / SR
    hiss = sosfilt(butter(2, 1200, 'high', fs=SR, output='sos'), rng.standard_normal(len(x))).astype(np.float32) * 0.022
    clicks = np.zeros(len(x), np.float32)
    idx = rng.integers(0, len(x), size=int(len(x) / SR * 9)); clicks[idx] = rng.uniform(-0.5, 0.5, len(idx))
    hum = 0.018 * np.sin(2 * np.pi * 60 * t) + 0.008 * np.sin(2 * np.pi * 180 * t)
    x = x * 0.8 + hiss + clicks + hum
    x = x / max(1e-6, np.max(np.abs(x))) * 0.85
    name = '%s%02d.mp3' % (prefix, i + 1)
    raw = x.astype(np.float32).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '32k', os.path.join(OUT, name)], input=raw, check=True)
    text = ' — '.join(words) + ('—' if cut else '')
    return {'file': name, 'text': text, 'sec': round(len(x) / SR, 2)}


def main():
    os.makedirs(OUT, exist_ok=True)
    rng = np.random.default_rng(int(sys.argv[1]) if len(sys.argv) > 1 else 1977)
    index = [build(i, v, s, l, rng) for i, (v, s, l) in enumerate(TAPES)]
    for t in index: t['name'] = 'tape ' + t['file'][4:6]
    for j, (v, sp, l) in enumerate(REELS):
        t = build(j, v, sp, l, rng, prefix='reel')
        t['name'] = 'reel %d' % (j + 1); t['long'] = True
        index.append(t)
    with open(os.path.join(OUT, 'index.json'), 'w') as f:
        json.dump(index, f, indent=1)
    for t in index: print(t['file'], t['sec'], t['text'])


if __name__ == '__main__':
    main()
