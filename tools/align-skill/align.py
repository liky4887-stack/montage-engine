#!/usr/bin/env python3
"""Word-level forced alignment of a KNOWN transcript to audio, via stable-ts
(MIT, https://github.com/jianfch/stable-ts). Used when the owner confirms the
spoken words: whisper transcription loops on some clips, but alignment of
confirmed text gives per-word timings. Words the aligner cannot place come
out zero-duration and are flagged estimated=true; alignment warnings from
stable-ts are collected into the `warnings` list. Never invents timings
silently."""
import argparse, json, sys, warnings

def main():
    p = argparse.ArgumentParser()
    p.add_argument('audio')
    p.add_argument('--text')
    p.add_argument('--text-file')
    p.add_argument('--language', default='ar')
    p.add_argument('--model', default='small')
    a = p.parse_args()
    text = a.text
    if a.text_file:
        text = open(a.text_file, encoding='utf-8').read()
    if not text or not text.strip():
        p.error('pass --text or --text-file')
    import stable_whisper
    model = stable_whisper.load_model(a.model)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        result = model.align(a.audio, text, language=a.language)
    words = []
    for seg in result.segments:
        for w in seg.words:
            wrec = {'word': w.word.strip(), 'start': round(w.start, 3), 'end': round(w.end, 3)}
            if wrec['end'] <= wrec['start']:
                wrec['estimated'] = True
            if wrec['word']:
                words.append(wrec)
    warns = sorted({str(x.message) for x in caught})
    json.dump({'words': words, 'warnings': warns}, sys.stdout, ensure_ascii=False)

main()
