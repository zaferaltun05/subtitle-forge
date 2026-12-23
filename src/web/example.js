/** An example to try everything without own files. The sound is made here: bursts of tones that only imitate the rhythm of speech. */
const SPOKEN = [[0.6, 2.5], [3.1, 5.2], [5.9, 8.8], [9.6, 11.3], [12.0, 15.4], [16.3, 17.2], [18.0, 21.1], [21.9, 24.2]];

export function exampleSound() {
  const rate = 16_000;
  const frames = 26 * rate;
  const v = new DataView(new ArrayBuffer(44 + frames * 2));
  const name = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  name(0, 'RIFF');
  v.setUint32(4, 36 + frames * 2, true);
  name(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  name(36, 'data');
  v.setUint32(40, frames * 2, true);
  let noise = 1;
  for (let i = 0; i < frames; i += 1) {
    const s = i / rate;
    noise = (noise * 16_807) % 2_147_483_647;
    let sound = (noise / 2_147_483_647 - 0.5) * 0.01;
    const part = SPOKEN.findIndex(([from, to]) => s >= from && s < to);
    if (part >= 0) {
      const [from, to] = SPOKEN[part];
      const fade = Math.min(1, (s - from) / 0.03, (to - s) / 0.05);
      const syllable = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * (s - from) * 3.7 + part)) ** 0.7;
      const pitch = 2 * Math.PI * (part % 2 ? 190 : 125) * s;
      sound += fade * syllable * 0.28 * (Math.sin(pitch) + 0.6 * Math.sin(pitch * 2.01) + 0.4 * Math.sin(pitch * 5.03) + (noise / 2_147_483_647 - 0.5) * 0.7);
    }
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sound)) * 32_767, true);
  }
  return new Blob([v], { type: 'audio/wav' });
}

/** Lines with typical mistakes, so that the checks have something to find. */
export function exampleLines(language) {
  const texts = language === 'tr'
    ? ['Hoş geldiniz! Bu kısa bir örnek.', 'Çizgilerin kenarlarını\nkonuşmanın sınırına çekin.', 'Bu satır kırk iki karakterden uzun, bölünmesi gerekiyor.', 'Bu satır bir sonrakiyle çakışıyor.', 'Okuma hızı da denetlenir: Bu cümle bu süre için fazla uzun.', '<i>Işık söndü.</i>', '{\\an8}Tabela: AÇIK', 'Denetle, onar ve dışa aktar.']
    : ['Welcome! This is a short example.', 'Drag the edges of a line\nto the border of the speech.', 'This line is longer than forty-two characters, so it needs a break.', 'This line overlaps with the next one.', 'Reading speed is checked as well: this sentence is far too long for its time.', '<i>The light went out.</i>', '{\\an8}Sign: OPEN', 'Check, repair and export.'];
  const times = [[600, 2500], [3300, 5000], [5900, 8800], [9600, 12_600], [12_000, 14_600], [16_300, 16_900], [18_000, 21_100], [21_700, 24_500]];
  return texts.map((text, i) => ({ startMs: times[i][0], endMs: times[i][1], text }));
}
