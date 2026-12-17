"""Play a recording into index.html through Chrome's fake microphone and print what the bird made of it.

    python tests/listen.py tests/audio/sung.wav [seconds]

Prints every event (duration, notes heard, what was learned) and any page errors. Requires Python
Playwright and a Chrome/Chromium install (set CHROME=/path/to/chrome if it is not at /usr/bin/google-chrome).
Fake-microphone audio is fed at real time, so this takes as long as the recording.
"""
import asyncio, os, sys, wave
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent


async def main(wav, seconds):
    chrome = os.environ.get('CHROME', '/usr/bin/google-chrome')
    args = ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
            f'--use-file-for-fake-audio-capture={Path(wav).resolve()}%noloop', '--autoplay-policy=no-user-gesture-required']
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=chrome, args=args)
        pg = await br.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto((ROOT / 'index.html').as_uri())
        await pg.wait_for_timeout(500)
        await pg.evaluate("() => { localStorage.clear(); }")
        await pg.click('#wake')
        await pg.wait_for_timeout(int(seconds * 1000))
        lines = await pg.evaluate("() => LOG.slice().reverse().map(l => l.t + '  ' + l.msg)")
        print('\n'.join(l for l in lines if os.environ.get('ALL') or any(k in l for k in ('event:', 'learned', 'recognised', 'sang back', 'stopped', 'kept a sound', 'continuous', 'caught'))))
        if errors: print('PAGE ERRORS:', *errors, sep='\n  ')
        await br.close()


if __name__ == '__main__':
    wav = sys.argv[1]
    with wave.open(wav) as w: dur = w.getnframes() / w.getframerate()
    asyncio.run(main(wav, float(sys.argv[2]) if len(sys.argv) > 2 else dur + 6))
