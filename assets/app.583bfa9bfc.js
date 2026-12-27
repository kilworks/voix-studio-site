"use strict";

// The examples of the published site: no server, every sound is a file next to this one.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const genreName = (g) => (g === "idle" ? "idle chatter" : g);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const audio = new Audio();
const wave = $("wave"), play = $("play");
let data = { lines: [], voices: [] };
let voice, genre = "", current = null, peaks = [], request = 0, context;

const soundOf = (line) => voice.sounds[line.id];

function showLine(line) {
  current = line;
  $("speaker").textContent = voice.name;
  $("line").textContent = line.text;
  play.disabled = false;
  peaks = [];
  audio.removeAttribute("src");
  mark();
  draw();
}

function mark() {
  const on = !audio.paused;
  play.classList.toggle("on", on);
  play.setAttribute("aria-label", on ? "Pause" : "Play");
  for (const row of $("lines").children) {
    const mine = on && row.dataset.id === current?.id;
    row.classList.toggle("playing", mine);
    const button = row.querySelector(".play");
    button.classList.toggle("on", mine);
    button.setAttribute("aria-label", button.getAttribute("aria-label").replace(/^(Play|Pause)/, mine ? "Pause" : "Play"));
  }
}

async function start(line) {
  if (line.id === current?.id && audio.src) return audio.paused ? audio.play() : audio.pause();
  const mine = ++request;
  audio.pause();
  showLine(line);
  $("problem").textContent = "";
  try {
    const response = await fetch(soundOf(line).file);
    if (!response.ok) throw new Error(response.status);
    const blob = await response.blob();
    context ??= new AudioContext();
    const samples = (await context.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
    if (mine !== request) return; // another line was chosen meanwhile
    const step = samples.length / 96;
    const tops = Array.from({ length: 96 }, (_, i) => samples.subarray(i * step, (i + 1) * step).reduce((m, x) => Math.max(m, Math.abs(x)), 0));
    const top = Math.max(...tops, 0.001);
    peaks = tops.map((p) => Math.max(0.06, p / top));
    if (audio.dataset.url) URL.revokeObjectURL(audio.dataset.url);
    audio.src = audio.dataset.url = URL.createObjectURL(blob);
    await audio.play();
  } catch (error) {
    if (mine === request && error.name !== "AbortError") $("problem").textContent = "This sound did not load. Press play to try again.";
  }
}

function draw() {
  const { clientWidth: w, clientHeight: h } = wave, ratio = devicePixelRatio || 1;
  const length = audio.duration || 0, at = length ? audio.currentTime / length : 0;
  $("time").textContent = `${clock(audio.currentTime)} / ${clock(length)}`;
  wave.setAttribute("aria-valuemax", length.toFixed(1));
  wave.setAttribute("aria-valuenow", audio.currentTime.toFixed(1));
  wave.setAttribute("aria-valuetext", $("time").textContent.replace("/", "of"));
  wave.width = w * ratio;
  wave.height = h * ratio;
  const pen = wave.getContext("2d");
  pen.scale(ratio, ratio);
  const step = (w - 12) / 96;
  for (let i = 0; i < 96; i++) {
    const tall = (peaks[i] ?? 0.04) * (h - 12);
    pen.fillStyle = peaks.length && (i + 0.5) / 96 <= at ? "#FFD84D" : "#7FA396";
    pen.fillRect(6 + i * step, (h - tall) / 2, Math.max(1, step * 0.6), tall);
  }
  if (!audio.paused && !matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(draw);
}

function showLines() {
  $("lines").replaceChildren(...data.lines.filter((l) => soundOf(l) && (!genre || l.genre === genre)).map((line) => {
    const sound = soundOf(line);
    const button = el("button", { type: "button", className: "play", onclick: () => start(line) });
    button.setAttribute("aria-label", `Play: ${line.text}`);
    const row = el("li", { className: "line-row" }, button, el("p", { className: "line-text", textContent: line.text }),
      el("p", { className: "row-meta", textContent: `${cap(genreName(line.genre))}, ${sound.tone}. Synthetic voice` }));
    row.dataset.id = line.id;
    return row;
  }));
  mark();
}

function chooseVoice(next, focus) {
  request++;
  audio.pause();
  voice = next;
  for (const button of $("voices").querySelectorAll("button")) {
    const on = button.dataset.voice === voice.name;
    button.setAttribute("aria-checked", on);
    button.tabIndex = on ? 0 : -1;
    button.parentElement.classList.toggle("active", on);
    if (on && focus) button.focus();
  }
  showLine(data.lines.find((l) => l.id === current?.id && soundOf(l)) ?? data.lines.find(soundOf));
  showGenres();
}

function seek(seconds) {
  if (!audio.duration) return;
  audio.currentTime = Math.min(audio.duration, Math.max(0, seconds));
  draw();
}

async function open() {
  data = await (await fetch(document.body.dataset.examples)).json();
  $("voices").append(...data.voices.map((v) => {
    const button = el("button", { type: "button", className: "voice-pick", onclick: () => chooseVoice(v) },
      el("span", { className: "voice-name", textContent: v.name }), el("span", { className: "voice-tones", textContent: "synthetic voice" }));
    button.setAttribute("role", "radio");
    button.dataset.voice = v.name;
    return el("div", { className: "voice-row" }, button);
  }));
  chooseVoice(data.voices[0]);
}

// Only the genres this voice has a sound for.
function showGenres() {
  const genres = ["", ...new Set(data.lines.filter(soundOf).map((l) => l.genre))];
  if (!genres.includes(genre)) genre = "";
  $("genres").replaceChildren(...genres.map((g) => {
    const button = el("button", { type: "button", textContent: g ? cap(genreName(g)) : "All" });
    button.setAttribute("aria-pressed", g === genre);
    button.onclick = () => {
      genre = g;
      for (const other of $("genres").children) other.setAttribute("aria-pressed", other === button);
      showLines();
    };
    return button;
  }));
  showLines();
}

play.onclick = () => start(current);
for (const event of ["play", "pause", "ended"]) audio.addEventListener(event, () => { mark(); draw(); });
for (const event of ["timeupdate", "loadedmetadata"]) audio.addEventListener(event, () => audio.paused || matchMedia("(prefers-reduced-motion: reduce)").matches ? draw() : 0);
addEventListener("resize", draw);
wave.addEventListener("pointerdown", (e) => { wave.setPointerCapture(e.pointerId); seek(audio.duration * e.offsetX / wave.clientWidth); });
wave.addEventListener("pointermove", (e) => { if (e.buttons) seek(audio.duration * e.offsetX / wave.clientWidth); });
wave.addEventListener("keydown", (e) => {
  const to = { ArrowRight: audio.currentTime + 1, ArrowLeft: audio.currentTime - 1, Home: 0, End: audio.duration }[e.key];
  if (to !== undefined) { e.preventDefault(); seek(to); }
});
$("voices").addEventListener("keydown", (e) => {
  const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!move) return;
  e.preventDefault();
  const all = data.voices;
  chooseVoice(all[(all.indexOf(voice) + move + all.length) % all.length], true);
});
open().catch(() => { $("problem").textContent = "The examples did not load. Reload the page to try again."; });
