// What the landing page does. The 3D drawing is in field.ts and engine.ts and arrives after the first words.
import "./style.css";

{
  const $ = (id) => document.getElementById(id), root = document.documentElement, moves = root.classList.contains("motion");
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, smooth = (t) => t * t * (3 - 2 * t), span = (v, a, b) => clamp((v - a) / (b - a));
  const label = (el, text) => { const s = el.querySelector("span"); if (s.textContent !== text) s.textContent = text; };
  let vw = innerWidth, vh = innerHeight;

  // ---------- the loop: every part says what it needs drawn, once a frame ----------
  const parts = []; let before = 0;
  const frame = (now) => { const dt = Math.min(0.1, (now - before) / 1000 || 0.016); before = now; for (const p of parts) p(dt, now); requestAnimationFrame(frame); };

  // ---------- travelling by itself ----------
  let trip = null;
  const stopTrip = () => { trip = null; };
  for (const e of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(e, stopTrip, { passive: true });
  const go = (to, ms) => { trip = { from: scrollY, to, ms, t: 0 }; };
  parts.push((dt) => { if (!trip) return; trip.t += dt * 1000; const u = clamp(trip.t / trip.ms), e = u < 0.12 ? (u * u) / 0.24 / 0.88 : u > 0.88 ? 1 - ((1 - u) * (1 - u)) / 0.24 / 0.88 : (u - 0.06) / 0.88; scrollTo({ top: mix(trip.from, trip.to, e), behavior: "instant" }); if (u === 1) trip = null; });

  // ---------- the flight ----------
  const flight = $("travel"), opening = $("opening"), title = $("title"), first = $("first"), hud = $("hud"), when = $("when"), iris = $("iris"), spark = $("spark"), DEPART = 0.03, ARRIVE = 0.8;
  let n = 0; title.setAttribute("aria-label", title.textContent.replace(/\s+/g, " ")); for (const line of title.children) { line.ariaHidden = "true"; line.innerHTML = [...line.textContent].map((c) => (c === " " ? " " : `<i style="--n:${n++}">${c}</i>`)).join(""); }
  const at = { p: 0, travel: 0, want: 0, iris: 0 }; let H = null, last = 1, day = null, noteAt = -1;
  const long = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Los_Angeles" });
  const START = 1112911993, SPAN = 1798164176 - START;
  const tell = (t) => {
    const s = long.format(new Date((START + t * SPAN) * 1000)); if (s !== day) { day = s; $("date").textContent = s; when.setAttribute("aria-valuetext", s); }
    if (!H) return; const h = t * last; let a = 0, b = H.notes.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (H.notes[m][0] <= h + 1) a = m; else b = m - 1; } if (a !== noteAt) { noteAt = a; $("note-id").textContent = H.notes[a][1]; $("note-text").textContent = H.notes[a][2]; }
  };
  const years = $("years"); for (let y = 2006; y <= 2026; y++) { const x = ((Date.UTC(y, 0, 1) / 1000 - START) / SPAN) * 100, five = y % 5 === 0 ? ' class="five"' : ""; years.insertAdjacentHTML("beforeend", `<i${five} style="left:${x}%"></i><span${five} style="left:${x}%">${y}</span>`); }
  const pScroll = (t) => { const r = flight.getBoundingClientRect(); return scrollY + r.top + t * (r.height - vh); };
  let held = false; for (const e of ["pointerdown", "keydown"]) when.addEventListener(e, () => { held = true; }); for (const e of ["pointerup", "pointercancel", "keyup", "blur"]) when.addEventListener(e, () => { held = false; });
  when.addEventListener("input", () => { const travel = 1 - when.value / 1000; if (moves) scrollTo({ top: pScroll(mix(DEPART, ARRIVE, travel)), behavior: "instant" }); else at.want = travel; });
  $("depart").addEventListener("click", () => { if (moves) go(pScroll(ARRIVE + 0.075), 16000); else { at.want = 1; when.value = 0; } });
  const drawFlight = (dt) => {
    const r = flight.getBoundingClientRect(); if (r.bottom < -50) { at.p = 1; at.iris = 0; return; }
    if (moves) { at.p = clamp(-r.top / (r.height - vh || 1)); at.want = span(at.p, DEPART, ARRIVE); }
    at.travel = moves ? at.travel + (at.want - at.travel) * (1 - Math.exp(-dt * 7)) : at.want; if (Math.abs(at.travel - at.want) < 0.00005) at.travel = at.want;
    tell(1 - at.travel); if (!held) when.value = Math.round((1 - at.travel) * 1000);
    // One flies through the title. It loses weight on the way, as everything does here when it gets older.
    const pass = moves ? span(at.p, 0.004, 0.1) : span(at.travel, 0, 0.02), near = smooth(span(at.travel, 0.985, 1));
    opening.style.visibility = pass >= 1 ? "hidden" : ""; title.style.opacity = 1 - span(pass, 0.45, 1); title.style.transform = pass && moves ? `scale(${1 + pass * pass * 5})` : ""; opening.style.setProperty("--rest", 1 - span(pass, 0, moves ? 0.3 : 1)); opening.style.pointerEvents = pass > 0.35 ? "none" : ""; opening.style.setProperty("--w", Math.round(mix(400, 100, pass)));
    hud.style.setProperty("--told", 1 - near); first.style.visibility = near > 0 ? "visible" : "hidden"; first.style.opacity = near; const big = moves ? span(at.p, ARRIVE + 0.09, 0.985) : 0, reach = Math.hypot(vw, vh) / 20 + 1;
    spark.style.transform = `scale(${mix(0.2, 1, near)})`; at.iris = big; iris.style.transform = `scale(${big ? mix(0.9, reach, big * big * big) : 0})`; hud.style.opacity = 1 - span(big, 0, 0.3);
  };
  parts.push(drawFlight);

  // ---------- the field of commits behind the page ----------
  const cv = $("field"), shapes = $("shapes"), blocks = [...shapes.children], end = $("end"), axis = $("axis"), STILL = [null, "clock", "skyline", "road", "tunnel"];
  let F = null, S = 0, tags = [], tagsOf = -1, shown = false;
  const place = () => {
    const f = flight.getBoundingClientRect(), s = shapes.getBoundingClientRect(), e = end.getBoundingClientRect();
    if (f.bottom > 0) return at.iris < 1 ? { s: 0 } : null;
    if (e.top < vh) return { s: 3 + span(e.top, vh * 0.85, vh * 0.12), turn: 1 };
    if (s.top < vh && s.bottom > 0) { const mids = blocks.map((b) => { const r = b.querySelector("h2").getBoundingClientRect(); return r.top; }); let k = 1; for (let i = 0; i < mids.length - 1; i++) { const u = span(vh * 0.42, mids[i], mids[i + 1]); k += moves ? smooth(span(u, 0.38, 0.8)) : Math.round(u); } return { s: k, turn: 1 - 2 * span(s.bottom, 0, s.height + vh) }; }
    return null;
  };
  const drawAxis = () => {
    const k = Math.round(S), w = k > 0 && k < 4 ? clamp(1 - Math.abs(S - k) * 5) : 0; if (k !== tagsOf) { tagsOf = k; axis.textContent = ""; tags = F.labels(k).map((l) => { const e = document.createElement("span"); e.textContent = l.text; axis.append(e); return { ...l, e }; }); }
    axis.style.opacity = w; if (w) for (const t of tags) { const p = F.where(t.x, t.y, t.z); t.e.style.visibility = p ? "" : "hidden"; if (p) t.e.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -50%)`; }
  };
  let dirty = "";
  parts.push((dt) => {
    const w = place(); axis.style.visibility = w && w.s ? "" : "hidden"; if (!w) return;
    if (!F) { if (document.body.classList.contains("no3d")) { const k = Math.round(w.s) % 4; const s = `url(/welcome/${k ? STILL[k] : "tunnel"}.webp)`; if (dirty !== s) { dirty = s; document.body.style.setProperty("--still", s); } } return; }
    if (!w.s || !S || !moves || Math.abs(w.s - S) > 1.5) S = w.s; else S += (w.s - S) * (1 - Math.exp(-dt * 6));
    const v = F.view, a = Math.min(3, Math.floor(S)); v.from = a; v.to = w.s ? a + 1 : 0; v.mix = S - a; if (!v.mix) v.to = a; v.travel = at.travel; v.turn = w.turn ?? 0;
    const now = `${S.toFixed(4)} ${v.travel} ${vw} ${vh}`; if (moves || now !== dirty) { dirty = now; F.draw(moves ? dt : 0); drawAxis(); } if (!shown) { shown = true; cv.classList.add("on"); }
  });
  addEventListener("pointermove", (e) => { if (e.pointerType !== "touch" || S > 3) F?.point(e.clientX / vw, e.clientY / (cv.clientHeight || vh), S > 3.5); }, { passive: true });
  const flat = () => { F = null; document.body.classList.add("no3d"); $("graph").classList.add("flat"); axis.textContent = ""; };
  let drawing = null; const draws = () => (drawing ??= import("./engine"));
  Promise.all([import("./git-history.json"), draws()]).then(async ([past, GTM3D]) => {
    H = past.default; last = SPAN / 3600; noteAt = -1; tell(1 - at.travel); if (!GTM3D.canDraw()) return flat();
    F = GTM3D.field(cv, H, flat); F.size(); await Promise.all([document.fonts.load("500 60px 'Geologica Variable'"), document.fonts.load("650 60px 'Geologica Variable'")]).catch(() => {}); if (F) { F.letters(); F.spell("GitTimeMachine", "650 $px 'Geologica Variable', sans-serif"); }
  }).catch(flat);

  // ---------- a file and its versions ----------
  const HEAD = ['const sky = document.getElementById("sky").getContext("2d");', "", "function planet(x, y, r, colour) {", "  sky.fillStyle = colour;", "  sky.beginPath();", "  sky.arc(400 + x, 400 + y, r, 0, Math.PI * 2);", "  sky.fill();", "}", ""], ORBIT = (c, r) => ["", "function orbit(radius) {", `  sky.strokeStyle = "${c}";`, "  sky.beginPath();", "  sky.arc(400, 400, radius, 0, Math.PI * 2);", "  sky.stroke();", "}", "", `[${r}].forEach(orbit);`];
  const VERSIONS = [
    { date: "19 March 2024", text: "feat: first canvas viewer", lines: [...HEAD, 'planet(0, 0, 14, "gold");'] },
    { date: "24 March 2024", text: "feat(viewer): draw orbits and add an icon", lines: [...HEAD, 'planet(0, 0, 14, "gold");', ...ORBIT("#456", "60, 100, 140, 190")] },
    { date: "31 March 2024", text: "style(viewer): use the palette from the icon", lines: [...HEAD, 'planet(0, 0, 14, "#f0be5a");', ...ORBIT("#5ac8dc", "60, 100, 140, 190")] },
    { date: "17 June 2024", text: "feat(viewer): show Jupiter and Saturn", lines: [...HEAD, 'planet(0, 0, 14, "#f0be5a");', ...ORBIT("#5ac8dc", "60, 100, 140, 190, 260, 340")] },
  ];
  const paint = (s) => s.replace(/"[^"]*"|\b(const|function)\b|\b\d+\b/g, (m) => (m[0] === '"' || /\d/.test(m[0]) ? `<s>${m}</s>` : `<b>${m}</b>`));
  const file = $("file"), code = $("code"), slider = $("version"), rows = VERSIONS[3].lines.map(() => { const e = document.createElement("div"); code.append(e); return { e, text: null }; }), pinned = matchMedia("(min-width: 960px) and (min-height: 760px)");
  $("stops").innerHTML = VERSIONS.map((_, i) => `<i style="left:${(i / 3) * 100}%"></i>`).join(""); let V = 3, VW = 3, vShown = -1, grab = false, drawnAt = "";
  for (const e of ["pointerdown", "keydown"]) slider.addEventListener(e, () => { grab = true; }); for (const e of ["pointerup", "pointercancel", "blur", "keyup"]) slider.addEventListener(e, () => { grab = false; if (!(moves && pinned.matches)) VW = Math.round(VW); });
  const sticky = () => moves && pinned.matches;
  slider.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (!d) return; e.preventDefault(); toVersion(clamp(Math.round(VW) + d, 0, 3)); });
  const toVersion = (v) => { VW = v; if (sticky()) { const r = file.getBoundingClientRect(); scrollTo({ top: scrollY + r.top + mix(0.08, 0.92, (3 - v) / 3) * (r.height - vh), behavior: "instant" }); } };
  slider.addEventListener("input", () => toVersion(+slider.value));
  const hex = (h) => (h.length === 4 ? [1, 2, 3].map((i) => parseInt(h[i] + h[i], 16)) : [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))), blend = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(mix(v, B[i], t))).join()})`; };
  const drawVersion = () => {
    const a = Math.floor(V), b = Math.min(3, a + 1), f = V - a, k = Math.round(V), A = VERSIONS[a].lines, B = VERSIONS[b].lines, lh = parseFloat(getComputedStyle(code).lineHeight);
    rows.forEach((r, i) => {
      const own = smooth(span(f, i * 0.018, 0.62 + i * 0.018)), has = mix(A[i] === undefined ? 0 : 1, B[i] === undefined ? 0 : 1, own), text = (f > 0.5 ? B[i] ?? A[i] : A[i] ?? B[i]) ?? "";
      if (r.text !== text) { r.text = text; r.e.innerHTML = paint(text) || " "; } r.e.style.opacity = has; r.e.style.transform = `translate(${(1 - has) * 180}px, ${i * lh}px)`; r.e.style.visibility = has > 0.01 ? "" : "hidden";
      const fresh = k > 0 && VERSIONS[k].lines[i] !== VERSIONS[k - 1].lines[i]; r.e.style.borderColor = fresh ? "#4fd6ea" : ""; r.e.style.background = fresh ? "linear-gradient(90deg, rgb(79 214 234 / 0.17), transparent)" : "";
    });
    if (k !== vShown) { vShown = k; $("v-date").textContent = VERSIONS[k].date; $("v-text").textContent = `${VERSIONS[k].text}, by Mei Tanaka`; slider.setAttribute("aria-valuetext", `${VERSIONS[k].date}, ${VERSIONS[k].text}`); }
    const c = $("drawn"), size = c.clientWidth, dpr = Math.min(2, devicePixelRatio || 1); if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr);
    const g = c.getContext("2d"), z = c.width / 800, hue = clamp(V - 1); g.setTransform(z, 0, 0, z, 0, 0); g.clearRect(0, 0, 800, 800); g.lineWidth = 2; g.strokeStyle = blend("#445566", "#5ac8dc", hue);
    [60, 100, 140, 190, 260, 340].forEach((q, i) => { const u = smooth(i < 4 ? span(V, 0.1 + i * 0.12, 0.55 + i * 0.14) : span(V, 2.1 + (i - 4) * 0.2, 2.7 + (i - 4) * 0.25)); if (!u) return; g.beginPath(); g.arc(400, 400, q, -Math.PI / 2, -Math.PI / 2 + u * Math.PI * 2); g.stroke(); });
    g.fillStyle = blend("#ffd700", "#f0be5a", hue); g.beginPath(); g.arc(400, 400, 14, 0, Math.PI * 2); g.fill();
  };
  parts.push((dt) => {
    const r = file.getBoundingClientRect(); if (r.top > vh || r.bottom < 0) return;
    if (sticky()) { const q = 3 * (1 - span(-r.top / (r.height - vh), 0.08, 0.92)), k = Math.floor(q); VW = q; const goal = grab ? q : k + smooth(span(q - k, 0.28, 0.72)); V += (goal - V) * (1 - Math.exp(-dt * 9)); if (!grab) slider.value = V; }
    else { V = moves ? V + (VW - V) * (1 - Math.exp(-dt * 8)) : VW; if (!grab) slider.value = V; }
    if (Math.abs(V - Math.round(V)) < 0.002) V = Math.round(V); const now = `${V.toFixed(4)} ${vw} ${vh}`; if (now !== drawnAt) { drawnAt = now; drawVersion(); }
  });

  // ---------- a deleted file: letters fall by the clock, so turning the clock back brings every one home ----------
  const LOST = `"""Draws one orbit as text. Handy before we had the viewer."""\nimport sys\n\nfrom orrery.core.kepler import eccentric_anomaly\nfrom orrery.tables import load\n\n\ndef main(name):\n    planet = load("data/planets.csv")[name]\n    ecc = float(planet["eccentricity"])\n    for step in range(24):\n        e = eccentric_anomaly(step * 0.2618, ecc)\n        print(f"{step:2d} " + " " * int(e * 8) + "*")\n\n\nif __name__ == "__main__":\n    main(sys.argv[1])`;
  const recover = $("recover"), fall = $("fall"), wind = $("wind"), bring = $("bring"); $("lost-text").textContent = LOST; let letters = [], fs = 16, D = 1, fell = 0, goal = 0, pace = 1, done = false, fallDrawn = -1, mood = "";
  const setFall = () => {
    const w = (fall.width = Math.round(fall.clientWidth * Math.min(2, devicePixelRatio || 1))), z = w / fall.clientWidth, h = fall.clientHeight, W = fall.clientWidth; fall.height = Math.round(h * z); fall.getContext("2d").setTransform(z, 0, 0, z, 0, 0);
    const lines = LOST.split("\n"), wideHere = W > 960, box = document.querySelector(".recover .acts").getBoundingClientRect(), top0 = box.bottom - recover.getBoundingClientRect().top, left = wideHere ? Math.max(W * 0.42, Math.min(W * 0.5, (W - 1560) / 2 + 640)) : Math.max(20, W * 0.05); fs = Math.min(21, (W - left - Math.max(16, W * 0.03)) / (62 * 0.6));
    const top = wideHere ? Math.max(110, (h - lines.length * fs * 1.6) / 2 - 30) : top0 + 34, cw = fs * 0.6, G = h * 2.1; let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647; letters = [];
    lines.forEach((l, j) => [...l].forEach((c, i) => { if (c === " ") return; letters.push({ c, x: left + i * cw, y: top + j * fs * 1.6 + fs, s: rnd() * 0.75 + (lines.length - j) * 0.022 + (Math.abs(i - 26) / 62) * 0.25, d: (rnd() - 0.5) * W * 0.16, spin: (rnd() - 0.5) * 9 }); }));
    const cols = Math.max(12, Math.floor(W / (fs * 0.62))), pile = new Float32Array(cols); D = 0;
    for (const a of [...letters].sort((p, q) => p.s - p.y / h / 3 - (q.s - q.y / h / 3))) { let k = clamp(Math.floor(((a.x + a.d) / W) * cols), 1, cols - 2); for (let t = 0; t < 40; t++) { const l = pile[k - 1] ?? 1e9, r = pile[k + 1] ?? 1e9; if (k > 0 && l < pile[k] - 1) k--; else if (k < cols - 1 && r < pile[k] - 1) k++; else break; } a.fx = ((k + 0.5) / cols) * W; a.fy = h - fs * 0.34 - pile[k] * fs * 0.5; pile[k]++; a.tl = Math.sqrt((2 * Math.max(4, a.fy - a.y)) / G); a.hop = (a.fy - a.y) * 0.035; a.tb = 2 * Math.sqrt((2 * a.hop) / G); D = Math.max(D, a.s + a.tl + a.tb); }
    fallDrawn = -1;
  };
  const drawFall = () => {
    const g = fall.getContext("2d"), T = fell * D, W = fall.clientWidth, h = fall.clientHeight; const G = h * 2.1; g.clearRect(0, 0, W, h); g.font = `${fs}px "Commit Mono", monospace`; g.textAlign = "center"; g.textBaseline = "middle"; if (fell > 0) { g.fillStyle = "rgb(10 13 38 / 0.17)"; for (const a of letters) if (T > a.s) g.fillText(a.c, a.x + fs * 0.3, a.y); }
    for (const a of letters) {
      const t = T - a.s; let x = a.x + fs * 0.3, y = a.y, r = 0, lit = 0; if (t > 0) { const u = Math.min(1, t / (a.tl + a.tb)); x = mix(a.x + fs * 0.3, a.fx, u); r = a.spin * u; if (t < a.tl) { y = a.y + 0.5 * G * t * t; lit = Math.min(1, t * 6); } else if (t < a.tl + a.tb) { const q = t - a.tl, vy = (G * a.tb) / 2; y = a.fy - (vy * q - 0.5 * G * q * q); lit = 1 - q / a.tb; } else y = a.fy; }
      g.fillStyle = lit > 0.02 ? blend("#0a0d26", "#ffffff", lit) : "#0a0d26"; if (r) { g.save(); g.translate(x, y); g.rotate(r); g.fillText(a.c, 0, 0); g.restore(); } else g.fillText(a.c, x, y);
    }
  };
  const say = () => {
    const m = fell > 0.98 ? "gone" : fell < 0.02 ? (done ? "back" : "there") : "way"; if (m === mood || m === "way") return; mood = m; const h = $("h-recover");
    h.textContent = m === "back" ? "Here it is again" : "Somebody deleted this file"; $("r-text").textContent = m === "back" ? "Letter for letter. The app writes it to a folder of its own, reads it back and checks it against Git's own checksum." : m === "gone" ? "On 5 June 2024 a tidy-up took plot_orbit.py out of the sample project. It left the folder, but not the history." : "This is plot_orbit.py from the sample project, on its last day."; const gone = m === "gone"; label(bring, gone ? "Bring it back" : "Delete it"); $("bring-icon").setAttribute("href", gone ? "#i-back" : "#i-trash");
  };
  const send = (to) => { goal = to; pace = to ? 1 : -1.25; if (!moves) fell = to; if (!to) done = true; };
  bring.addEventListener("click", () => send(fell > 0.5 ? 0 : 1)); wind.addEventListener("input", () => { fell = goal = 1 - wind.value / 1000; if (fell < 0.5) done = true; });
  let seenFall = 0; new IntersectionObserver(([e]) => { if (e.isIntersecting && !seenFall) { seenFall = 1; setTimeout(() => send(1), moves ? 900 : 0); } }, { threshold: 0.5 }).observe(recover);
  parts.push((dt) => {
    const r = recover.getBoundingClientRect(); if (r.top > vh || r.bottom < 0) return; if (fell !== goal) { const d = Math.sign(goal - fell); fell = clamp(fell + (dt * Math.abs(pace) * d) / D); if ((goal - fell) * d <= 0) fell = goal; } 
    if (fell !== fallDrawn) { fallDrawn = fell; wind.value = Math.round((1 - fell) * 1000); drawFall(); say(); }
  });

  // ---------- the app's 3D graph ----------
  const box = $("graph"), card = $("card"); let G3 = null, graphs = null, repo = "orrery", how = "orbit", seenGraph = false, grown = false;
  const aside = () => { if (!G3) return; const w = $("live").clientWidth, h = $("live").clientHeight, c = G3.engine.cam; if (vw > 1080) c.setViewOffset(w, h, -w * (repo === "orrery" && how !== "rope" ? 0.16 : 0.19), -h * 0.01, w, h); else c.clearViewOffset(); };
  const pressed = (sel, key, val) => box.querySelectorAll(sel).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[key] === val)));
  const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const startGraph = async () => {
    const [all, GTM3D] = await Promise.all([import("./graphs.json"), draws()]); graphs = all.default; if (!GTM3D.canDraw()) return box.classList.add("flat");
    G3 = GTM3D.graph($("live"), $("names"), { touched: () => {}, lost: () => box.classList.add("flat"), pick: (p) => { card.hidden = !p; if (!p) return; $("c-text").textContent = p.many > 1 ? `${p.many} commits, up to: ${p.text}` : p.text; $("c-meta").textContent = `${short.format(new Date(p.time * 1000))}${p.author ? `, ${p.author}` : ""}, ${p.id}`; $("c-count").innerHTML = p.merge ? "Merges two lines" : `${p.files} ${p.files === 1 ? "file" : "files"} changed, <em>+${p.adds}</em> <u>−${p.dels}</u>`; } });
    G3.calm(!moves); G3.show(graphs[repo], how); aside();
  };
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !seenGraph) { seenGraph = true; startGraph().catch(() => box.classList.add("flat")); } }, { rootMargin: "900px" }).observe(box);
  new IntersectionObserver(([e]) => { const on = e.isIntersecting; if (G3) { G3.engine.flow = on && moves; } box.dataset.on = on ? "1" : ""; }, { threshold: 0.05 }).observe(box);
  parts.push(() => { if (!grown && G3 && box.dataset.on && box.getBoundingClientRect().top < vh * 0.45) { grown = true; if (moves) { G3.engine.flow = true; G3.grow(); } } });
  box.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || !G3) return; if (b.dataset.repo && b.dataset.repo !== repo) { repo = b.dataset.repo; pressed("[data-repo]", "repo", repo); aside(); G3.show(graphs[repo], how); } else if (b.dataset.layout && b.dataset.layout !== how) { how = b.dataset.layout; pressed("[data-layout]", "layout", how); aside(); G3.arrange(how); } else if (b.id === "grow") { G3.clear(); G3.grow(); } });

  // ---------- screens ----------
  const SCREENS = [["time", "Chronoscope", "Every commit under a lens, with the files as they stood that day."], ["theater", "Theater", "Watch the project grow, file by file."], ["constellation", "Constellation", "The history as a star map. One turn is one month."], ["architecture", "Architecture", "Which files lean on which, now or at any earlier commit."], ["since", "Since then", "Pick a moment and read what happened after it."], ["analytics", "Evolution", "Where the work went, by file and folder."], ["recovery", "Recovery", "Every deleted file, who removed it, and a way to get it back."], ["storyboard", "Storyboard", "The story of a project in pictures, ready to share."]];
  const stack = $("stack"), shots = SCREENS.map(([name, head]) => { const d = document.createElement("div"); d.className = "shot"; d.innerHTML = `<img src="/welcome/${name}-light.webp" alt="${head} in GitTimeMachine" loading="lazy" width="1440" height="900"><img class="dk" src="/welcome/${name}-dark.webp" alt="" loading="lazy" width="1440" height="900">`; stack.append(d); return d; }); let cur = 0, open = !moves;
  const lay = () => { const N = shots.length; shots.forEach((s, i) => { let d = (i - cur + N) % N; const gone = d === N - 1; s.style.zIndex = gone ? N + 1 : N - d; s.style.transform = gone ? "translate3d(0, 14%, 420px) rotateX(-8deg)" : open ? `translate3d(0, ${-d * 6.4}%, ${-d * 165}px)` : `translate3d(0, 60%, ${-d * 20}px) rotateX(24deg)`; s.style.opacity = gone || d > 4 ? 0 : 1; s.style.filter = d && !gone ? `brightness(${1 - d * 0.07})` : ""; s.style.pointerEvents = gone ? "none" : ""; s.ariaHidden = String(d !== 0); s.style.cursor = d ? "pointer" : "grab"; }); $("caption").innerHTML = `<strong>${SCREENS[cur][1]}.</strong> ${SCREENS[cur][2]}`; };
  const turn = (d) => { cur = (cur + d + shots.length) % shots.length; lay(); }; $("prev").addEventListener("click", () => turn(-1)); $("next").addEventListener("click", () => turn(1)); lay();
  let swipe = null, slid = false; stack.addEventListener("pointerdown", (e) => { swipe = e.clientX; slid = false; }); addEventListener("pointerup", (e) => { if (swipe === null) return; const d = e.clientX - swipe; swipe = null; if (Math.abs(d) > 46) { slid = true; turn(d < 0 ? 1 : -1); } }); stack.addEventListener("dragstart", (e) => e.preventDefault());
  shots.forEach((s, i) => s.addEventListener("click", () => { if (!slid && i !== cur) { cur = i; lay(); } })); stack.style.touchAction = "pan-y"; $("screens").addEventListener("keydown", (e) => { if (e.key === "ArrowRight") turn(1); else if (e.key === "ArrowLeft") turn(-1); });
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { open = true; lay(); o.disconnect(); } }, { threshold: 0.25 }).observe(stack);
  $("theme").addEventListener("click", () => { const dark = $("screens").classList.toggle("dark"); $("screens").dataset.ground = dark ? "#0e1013" : "#eff1f3"; $("screens").dataset.ink = dark ? "" : "dark"; $("theme").setAttribute("aria-pressed", String(dark)); $("theme-text").textContent = dark ? "Light theme" : "Dark theme"; $("theme-icon").setAttribute("href", dark ? "#i-sun" : "#i-moon"); ground = ""; });

  // ---------- things it never runs: struck out as they come up ----------
  const never = [...$("never").children]; if (moves) parts.push(() => { for (const l of never) { const t = l.getBoundingClientRect().top; if (t < vh * 1.1 && t > -200) l.style.setProperty("--s", smooth(span(t, vh * 0.8, vh * 0.46))); } });

  // ---------- the repositories in the app ----------
  const list = $("repos"), ask = async (path) => { const r = await fetch(`/api${path}`); if (!r.ok) throw new Error(String(r.status)); return r.json(); }, many = (n, one) => `${n.toLocaleString("en-GB")} ${one}${n === 1 ? "" : "s"}`;
  const row = (r, c) => {
    const li = document.createElement("li"), a = document.createElement("a"), left = document.createElement("span"), name = document.createElement("strong"), small = document.createElement("small"); a.href = `/r/${r.id}/overview`; a.dataset.app = ""; name.textContent = r.name; small.textContent = c.commits ? `${many(c.commits, "commit")}, ${short.format(new Date(c.first * 1000))} to ${short.format(new Date(c.last * 1000))}` : "No commits yet"; left.append(name, small); a.append(left);
    const top = Math.max(1, ...c.bins), n = c.bins.length || 1; a.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 ${n * 4} 30" preserveAspectRatio="none" aria-hidden="true">${c.bins.map((b, k) => `<rect style="--k:${k}" x="${k * 4}" width="3" y="${30 - (b ? 3 + (b / top) * 27 : 1)}" height="${b ? 3 + (b / top) * 27 : 1}" fill="${b ? blend("#8b95ff", "#4fd6ea", k / n) : "#3a444f"}"/>`).join("")}</svg>`); li.append(a); return li;
  };
  ask("/repos").then(async (all) => {
    const ready = all.filter((r) => r.version > 0), some = ready.slice(0, 5), cards = await Promise.all(some.map((r) => ask(`/repos/${r.id}/card`).catch(() => null))); some.forEach((r, i) => { if (cards[i]) list.append(row(r, cards[i])); });
    if (list.children.length) $("y-text").textContent = ready.length > some.length ? `These are the ${some.length} you opened last. There are ${ready.length} in the app.` : "Pick one, and its history opens."; new IntersectionObserver(([e], o) => { if (e.isIntersecting) { list.classList.add("in"); o.disconnect(); } }, { threshold: 0.2 }).observe(list);
  }).catch(() => { /* The buttons lead to the app all the same, and it says what is wrong. */ });

  // ---------- into the app: the ground of the app opens from where one pressed ----------
  const door = document.createElement("div"); door.className = "door"; document.body.append(door);
  document.addEventListener("click", (e) => { const a = e.target.closest("a[data-app]"); if (!a || !moves || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); const r = a.getBoundingClientRect(), x = e.clientX || r.left + r.width / 2, y = e.clientY || r.top + r.height / 2; door.style.left = `${x}px`; door.style.top = `${y}px`; door.style.setProperty("--d", 2 * Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)) / 20 + 1); door.classList.add("open"); setTimeout(() => { location.href = a.href; }, 430); });
  addEventListener("pageshow", () => door.classList.remove("open"));

  // ---------- from the end back to the present ----------
  const veil = document.createElement("div"); veil.style.cssText = "position:fixed;inset:0;z-index:50;background:#07090d;opacity:0;pointer-events:none;transition:opacity .4s"; document.body.append(veil);
  $("today").addEventListener("click", () => { title.setAttribute("tabindex", "-1"); if (!moves) { at.want = 0; when.value = 1000; scrollTo(0, 0); title.focus({ preventScroll: true }); return; } veil.style.opacity = 1; setTimeout(() => { scrollTo({ top: pScroll(ARRIVE), behavior: "instant" }); at.travel = 1; veil.style.opacity = 0; go(0, 6500); title.focus({ preventScroll: true }); }, 420); });

  // ---------- the bar takes the colour of what is under it ----------
  const bar = $("bar"), grounds = [...document.querySelectorAll("[data-ground]")], links = [...bar.querySelectorAll("nav a")]; let ground = "";
  parts.push(() => {
    let now = grounds[0]; for (const s of grounds) if (s.getBoundingClientRect().top <= 40) now = s; const flooded = now === flight && at.iris > 0.82, g = flooded ? "#4fd6ea" : now.dataset.ground, k = `${g}${now.id}`; $("track").style.transform = `scaleX(${scrollY / Math.max(1, root.scrollHeight - vh)})`; if (k === ground) return; ground = k;
    bar.style.setProperty("--g", g); bar.style.setProperty("--i", flooded || now.dataset.ink === "dark" ? "#071217" : "#eef2f6"); for (const a of links) a.toggleAttribute("aria-current", a.hash === `#${now.id}`);
  });

  let sized = 0; const size = () => { vw = innerWidth; vh = innerHeight; if (F) F.size(); if (sized !== fall.clientWidth || Math.abs(fall.height / (fall.width / fall.clientWidth) - fall.clientHeight) > 2) { sized = fall.clientWidth; setFall(); } drawnAt = ""; aside(); };
  addEventListener("resize", size); size(); document.fonts.ready.then(() => { setFall(); drawnAt = ""; }); requestAnimationFrame(frame);
  window.GTMPage = { at, field: () => F, graph: () => G3, graphs: () => graphs };
}
