// ============================================================
// MAIN — updates filter, photos, subscribe, analytics, forms
// ============================================================

(function () {
  "use strict";

  /* ---------- Links to a section: photos above it load late and push it down, so stay on it until the visitor moves ---------- */
  const holdSection = () => {
    const el = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!el || !("ResizeObserver" in window)) return;
    let first = true;
    const ro = new ResizeObserver(() => { if (first) first = false; else el.scrollIntoView({ behavior: "instant" }); });
    const stop = () => ro.disconnect();
    ro.observe(document.body);
    ["touchstart", "wheel", "keydown", "pointerdown"].forEach((e) => addEventListener(e, stop, { once: true, passive: true }));
    setTimeout(stop, 5000);
  };
  holdSection();
  addEventListener("hashchange", holdSection);

  /* ---------- Impact map: draws itself once it is on screen ---------- */
  document.querySelectorAll(".map").forEach((map) => {
    if (!("IntersectionObserver" in window)) return map.classList.add("is-on");
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) { io.disconnect(); map.classList.add("is-on"); } }, { threshold: 0.35 });
    io.observe(map.querySelector("svg")); // .map itself is display:contents, it has no box
  });

  /* ---------- Sending the forms ---------- */
  const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbx-7_bQwvm407DKi0c2EkBtoyVnK6eZbVilCd8vu3LpPFIqsLMiaDjwZQEk0cFqRRc/exec"; // Google Apps Script web app; while empty, falls back to email
  const TURNSTILE_KEY = "0x4AAAAAAGBjiXH6-nuFCg-d"; // Cloudflare Turnstile site key (public by design)
  // Cloudflare's check loads only when someone is about to send something, once per page
  const tsQueue = [];
  function captcha(form, slot) {
    if (!TURNSTILE_KEY || form.dataset.ts !== undefined) return;
    form.dataset.ts = "";
    const render = () => { form.dataset.ts = turnstile.render(form.querySelector(slot), { sitekey: TURNSTILE_KEY, appearance: "interaction-only", language: "auto" }); };
    if (window.turnstile) return render();
    tsQueue.push(render);
    if (tsQueue.length > 1) return;
    window.onTurnstile = () => tsQueue.forEach((f) => f());
    const sc = document.createElement("script");
    sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstile";
    sc.async = true;
    document.head.append(sc);
  }
  const t = (k) => (I18N[document.documentElement.lang] || I18N.en)[k] || I18N.en[k];
  const token = (form) => form.querySelector("[name='cf-turnstile-response']")?.value || "";
  const resetCaptcha = (form) => { if (form.dataset.ts) turnstile.reset(form.dataset.ts); };
  // a plain form post (no custom headers) so Apps Script answers without a CORS preflight
  // and a time limit, so a dead connection ends in the error message and not in an endless "Sending…"
  const ask = (url, options, seconds) => {
    const stop = new AbortController(), clock = setTimeout(() => stop.abort(), seconds * 1000);
    return fetch(url, { ...options, signal: stop.signal }).then((r) => r.json()).finally(() => clearTimeout(clock));
  };
  // Cloudflare may need a few seconds to give its code: wait for it, up to 10 s, before sending
  const coded = async (form) => { for (let i = 0; i < 40 && !token(form); i++) await new Promise((ok) => setTimeout(ok, 250)); return token(form); };
  const send = async (form, fields) => {
    fields["cf-turnstile-response"] = await coded(form);
    const r = await ask(SCRIPT_URL, { method: "POST", body: new URLSearchParams(fields) }, 25);
    if (!r.ok) throw r;
    return r;
  };

  /* ---------- Calendar: past activities hide from the short lists and fade in the year grid; dates and months follow the visitor's language ---------- */
  const today = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
  document.querySelectorAll("#agenda .agenda-list [data-end]").forEach((li) => { if (li.dataset.end < today) li.hidden = true; });
  const agenda = document.getElementById("agenda");
  if (agenda && !agenda.querySelector(".agenda-list li:not([hidden])")) agenda.querySelector(".agenda-list").hidden = true;
  document.querySelectorAll(".month__acts li").forEach((a) => a.classList.toggle("is-gone", a.dataset.end < today));
  document.querySelectorAll(".cal__d").forEach((d) => { d.classList.toggle("is-gone", d.dataset.day < today); d.classList.toggle("is-today", d.dataset.day === today); });
  document.querySelectorAll(".month").forEach((m) => m.classList.toggle("is-now", m.dataset.month === today.slice(0, 7)));
  const nextUp = document.getElementById("nextUp");
  const next = nextUp && [...nextUp.querySelectorAll("a[data-end]")].find((a) => a.dataset.end >= today);
  if (next) { next.hidden = false; nextUp.hidden = false; }
  const dateRanges = () => {
    const lang = document.documentElement.lang;
    document.querySelectorAll(".agenda__date:not(.agenda__date--days)").forEach((t) => {
      const d = (s) => new Date(s + "T12:00:00");
      try { t.textContent = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long" }).formatRange(d(t.dataset.start), d(t.dataset.end)); }
      catch (e) { /* older browsers keep the date written at build time */ }
    });
    // weekday initials, Monday first (2024-01-01 was a Monday)
    document.querySelectorAll(".cal__wd").forEach((w) => { w.textContent = new Date(2024, 0, Number(w.dataset.wd)).toLocaleDateString(lang, { weekday: "narrow" }); });
    document.querySelectorAll(".agenda__date--days").forEach((t) => {
      const d = (s) => new Date(s + "T12:00:00");
      try { t.textContent = new Intl.DateTimeFormat(lang, { day: "numeric" }).formatRange(d(t.dataset.start), d(t.dataset.end)); } catch (e) {}
    });
    document.querySelectorAll(".month__name").forEach((h) => {
      const name = new Date(h.dataset.month + "-15T12:00:00").toLocaleDateString(lang, { month: "long" });
      h.textContent = name.charAt(0).toUpperCase() + name.slice(1);
    });
  };
  dateRanges();
  document.addEventListener("langchange", dateRanges);

  /* ---------- Updates: 12 at a time (long pages froze some phones), filter by kind ---------- */
  const chips = document.getElementById("blogFilter");
  const grid = document.getElementById("blogGrid");
  const more = document.getElementById("blogMore");
  if (grid && more) {
    const cards = [...grid.querySelectorAll(".card")];
    let shown = 12, kind = "";
    const render = () => {
      const match = cards.filter((c) => !kind || c.dataset.kind === kind);
      cards.forEach((c) => { c.hidden = true; });
      match.slice(0, shown).forEach((c) => { c.hidden = false; });
      more.hidden = match.length <= shown;
    };
    more.addEventListener("click", () => { shown += 12; render(); });
    chips?.addEventListener("click", (e) => {
      if (e.target.dataset.kind === undefined) return;
      kind = e.target.dataset.kind; shown = 12;
      chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === e.target));
      render();
    });
    render();
  }

  /* ---------- Photos: on phones a gallery is a strip to swipe, with its position and arrows underneath ---------- */
  // calls back with the index of the slide in view; returns a function that moves n slides
  const strip = (track, onMove) => {
    const slides = track.children;
    const at = () => { // the slide whose middle is nearest to the middle of the strip
      const mid = track.scrollLeft + track.clientWidth / 2;
      const off = [...slides].map((s) => Math.abs(s.offsetLeft - track.offsetLeft + s.offsetWidth / 2 - mid));
      return off.indexOf(Math.min(...off));
    };
    const go = (i, behavior = "smooth") => { const s = slides[Math.max(0, Math.min(i, slides.length - 1))]; if (s) track.scrollTo({ left: s.offsetLeft - track.offsetLeft - (track.clientWidth - s.offsetWidth) / 2, behavior }); };
    track.addEventListener("scroll", () => onMove(at()), { passive: true });
    return { at, go };
  };
  document.querySelectorAll(".gallery").forEach((g) => {
    const n = g.children.length;
    if (n < 2) return;
    const bar = document.createElement("div");
    bar.className = "gallery__bar" + (g.classList.contains("wrap") ? " wrap" : "");
    bar.innerHTML = `<button type="button" aria-label="Foto anterior">‹</button><span></span><button type="button" aria-label="Foto siguiente">›</button>`;
    const [prev, pos, next] = bar.children;
    const show = (i) => { pos.textContent = `${i + 1} / ${n}`; bar.style.setProperty("--p", (i + 1) / n); prev.disabled = i === 0; next.disabled = i === n - 1; };
    const s = strip(g, show);
    prev.addEventListener("click", () => s.go(s.at() - 1));
    next.addEventListener("click", () => s.go(s.at() + 1));
    show(0);
    g.after(bar);
  });

  /* ---------- Photo lightbox: opens on the photo tapped and swipes through the others of the same page ---------- */
  const lightbox = document.getElementById("lightbox");
  const lbTrack = lightbox?.querySelector(".lightbox__track");
  let lbPhotos = [];
  const lbShow = (i) => {
    const d = lbPhotos[i]?.dataset;
    if (!d) return;
    lightbox.querySelector("p").textContent = (document.documentElement.lang === "es" && d.captionEs) || d.caption || "";
    lightbox.querySelector("nav span").textContent = `${i + 1} / ${lbPhotos.length}`;
  };
  const lb = lightbox && strip(lbTrack, lbShow);
  document.querySelectorAll("[data-zoom]").forEach((p) => { p.tabIndex = 0; p.setAttribute("role", "button"); });
  document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-zoom]")) { e.preventDefault(); e.target.click(); } });
  document.addEventListener("click", (e) => {
    const step = e.target.closest("#lightbox [data-step]");
    if (step) return lb.go(lb.at() + Number(step.dataset.step));
    if (e.target.closest("#lightbox")) return lightbox.close();
    if (!e.target.matches("[data-zoom]")) return;
    lbPhotos = [...(e.target.closest(".post, .gallery") || e.target.parentElement).querySelectorAll("[data-zoom]")].filter((p) => p.offsetParent);
    const i = lbPhotos.indexOf(e.target);
    lbTrack.replaceChildren(...lbPhotos.map((p, k) => Object.assign(new Image(), { loading: Math.abs(k - i) < 2 ? "eager" : "lazy", alt: p.alt, src: p.dataset.zoom || p.src })));
    lightbox.classList.toggle("is-single", lbPhotos.length < 2);
    lightbox.showModal();
    lb.go(i, "instant");
    lbShow(i);
  });
  lightbox?.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); lb.go(lb.at() + d); } });

  /* ---------- Subscribe + analytics. Both IDs are public by design. ---------- */
  const ANALYTICS_ID = "525c73d1-9c99-4be5-af16-321fc4eefe73"; // Umami website id; while empty, nothing is loaded

  // /baja/?t=… (link in every email): asks the Google script to mark the subscriber as unsubscribed
  const unsub = document.getElementById("unsub");
  if (unsub) {
    const tok = new URLSearchParams(location.search).get("t") || "";
    const show = (ok) => {
      const h = unsub.querySelector("h1");
      h.dataset.i18n = ok ? "unsub.title" : "unsub.title_no";
      h.textContent = (I18N[document.documentElement.lang] || I18N.en)[h.dataset.i18n];
      unsub.querySelector(ok ? ".unsub__ok" : ".unsub__no").hidden = false;
    };
    if (!SCRIPT_URL || !tok) show(false);
    else ask(`${SCRIPT_URL}?baja=${encodeURIComponent(tok)}`, {}, 25).then((r) => show(r.ok), () => show(false));
  }

  const subForm = document.getElementById("subscribeForm");
  if (subForm) {
    subForm.EMAIL.addEventListener("focus", () => captcha(subForm, ".subscribe__captcha"), { once: true });
    subForm.addEventListener("submit", function (e) {
      e.preventDefault();
      const lang = document.documentElement.lang;
      if (!SCRIPT_URL) {
        window.location.href = `mailto:iglesiabautistaved@gmail.com?subject=Subscribe&body=${encodeURIComponent("Please add me to the ministry updates: " + subForm.EMAIL.value)}`;
        return;
      }
      const note = document.getElementById("subscribeNote");
      const say = (key) => { note.removeAttribute("data-i18n"); note.textContent = (I18N[lang] || I18N.en)[key]; };
      const btn = subForm.querySelector("button[type=submit]");
      btn.disabled = true;
      send(subForm, { type: "subscribe", email: subForm.EMAIL.value, website: subForm.website.value, lang })
        .then(() => { say("subscribe.done"); subForm.reset(); window.umami?.track("subscribe"); })
        .catch(() => { say("subscribe.error"); btn.disabled = false; resetCaptcha(subForm); });
    });
  }

  if (ANALYTICS_ID) {
    const s = document.createElement("script");
    s.defer = true;
    s.src = "https://cloud.umami.is/script.js";
    s.dataset.websiteId = ANALYTICS_ID;
    s.dataset.doNotTrack = "true";
    s.dataset.excludeSearch = "true"; // addresses are counted without what follows the "?"
    s.dataset.domains = "ved-ministry.github.io"; // visits from local copies or previews are not counted
    document.head.append(s);
    // one event per section reached = how far people scroll
    const seen = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        window.umami?.track("section", { id: entry.target.id });
        seen.unobserve(entry.target);
      });
    }, { rootMargin: "-50% 0px" });
    document.querySelectorAll("section[id]").forEach((el) => seen.observe(el));
    document.querySelectorAll("video").forEach((v) => v.addEventListener("play", () => window.umami?.track("video", { src: v.src.split("/").pop() }), { once: true }));
  }

  /* ---------- /escribenos/: prayer, home visit, sign-up or question. If it cannot be sent, the same text is offered as an email ---------- */
  const form = document.getElementById("askForm");
  if (form) {
    const q = new URLSearchParams(location.search), want = [...form.para].find((r) => r.value === q.get("para"));
    if (want) want.checked = true;
    if (q.get("mensaje")) form.mensaje.value = q.get("mensaje");
    const sync = () => {
      const kind = form.para.value;
      form.querySelectorAll("[data-for]").forEach((el) => { el.hidden = !el.dataset.for.split(" ").includes(kind); });
      form.lugar.required = kind === "visita";
      form.mensaje.required = kind !== "visita";
      form.nombre.required = form.contacto.required = kind !== "oracion";
    };
    sync();
    form.addEventListener("change", (e) => { // phone keyboards leave a space after the email
      if (e.target.matches("[type=text], textarea")) e.target.value = e.target.value.trim();
      form.contacto.setCustomValidity("");
      sync();
    });
    form.contacto.addEventListener("invalid", () => { if (form.contacto.validity.patternMismatch) form.contacto.setCustomValidity(t("ask.bad_contact")); });
    form.contacto.addEventListener("input", () => form.contacto.setCustomValidity(""));
    captcha(form, ".gf__captcha");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = form.querySelector("button[type=submit]"), label = btn.firstElementChild, err = form.querySelector(".gf__err");
      const fields = Object.fromEntries(new FormData(form));
      if (fields.para !== "visita") delete fields.lugar;
      if (fields.para !== "oracion") delete fields.compartir;
      err.hidden = true;
      btn.disabled = true;
      label.textContent = t("ask.sending");
      try {
        await send(form, { ...fields, type: "pedido", lang: document.documentElement.lang });
        const box = form.querySelector(".gf__thanks"), name = fields.nombre.trim().split(" ")[0];
        box.querySelector(".gf__who").textContent = name ? ", " + name : "";
        form.classList.add("is-thanked");
        box.hidden = false;
        box.focus({ preventScroll: true });
        scrollTo({ top: 0, behavior: "smooth" });
        window.umami?.track("ask", { para: fields.para });
      } catch (x) {
        const kind = form.querySelector("[name=para]:checked + span").textContent;
        const body = [fields.mensaje, fields.lugar, fields.nombre, fields.contacto, fields.compartir && t("ask.share")].filter(Boolean).join("\n");
        err.querySelector("a").href = `mailto:iglesiabautistaved@gmail.com?subject=${encodeURIComponent(kind)}&body=${encodeURIComponent(body)}`;
        err.hidden = false;
        btn.disabled = false;
        label.textContent = t("ask.send");
        resetCaptcha(form);
      }
    });
  }
})();
