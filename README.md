# Voix Studio, the web page

The page that presents Voix Studio, a Windows app that makes game characters speak. Plain files, no server, no build:
open the site, or serve this folder with any file server.

The download is not open yet. The page will carry the link when it is.

## Licence

The MIT licence in `LICENSE` covers the code of this page. It does not cover the voices. The files in `sounds/` are
synthetic voices of real people who agreed to be heard here. You can download the sounds and use them in the game and
its community. Never use them to pass for the person, to make somebody believe they said it, or to train a voice.
Every file is marked "Synthetic voice" and carries an inaudible watermark.
The voice files in `speak/` (`.safetensors`) follow the same rule: they only serve this page.

`speak/` also holds the work of others. The speech model is [Pocket TTS](https://huggingface.co/kyutai/pocket-tts-without-voice-cloning)
by Kyutai, under CC BY 4.0, converted to a smaller format and cut into parts. The engine is
[phonon-tts](https://github.com/gradium-ai/xn-ptts) by Gradium, MIT or Apache-2.0. The watermark is
[Perth](https://github.com/resemble-ai/Perth) by Resemble AI, MIT. Their licence texts are in `speak/engine/` and `speak/LICENSE-PERTH.txt`.

The fonts Archivo Black and Inter are under the SIL Open Font License, with their texts in `assets/`.
