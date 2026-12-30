#!/usr/bin/env python3
"""Builds the station's countdown voice in public/voice/ (run by hand; needs espeak-ng, mbrola-us2 and ffmpeg).

Recorded clips play through Web Audio, so they work wherever the chimes do. The browser's own speech engine
often stays silent when speech starts from a timer instead of a click (iPhone, some Chrome setups).
"""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
tapes = import_module('make-tapes')

SR = tapes.SR
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'voice')
MARKS = ['thirty six hours', 'thirty hours', 'twenty four hours', 'eighteen hours', 'twelve hours', 'nine hours', 'six hours', 'three hours', 'two hours',
         'one hour', 'thirty minutes', 'fifteen minutes', 'ten minutes', 'five minutes', 'four minutes', 'three minutes', 'two minutes', 'one minute', 'thirty seconds']
NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
slug = lambda s: s.replace(' ', '-')
# Must match AIR_LINES and the plain-voice lines in public/radio.js, in the same order.
AIR_LINES = ['Receivers, hold position.', 'This is Nightjar. Stand by.', 'The ledger is open.', 'Ten receivers. One array.', 'Do not adjust your receiver.',
             'Six. Nine. Seven. Seven. Stand by.', 'The swell is charging the batteries.', 'Every entry is kept.', 'Receiver ten, acknowledge.', 'Nothing on land could keep it.']
PHONETIC = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett', 'Kilo', 'Lima', 'Mike', 'November', 'Oscar', 'Papa',
            'Quebec', 'Romeo', 'Sierra', 'Tango', 'Uniform', 'Victor', 'Whiskey', 'X-ray', 'Yankee', 'Zulu']
PLAIN = ['Hello, receivers.', 'The other book is listening too.', 'The ledger balances. See you at oh three hundred.']


def radio(x, rng, level=0.85):
    x = sosfilt(butter(4, [280, 3400], 'band', fs=SR, output='sos'), x).astype(np.float32)
    x = np.tanh(x * 1.6) / np.tanh(1.6)
    hiss = sosfilt(butter(2, 1500, 'high', fs=SR, output='sos'), rng.standard_normal(len(x))).astype(np.float32) * 0.012
    x = x + hiss
    return x / max(1e-6, np.max(np.abs(x))) * level


def write(name, x):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '40k', os.path.join(OUT, name + '.mp3')], input=x.astype(np.float32).tobytes(), check=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    rng = np.random.default_rng(6977)
    pad = lambda x, a=0.05, b=0.15: np.concatenate([np.zeros(int(SR * a), np.float32), x, np.zeros(int(SR * b), np.float32)])
    voice, speed, pitch = 'mb-us2', 118, 38
    index = {}
    for m in MARKS:
        write('cd-' + slug(m), radio(pad(tapes.say(voice, speed, 'Nightjar. The carrier returns in ' + m + '.', pitch)), rng))
        write('big-' + slug(m), radio(pad(np.concatenate([tapes.say(voice, speed, 'The carrier returns in ' + m + '.', pitch), np.zeros(int(SR * 0.35), np.float32), tapes.say(voice, speed, 'All receivers, stand by.', pitch)])), rng))
        index['cd-' + slug(m)] = 1; index['big-' + slug(m)] = 1
    for n in NUMBERS:
        write('n-' + n, radio(pad(tapes.say(voice, 150, n, pitch), 0.0, 0.05), rng, 0.9)); index['n-' + n] = 1
    write('live', radio(pad(np.concatenate([tapes.say(voice, speed, 'The carrier is back.', pitch), np.zeros(int(SR * 0.3), np.float32), tapes.say(voice, speed, 'Nightjar is on air. All receivers, tune to six point nine seven seven.', pitch)])), rng))
    index['live'] = 1
    countdown = sorted(index)
    # The everyday station voice: digits for the broadcasts, the short station lines, the phonetic alphabet,
    # and the plain-voice lines after the numbers. Loaded as soon as a visitor turns sound on.
    core = []
    for i, n in enumerate(NUMBERS[:10]):
        write('d-%d' % i, radio(pad(tapes.say(voice, 104, n, pitch), 0.0, 0.05), rng, 0.9)); core.append('d-%d' % i)
    for i, line in enumerate(AIR_LINES):
        write('air-%d' % i, radio(pad(tapes.say(voice, 112, line, pitch)), rng)); core.append('air-%d' % i)
    for w in PHONETIC:
        write('p-' + w.lower(), radio(pad(tapes.say(voice, 120, w, pitch), 0.0, 0.05), rng, 0.9)); core.append('p-' + w.lower())
    for i, line in enumerate(PLAIN):
        write('plain-%d' % i, radio(pad(tapes.say(voice, 108, line, pitch)), rng)); core.append('plain-%d' % i)
    with open(os.path.join(OUT, 'index.json'), 'w') as f:
        json.dump({'core': core, 'countdown': countdown}, f)
    print(len(core), 'core clips,', len(countdown), 'countdown clips')


if __name__ == '__main__':
    main()
