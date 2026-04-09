// SPREAD · Hidden FX cost detector
// 100% client-side, live mid-market rates from frankfurter.app (free, no key, CORS OK)
(() => {
  "use strict";

  // ---------- CONFIG ----------
  const N8N_WEBHOOK = "https://molecrab-n8n.onrender.com/webhook/lead-magnet-email";

  // Affiliate links — placeholders. Marc can replace with real codes.
  const AFFILIATE_LINKS = {
    wise:    "https://wise.com/invite/?ref=true-rate",      // placeholder
    revolut: "https://revolut.com/referral/?ref=true-rate", // placeholder
    remitly: "https://remitly.com/?ref=true-rate",          // placeholder
  };

  // Currencies frankfurter.app supports (as of 2026)
  const CURRENCIES = [
    { code: "EUR", name: "Euro", flag: "🇪🇺" },
    { code: "USD", name: "US Dollar", flag: "🇺🇸" },
    { code: "GBP", name: "British Pound", flag: "🇬🇧" },
    { code: "CHF", name: "Swiss Franc", flag: "🇨🇭" },
    { code: "JPY", name: "Japanese Yen", flag: "🇯🇵" },
    { code: "AUD", name: "Australian Dollar", flag: "🇦🇺" },
    { code: "CAD", name: "Canadian Dollar", flag: "🇨🇦" },
    { code: "NZD", name: "New Zealand Dollar", flag: "🇳🇿" },
    { code: "SEK", name: "Swedish Krona", flag: "🇸🇪" },
    { code: "NOK", name: "Norwegian Krone", flag: "🇳🇴" },
    { code: "DKK", name: "Danish Krone", flag: "🇩🇰" },
    { code: "PLN", name: "Polish Zloty", flag: "🇵🇱" },
    { code: "CZK", name: "Czech Koruna", flag: "🇨🇿" },
    { code: "HUF", name: "Hungarian Forint", flag: "🇭🇺" },
    { code: "RON", name: "Romanian Leu", flag: "🇷🇴" },
    { code: "BGN", name: "Bulgarian Lev", flag: "🇧🇬" },
    { code: "TRY", name: "Turkish Lira", flag: "🇹🇷" },
    { code: "MXN", name: "Mexican Peso", flag: "🇲🇽" },
    { code: "BRL", name: "Brazilian Real", flag: "🇧🇷" },
    { code: "INR", name: "Indian Rupee", flag: "🇮🇳" },
    { code: "CNY", name: "Chinese Yuan", flag: "🇨🇳" },
    { code: "SGD", name: "Singapore Dollar", flag: "🇸🇬" },
    { code: "HKD", name: "Hong Kong Dollar", flag: "🇭🇰" },
    { code: "KRW", name: "South Korean Won", flag: "🇰🇷" },
    { code: "ZAR", name: "South African Rand", flag: "🇿🇦" },
    { code: "THB", name: "Thai Baht", flag: "🇹🇭" },
    { code: "IDR", name: "Indonesian Rupiah", flag: "🇮🇩" },
    { code: "MYR", name: "Malaysian Ringgit", flag: "🇲🇾" },
    { code: "PHP", name: "Philippine Peso", flag: "🇵🇭" },
    { code: "ILS", name: "Israeli Shekel", flag: "🇮🇱" },
  ];

  // Provider fee structures (effective spread %, fixed fee estimate)
  // Values are conservative estimates based on public pricing 2024-2026.
  // Fixed fee is in source currency and is typical for wire/ACH transfers.
  const PROVIDERS = [
    {
      id: "wise",
      name: "Wise",
      spreadPct: 0.45,  // ~0.4-0.6% mid-market markup
      fixedFee: 1.80,   // flat fee in source currency
      tag: "MEJOR",
      description: "Mid-market + fee transparente",
    },
    {
      id: "revolut",
      name: "Revolut (Premium)",
      spreadPct: 0.60,
      fixedFee: 0,
      description: "Gratis hasta cierto volumen, después 0.5%",
    },
    {
      id: "revolut-free",
      name: "Revolut (Free)",
      spreadPct: 1.00,
      fixedFee: 0,
      description: "Markup de fin de semana incluido",
    },
    {
      id: "remitly",
      name: "Remitly",
      spreadPct: 1.20,
      fixedFee: 3.99,
      description: "Bueno para remesas a países específicos",
    },
    {
      id: "paypal",
      name: "PayPal",
      spreadPct: 3.50,
      fixedFee: 0.30,
      description: "Conveniente, pero spread alto",
    },
    {
      id: "bank",
      name: "Banco tradicional",
      spreadPct: 3.00,
      fixedFee: 25.00,
      description: "Lo que te cobra tu banco. El peor caso típico.",
      tag: "PEOR",
    },
  ];

  // ---------- STATE ----------
  const state = {
    from: "EUR",
    to: "USD",
    amount: 2000,
    midMarket: null,
    ratesUpdated: null,
    perYear: 12,
  };

  // ---------- UI HELPERS ----------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const fmt = (n, digits = 2) => new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
  const fmtInt = (n) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(Math.round(n));

  const toast = (msg) => {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2500);
  };

  function setRateStatus(cls, text) {
    const el = $("#rate-status");
    el.classList.remove("live", "error");
    if (cls) el.classList.add(cls);
    $("#rate-status-text").textContent = text;
  }

  // ---------- INIT SELECTS ----------
  function populateSelects() {
    const fromSel = $("#from");
    const toSel = $("#to");
    const opts = CURRENCIES.map(c => `<option value="${c.code}">${c.flag} ${c.code} · ${c.name}</option>`).join("");
    fromSel.innerHTML = opts;
    toSel.innerHTML = opts;
    fromSel.value = state.from;
    toSel.value = state.to;
  }

  // ---------- FETCH RATES ----------
  async function fetchRate() {
    setRateStatus(null, "cargando…");
    const url = `https://api.frankfurter.app/latest?from=${state.from}&to=${state.to}`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data.rates || !data.rates[state.to]) throw new Error("rate not found");
      state.midMarket = data.rates[state.to];
      state.ratesUpdated = data.date;
      setRateStatus("live", `live · ${data.date}`);
      return true;
    } catch (err) {
      console.warn("Rate fetch failed, using fallback", err);
      setRateStatus("error", "offline · usando fallback");
      // Fallback: approximate rates (rough, for when API fails)
      state.midMarket = getFallbackRate(state.from, state.to);
      state.ratesUpdated = "aprox";
      return false;
    }
  }

  // Hardcoded approximate rates as fallback (rough ballpark, 2025-2026)
  // Only used when the API is unreachable
  const FALLBACK_USD = {
    EUR: 0.92, USD: 1.00, GBP: 0.79, CHF: 0.89, JPY: 149.0, AUD: 1.52,
    CAD: 1.37, NZD: 1.65, SEK: 10.5, NOK: 10.7, DKK: 6.85, PLN: 4.0,
    CZK: 23.0, HUF: 360, RON: 4.6, BGN: 1.8, TRY: 32, MXN: 17.0,
    BRL: 4.9, INR: 83.0, CNY: 7.2, SGD: 1.34, HKD: 7.8, KRW: 1330,
    ZAR: 18.5, THB: 35, IDR: 15500, MYR: 4.7, PHP: 56, ILS: 3.7,
  };
  function getFallbackRate(from, to) {
    if (from === to) return 1;
    const fromUSD = FALLBACK_USD[from] || 1;
    const toUSD = FALLBACK_USD[to] || 1;
    return toUSD / fromUSD;
  }

  // ---------- COMPUTE ----------
  function computePerProvider() {
    const rate = state.midMarket;
    const amount = state.amount;

    return PROVIDERS.map(p => {
      const effectiveRate = rate * (1 - p.spreadPct / 100);
      const amountAfterFee = Math.max(0, amount - p.fixedFee);
      const received = amountAfterFee * effectiveRate;
      const idealReceived = amount * rate;
      const loss = idealReceived - received;
      return { ...p, effectiveRate, received, loss };
    });
  }

  // ---------- RENDER ----------
  function renderMidMarket() {
    $("#mm-from").textContent = state.from;
    $("#mm-to").textContent = state.to;
    $("#mm-rate").textContent = state.midMarket ? fmt(state.midMarket, state.midMarket > 100 ? 2 : 4) : "—";
    $("#mm-updated").textContent = state.ratesUpdated ? `Actualizado: ${state.ratesUpdated}` : "—";
  }

  function renderProviders() {
    if (state.midMarket === null) {
      $("#providers-list").innerHTML = "<div class='fineprint'>Cargando cotizaciones…</div>";
      return;
    }
    const results = computePerProvider();
    // Sort by amount received (desc)
    results.sort((a, b) => b.received - a.received);
    const best = results[0];
    const worst = results[results.length - 1];

    $("#providers-list").innerHTML = results.map((p, idx) => {
      const isBest = p.id === best.id;
      const isWorst = p.id === worst.id;
      const cls = isBest ? "best" : (isWorst ? "worst" : "");
      const lossPct = ((p.loss / (state.amount * state.midMarket)) * 100);
      return `
        <div class="provider ${cls}">
          <div class="provider-badge">${p.id === "bank" ? "🏦" : (idx + 1).toString().padStart(2, "0")}</div>
          <div class="provider-body">
            <div class="provider-name">
              ${p.name}
              ${isBest ? '<span class="provider-tag">MEJOR</span>' : ""}
              ${isWorst ? '<span class="provider-tag">PEOR</span>' : ""}
            </div>
            <div class="provider-meta">
              <span>spread <strong>${fmt(p.spreadPct, 2)}%</strong></span>
              <span>pierdes <strong>${fmt(lossPct, 2)}%</strong></span>
              ${p.fixedFee > 0 ? `<span>fee <strong>${fmt(p.fixedFee, 2)} ${state.from}</strong></span>` : ""}
            </div>
          </div>
          <div class="provider-receive">
            ${fmtInt(p.received)} ${state.to}
          </div>
        </div>
      `;
    }).join("");
  }

  function renderAnnual() {
    if (state.midMarket === null) return;
    const results = computePerProvider();
    const sorted = [...results].sort((a, b) => a.loss - b.loss);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const extraLoss = worst.loss - best.loss;
    const annual = extraLoss * state.perYear;
    $("#ar-amount").textContent = fmtInt(annual);
    $("#ar-currency").textContent = state.to;
    const note = annual > 500
      ? `Con eso ${Math.floor(annual / 50)} comidas decentes al año. O un vuelo.`
      : annual > 100
        ? `Pequeño, pero es dinero que desaparece sin que lo decidas.`
        : `Tu volumen es bajo. Aun así, es tirar dinero.`;
    $("#ar-note").textContent = note;
  }

  function renderAll() {
    renderMidMarket();
    renderProviders();
    renderAnnual();
  }

  // ---------- EVENT WIRING ----------
  async function onInputChange() {
    const newAmount = Number($("#amount").value) || 0;
    const newFrom = $("#from").value;
    const newTo = $("#to").value;
    state.amount = newAmount;

    const corridorChanged = newFrom !== state.from || newTo !== state.to;
    state.from = newFrom;
    state.to = newTo;

    if (corridorChanged) {
      await fetchRate();
    }
    renderAll();
  }

  // ---------- LEAD CAPTURE ----------
  async function submitLead(e) {
    e.preventDefault();
    const email = $("#lead-email").value.trim();
    const status = $("#lead-status");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      status.textContent = "Email no válido";
      status.style.color = "var(--danger)";
      return;
    }
    status.textContent = "Enviando…";
    status.style.color = "var(--muted)";

    const payload = {
      email,
      source: "spread",
      corridor: `${state.from}-${state.to}`,
      amount: state.amount,
      mid_market: state.midMarket,
      per_year: state.perYear,
      timestamp: new Date().toISOString(),
    };

    try {
      const res = await fetch(N8N_WEBHOOK, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        mode: "cors",
      });
      if (res.ok || res.type === "opaque") {
        status.textContent = "✓ Listo. Te avisaré.";
        status.style.color = "var(--success)";
        $("#lead-form").querySelector("button").disabled = true;
        try { localStorage.setItem("spread:lead", JSON.stringify(payload)); } catch (_) {}
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      status.textContent = "⚠️ Error al enviar. Reintenta.";
      status.style.color = "var(--danger)";
      try { localStorage.setItem("spread:lead-retry", JSON.stringify(payload)); } catch (_) {}
    }
  }

  // ---------- SHARE ----------
  function buildShareText() {
    if (state.midMarket === null) return "";
    const results = computePerProvider();
    const sorted = [...results].sort((a, b) => a.loss - b.loss);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const annualLoss = (worst.loss - best.loss) * state.perYear;
    return [
      `Enviando ${state.amount} ${state.from} a ${state.to}:`,
      `· ${best.name}: recibes ${fmtInt(best.received)} ${state.to}`,
      `· ${worst.name}: recibes ${fmtInt(worst.received)} ${state.to}`,
      ``,
      `Con ${state.perYear} transferencias/año pierdo ${fmtInt(annualLoss)} ${state.to} con el peor.`,
      ``,
      `Calculado en SPREAD: ${location.origin}${location.pathname}`,
    ].join("\n");
  }
  async function shareResult() {
    const text = buildShareText();
    if (!text) return;
    if (navigator.share) {
      try { await navigator.share({ title: "SPREAD", text, url: location.href }); } catch (_) {}
    } else {
      copyResult();
    }
  }
  async function copyResult() {
    try {
      await navigator.clipboard.writeText(buildShareText());
      toast("Copiado al portapapeles");
    } catch (_) {
      toast("Copia manualmente");
    }
  }

  // ---------- AFFILIATE LINKS ----------
  function hydrateAffiliate() {
    $$("[data-aff]").forEach(el => {
      const key = el.dataset.aff;
      if (AFFILIATE_LINKS[key]) el.href = AFFILIATE_LINKS[key];
    });
  }

  // ---------- BOOT ----------
  async function init() {
    populateSelects();
    hydrateAffiliate();

    // Debounced amount input
    let amountDebounce;
    $("#amount").addEventListener("input", () => {
      clearTimeout(amountDebounce);
      amountDebounce = setTimeout(() => {
        state.amount = Number($("#amount").value) || 0;
        renderProviders();
        renderAnnual();
      }, 200);
    });

    $("#from").addEventListener("change", onInputChange);
    $("#to").addEventListener("change", onInputChange);

    $("#per-year").addEventListener("input", (e) => {
      state.perYear = Number(e.target.value);
      $("#per-year-out").textContent = state.perYear;
      renderAnnual();
    });
    $("#per-year-out").textContent = state.perYear;

    $("#lead-form").addEventListener("submit", submitLead);
    $("#share-btn").addEventListener("click", shareResult);
    $("#copy-btn").addEventListener("click", copyResult);

    await fetchRate();
    renderAll();
  }

  init();
})();
