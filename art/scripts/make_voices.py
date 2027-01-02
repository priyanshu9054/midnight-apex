"""Cuts what the rivals say after a race out of recordings by real people. Who they are is in CREDITS.md.

usage: python3 -I make_voices.py <folder with the unpacked voice packs> <path to ffmpeg>

Every line below is what is heard, and is shown on screen as it stands, so it has to be the same in src/core/talk.ts.
Each is one recording or a few in a row. A number in between is a pause in seconds, and (file, a, b) is only that part of one.
"""
import pathlib, re, subprocess, sys
import numpy as np

RATE, LOUDNESS = 44100, -18
OUT = pathlib.Path(__file__).resolve().parents[2] / 'public/voices'
ACTORS = {'Nico': 'ian', 'Alex': 'alex', 'Mika': 'karen', 'Leon': 'sean', 'Sol': 'meghan'}
LINES = {
    'Kai': {
        'Oh, lucky shot!': ['kaizo_battleHurtLine2'],
        'You’re kidding… Oh, come on!': ['kaizo_complain1', .1, 'kaizo_complain2'],
        'Yeah, that’s right! I’ll catch you later, ’kay?': ['kaizo_yes2', .15, 'kaizo_bye2'],
        'Yo! Did ya miss me? Ha ha!': ['kaizo_hello2', .1, 'kaizo_laugh2'],
        'No way, dude. Alright, let’s do it!': ['kaizo_disagree3', .2, 'kaizo_helpSolve3'],
        'I mean, you’re pretty cool… Got lucky…': ['kaizo_romancePositive1', .2, 'kaizo_battleHurtLine1'],
    },
    'Reina': {
        'Foolish choice.': ['fia_no1'],
        'Hmph, no! Watch where you step!': ['fia_no2', .2, 'fia_battleCritical1'],
        'And you fell right into my trap.': ['fia_battleCritical2'],
        'Are you struggling with that, there?': ['fia_helpAsk2'],
        'Finally decided to show up, did you?': ['fia_hello2'],
        'Oh hey, it’s you again. Do you need some help?': ['fia_hello1', .25, 'fia_helpAsk1'],
    },
    'Jun': {
        'Ermm… Hmph.': ['Ermm_questionable', .2, 'Hmpf_1'],
        'Uh-huh… (Clears throat)': ['Uh huh_questionable', .25, 'Clears Throat'],
        'Phew… Ha haa!': ['Phew_1', .25, 'Ha haa!'],
        'Ha, ha, ha.': ['Ha ha ha'],
        'Huh? Hmph!': ['Huh_1', .25, 'Hmpf_1'],
        'Hmm… Yeah.': ['Hmm_1', .3, 'Yeah_positive'],
    },
    'Nico': {
        'Wow! Ha ha! Good luck.': ['miscellaneous_10', .1, 'miscellaneous_12', .1, 'farewell_9'],
        'Huh? Nah. No way.': ['miscellaneous_3', .2, 'refusal_8', .15, 'refusal_2'],
        'Hi! Bye! Ha ha ha!': ['greeting_2', .12, 'farewell_2', .1, 'miscellaneous_12'],
        'All done! Ta-ta!': ['completion_1', .15, 'farewell_7'],
        'Woo! Okay! Let’s go!': ['miscellaneous_4', .1, 'confirmation_2', .1, 'confirmation_7'],
        '(Sighs) Okay. Great.': ['miscellaneous_17', .15, 'confirmation_2', .2, 'confirmation_6'],
    },
    'Alex': {
        'Negative. Not happening.': ['refusal_6', .2, 'refusal_9'],
        '(Clears throat) Never.': ['miscellaneous_13', .2, 'refusal_10'],
        'No can do. Goodbye.': ['refusal_4', .2, 'farewell_1'],
        'Sorry. Can’t do that. Ha ha!': ['refusal_3', .2, 'refusal_5', .12, 'miscellaneous_12'],
        'Nah. Get ready.': ['refusal_8', .2, 'miscellaneous_8'],
        'Hmm. We’re under attack.': ['miscellaneous_2', .2, 'miscellaneous_6'],
    },
    'Mika': {
        '(Sighs) Okay. Take care.': ['miscellaneous_17', .15, 'confirmation_2', .2, 'farewell_6'],
        'Hmm. Nah. Not for me.': ['miscellaneous_2', .2, 'refusal_8', .15, 'refusal_7'],
        'All done. Good luck.': ['completion_1', .2, 'farewell_9'],
        'Sorry! Ha ha! Ta-ta!': ['refusal_3', .1, 'miscellaneous_12', .1, 'farewell_7'],
        'Huh? No way. Get ready.': ['miscellaneous_3', .2, 'refusal_2', .2, 'miscellaneous_8'],
        'Wow. Okay. You got it.': ['miscellaneous_10', .2, 'confirmation_2', .2, 'confirmation_4'],
    },
    'Leon': {
        'No! Never!': ['refusal_1', .15, 'refusal_10'],
        'No way! Can’t do that!': ['refusal_2', .12, 'refusal_5'],
        'Finished. Game over.': ['completion_2', .2, 'miscellaneous_1'],
        'Low on health. Ha ha! So long.': ['miscellaneous_5', .1, 'miscellaneous_12', .1, 'farewell_10'],
        'Not happening! Get ready!': ['refusal_9', .15, 'miscellaneous_8'],
        'Yeah. Okay. Later.': ['confirmation_1', .25, 'confirmation_2', .25, 'farewell_3'],
    },
    'Marlow': {
        'I’ve buried bigger than you!': ['commanderclaw_battleCritical1'],
        'You won’t catch me doing it again.': ['commanderclaw_sorry2'],
        'Embarrassing performance.': ['commanderclaw_battleCritical2'],
        'Victory. You look like you need a hand.': ['commanderclaw_objective_victory1', .25, 'commanderclaw_helpAsk2'],
        'We are here to win, or die.': ['commanderclaw_chatter2'],
        'Nice work, son. Don’t even think about it.': ['commanderclaw_strategyPositive1', .3, 'commanderclaw_no1'],
    },
    'Tess': {
        'Mm, I knew you were good. Just not that good.': ['flirty_admiring_01'],
        'Try that again, I dare you.': ['try_that_again_i_dare_you'],
        'Oh no, sweetie. Was that your big move?': ['flirty_condescending_04'],
        'Oh, you’re trying your best. That’s adorable.': ['flirty_endearing_07'],
        'Oof. That’s got to sting. Want me to kiss it better?': ['flirty_playful_09'],
        'Is that all you’ve got?': ['is_that_all_you_got'],
        'You’re dangerous when you’re confident. I like it.': ['flirty_respectful_10'],
    },
    'Idris': {
        'That can’t possibly be the right answer…': ['chodani_puzzleWrong2'],
        'Is this to impress me? Ah, well…': ['chodani_thanks2'],
        'Don’t waste my time with nonsense.': ['chodani_discourage1'],
        'You should have known this would happen!': ['chodani_battleCritical3'],
        'I don’t think I really agree…': ['chodani_no1'],
        'Ah, you’re a true genius!': ['chodani_puzzleCorrect2'],
    },
    'Dax': {
        'What a snoozefest.': ['15.'],
        'Well, that’s unfortunate.': ['14.'],
        'That is what we call some weak sauce. Boo!': ['26.'],
        'I’ve seen more resistance from a used tissue.': [('25.', 0, 2.6)],
        'How embarrassing.': ['03.'],
        'Ladies and gentlemen, are you not entertained?': ['09.'],
        'And that’s why I love my job.': ['18.'],
    },
    'Yuki': {
        'What? No! Are you crazy!?': ['rikk_no1'],
        'Ahah, is this a joke, or…?': ['rikk_giftDislike1'],
        'You’re not even worth my time!': ['rikk_battleCritical1'],
        'You left yourself wide open!': ['rikk_battleCritical2'],
        'No way. I’ll catch you later, OK?': ['rikk_disagree3', .2, 'rikk_bye2'],
        'Um, you have the wrong idea…': ['rikk_romanceNegative2'],
    },
    'Sol': {
        'Nah! Ha ha! No way!': ['refusal_8', .1, 'miscellaneous_12', .1, 'refusal_2'],
        'Huh? Not for me. Later!': ['miscellaneous_3', .2, 'refusal_7', .15, 'farewell_3'],
        'Woo! New high score!': ['miscellaneous_4', .12, 'miscellaneous_11'],
        'Game over! Bye!': ['miscellaneous_1', .15, 'farewell_2'],
        'Not happening. Let’s go!': ['refusal_9', .2, 'confirmation_7'],
        'Wow! Enemy spotted!': ['miscellaneous_10', .15, 'miscellaneous_7'],
    },
}


def slug(line: str) -> str:
    """The name of a line's file. talk.ts makes it the same way."""
    return re.sub(r'[^a-z0-9]+', '-', line.lower()).strip('-')


def main() -> None:
    packs, ffmpeg = pathlib.Path(sys.argv[1]), sys.argv[2]
    found = {p.stem: p for p in packs.rglob('*') if p.suffix in ('.wav', '.ogg')}

    def loudness(x: np.ndarray) -> float:
        heard = subprocess.run([ffmpeg, '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-af', 'ebur128', '-f', 'null', '-'], input=x.astype('<f4').tobytes(), capture_output=True).stderr.decode()
        return float(re.findall(r'I:\s+(-[\d.]+) LUFS', heard)[-1])

    def read(name: str, actor: str | None, a: float = 0, b: float = 99) -> np.ndarray:
        key = f'{name}_{actor}' if actor else name
        path = found.get(key) or next(p for stem, p in found.items() if name[-1] == '.' and stem.startswith(name))
        raw = subprocess.run([ffmpeg, '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(RATE), '-af', 'highpass=f=70', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
        x = np.frombuffer(raw, '<f4')[int(a * RATE):int(b * RATE)].copy()
        # Only where there is a voice, with a soft beginning and end.
        step = RATE // 100
        level = np.sqrt(np.array([(x[i:i + step] ** 2).mean() for i in range(0, len(x) - step, step)]))
        loud = np.flatnonzero(level > max(.004, level.max() * .035))
        x = x[max(0, loud[0] - 3) * step:(loud[-1] + 8) * step]
        for end, n in ((slice(None), step), (slice(None, None, -1), step * 6)):
            n = min(n, len(x)); x[end][:n] *= np.linspace(0, 1, n)
        voice = level[level > level.max() * .2]
        return x * (.13 / np.sqrt((voice ** 2).mean()))

    total = 0
    for who, lines in LINES.items():
        folder = OUT / who.lower()
        folder.mkdir(parents=True, exist_ok=True)
        for line, parts in lines.items():
            x = np.concatenate([np.zeros(int(p * RATE), 'f4') if isinstance(p, float) else read(*((p[0], None, *p[1:]) if isinstance(p, tuple) else (p, ACTORS.get(who)))) for p in parts])
            # Everybody as loud as the next, with the peaks rounded off rather than cut.
            x = x * 10 ** ((LOUDNESS - loudness(x)) / 20)
            x = np.where(np.abs(x) > .5, np.sign(x) * (.5 + .3 * np.tanh((np.abs(x) - .5) / .3)), x).astype('<f4')
            file = folder / f'{slug(line)}.m4a'
            subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'aac', '-b:a', '80k', '-map_metadata', '-1', '-movflags', '+faststart', str(file)], input=x.tobytes(), check=True)
            total += file.stat().st_size
            print(f'{who:7}{len(x) / RATE:5.1f} s  {line}')
    print(f'{sum(map(len, LINES.values()))} lines, {total / 1e6:.1f} MB')


main()
