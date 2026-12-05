/*
 * Getting a mechanic's attention for a new offer (P4-T08, 08 "Partner — Offer"): a short
 * two-tone chime (Web Audio, so no sound file to download) and a vibration on Android.
 * Browsers only allow sound after the user has touched the page, so the audio context is created
 * on the first tap (going online is one). On iPhone the silent switch mutes Web Audio; other
 * phones' silent mode can't be read from the web. Every step fails quietly.
 */

let context: AudioContext | null = null;

/** Call from a user gesture (a tap anywhere): creates or wakes the audio context. */
export function unlockOfferSound(): void {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
  } catch {
    // no Web Audio: vibration only
  }
}

export function alertNewOffer(): void {
  try {
    navigator.vibrate?.([300, 150, 300]);
  } catch {
    // not allowed yet, or no vibration motor
  }
  const audio = context;
  if (!audio) return;
  try {
    if (audio.state === "suspended") void audio.resume();
    const start = audio.currentTime + 0.05;
    [880, 1175].forEach((frequency, i) => {
      const at = start + i * 0.25;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      tone.connect(gain).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.25);
    });
  } catch {
    // ignore: the screen itself is the alert
  }
}
