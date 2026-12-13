/* ============================================================================
   ARTEMIS — MAIN APP LOGIC
   ============================================================================ */

// 1-LINE QA KILL SWITCH:
// Flip this to false when you're done testing all 12 palettes on your phone.
const ENABLE_QA = true;

(function () {
  'use strict';

  const Astro = window.ArtemisAstro;
  const ROAST_STORAGE_KEY = 'artemis_roast_memory_v1';

  let CHART = null;
  let COPY = null;

  const state = {
    alertMode: 'now',     // 'now' | '3day'
    cardIndex: 0,
    cards: [],
    qaOffsetHours: 0,
    qaSignOverride: null,
    qaPhaseOverride: null
  };

  /* --------------------------------------------------------------------------
     1. DATA LOADING (Reads data/chart.json & data/copy.json)
     -------------------------------------------------------------------------- */
  async function loadData() {
    const [chartRes, copyRes] = await Promise.all([
      fetch('./data/chart.json', { cache: 'no-cache' }),
      fetch('./data/copy.json', { cache: 'no-cache' })
    ]);
    if (!chartRes.ok || !copyRes.ok) {
      throw new Error('Could not load data/chart.json or data/copy.json');
    }
    CHART = await chartRes.json();
    COPY = await copyRes.json();
  }

  /* --------------------------------------------------------------------------
     2. SMART ROAST LOCKING (1 consistent roast per transit, rotates next hit)
     -------------------------------------------------------------------------- */
  function readRoastMemory() {
    try {
      const raw = localStorage.getItem(ROAST_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            events: parsed.events || {},
            cursors: parsed.cursors || {}
          };
        }
      }
    } catch (_) {}
    return { events: {}, cursors: {} };
  }

  function writeRoastMemory(mem) {
    try {
      // Prune events older than ~45 days to keep localStorage tiny
      const cutoffHour = Math.floor((Date.now() - 45 * 86400000) / 3600000);
      for (const key of Object.keys(mem.events)) {
        const parts = key.split(':');
        const hr = Number(parts[2]);
        if (!Number.isNaN(hr) && hr < cutoffHour) {
          delete mem.events[key];
        }
      }
      localStorage.setItem(ROAST_STORAGE_KEY, JSON.stringify(mem));
    } catch (_) {}
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function getOneLinerForEvent(triggerId, aspectKey, eventKey) {
    const bank = COPY.oneLiners || {};
    let list = (bank[triggerId] && bank[triggerId][aspectKey])
      || (bank._fallback && bank._fallback[aspectKey])
      || ["the moon is doing something weird to your chart right now."];

    // Support either an array of strings or a single string if edited manually
    if (typeof list === 'string') list = [list];
    if (!Array.isArray(list) || list.length === 0) {
      return "the moon is doing something weird to your chart right now.";
    }
    if (list.length === 1) return list[0];

    const comboKey = `${triggerId}:${aspectKey}`;
    try {
      const mem = readRoastMemory();
      if (typeof mem.events[eventKey] === 'number') {
        return list[mem.events[eventKey] % list.length];
      }
      const nextIdx = typeof mem.cursors[comboKey] === 'number' ? mem.cursors[comboKey] : 0;
      const chosenIdx = nextIdx % list.length;
      mem.events[eventKey] = chosenIdx;
      mem.cursors[comboKey] = nextIdx + 1;
      writeRoastMemory(mem);
      return list[chosenIdx];
    } catch (_) {
      return list[hashString(eventKey) % list.length];
    }
  }

  /* --------------------------------------------------------------------------
     3. 8 GEOMETRIC MOON PHASE SVGS (Northern Hemisphere: Waxing = Lit Right)
     -------------------------------------------------------------------------- */
  function renderMoonSVG(phaseId) {
    const svg = document.getElementById('moonSvg');
    let inner = '';

    switch (phaseId) {
      case 'new':
        inner = `<circle cx="100" cy="100" r="100" class="moon-dark" />`;
        break;
      case 'waxing_crescent':
        inner = `
          <circle cx="100" cy="100" r="100" class="moon-dark" />
          <path d="M 100 0 A 100 100 0 0 1 100 200 A 48 100 0 0 0 100 0 Z" class="moon-light" />
        `;
        break;
      case 'first_quarter':
        inner = `
          <circle cx="100" cy="100" r="100" class="moon-dark" />
          <path d="M 100 0 A 100 100 0 0 1 100 200 Z" class="moon-light" />
        `;
        break;
      case 'waxing_gibbous':
        inner = `
          <circle cx="100" cy="100" r="100" class="moon-light" />
          <path d="M 100 0 A 100 100 0 0 0 100 200 A 48 100 0 0 1 100 0 Z" class="moon-dark" />
        `;
        break;
      case 'full':
        inner = `<circle cx="100" cy="100" r="100" class="moon-light" />`;
        break;
      case 'waning_gibbous':
        inner = `
          <circle cx="100" cy="100" r="100" class="moon-light" />
          <path d="M 100 0 A 100 100 0 0 1 100 200 A 48 100 0 0 0 100 0 Z" class="moon-dark" />
        `;
        break;
      case 'last_quarter':
        inner = `
          <circle cx="100" cy="100" r="100" class="moon-dark" />
          <path d="M 100 0 A 100 100 0 0 0 100 200 Z" class="moon-light" />
        `;
        break;
      case 'waning_crescent':
        inner = `
          <circle cx="100" cy="100" r="100" class="moon-dark" />
          <path d="M 100 0 A 100 100 0 0 0 100 200 A 48 100 0 0 1 100 0 Z" class="moon-light" />
        `;
        break;
    }

    svg.innerHTML = inner;
  }

  function ordinalSuffix(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  /* --------------------------------------------------------------------------
     4. MAIN RENDER
     -------------------------------------------------------------------------- */
  function getEffectiveDate() {
    return new Date(Date.now() + state.qaOffsetHours * 3600 * 1000);
  }

  function updateThemeColor(sign) {
    document.documentElement.setAttribute('data-sign', sign);
    document.getElementById('appRoot').setAttribute('data-sign', sign);

    const meta = document.getElementById('themeColorMeta');
    const bg = CHART.palettes && CHART.palettes[sign] && CHART.palettes[sign].bg;
    if (meta && bg) {
      meta.setAttribute('content', bg);
    }
  }

  function renderApp() {
    const date = getEffectiveDate();
    const astro = Astro.getMoonState(date, COPY.phases, CHART.wholeSignFirstHouseSign);

    const displaySign = (ENABLE_QA && state.qaSignOverride) ? state.qaSignOverride : astro.sign;
    const displaySignIdx = Astro.SIGNS.indexOf(displaySign);
    const firstHouseIdx = Math.max(0, Astro.SIGNS.indexOf((CHART.wholeSignFirstHouseSign || 'taurus').toLowerCase()));
    const displayHouse = ((displaySignIdx - firstHouseIdx + 12) % 12) + 1;
    const displayPhase = (ENABLE_QA && state.qaPhaseOverride)
      ? COPY.phases.find(p => p.id === state.qaPhaseOverride) || astro.phase
      : astro.phase;

    updateThemeColor(displaySign);

    // Header Owner & Date (dd/mm/yyyy)
    if (CHART.owner) {
      const nameEl = document.getElementById('ownerNameDisplay');
      const locEl = document.getElementById('ownerLocationDisplay');
      if (nameEl) nameEl.textContent = CHART.owner.name;
      if (locEl) locEl.textContent = CHART.owner.location;
    }
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    document.getElementById('dateDisplay').textContent = `${dd}/${mm}/${yyyy}`;

    // Moon SVG & Highlight Bars
    renderMoonSVG(displayPhase.id);
    document.getElementById('phaseWord1').textContent = displayPhase.w1;
    document.getElementById('phaseWord2').textContent = displayPhase.w2;
    document.getElementById('illuminationDisplay').textContent = `illumination: ${astro.illumination}%`;
    document.getElementById('signDisplay').textContent = displaySign;
    document.getElementById('houseDegreeDisplay').textContent =
      `${ordinalSuffix(displayHouse)} HOUSE, ${astro.degreeFormatted}`;

    // Phase Vibe Blurb with P / S / H inverted pills
    const signBlurb = (COPY.signs && COPY.signs[displaySign]) || '';
    const houseBlurb = (COPY.houses && COPY.houses[String(displayHouse)]) || '';
    const vibeHtml =
      `<span class="vibe-pill">P</span>${displayPhase.blurb}` +
      `<span class="vibe-sep">+</span>` +
      `<span class="vibe-pill">S</span>${signBlurb}` +
      `<span class="vibe-sep">+</span>` +
      `<span class="vibe-pill">H</span>${houseBlurb}`;
    document.getElementById('phaseVibeDisplay').innerHTML = vibeHtml;

    // Aspect Alerts (NOW vs 3-DAY)
    if (state.alertMode === 'now') {
      const active = Astro.getActiveAspects(date, CHART.natalTriggers, CHART.maxOrbNow || 3.0);
      if (active.length === 0) {
        const quietMsg = (COPY.quietSky || 'No direct hits right now — just the Moon hanging out in your {house} house.')
          .replace('{house}', ordinalSuffix(displayHouse));
        state.cards = [{
          metaLeft: `MOON IN ${displaySign.toUpperCase()} · ${displayHouse}H`,
          timingLabel: 'QUIET SKY',
          subtitle: '',
          roast: quietMsg
        }];
      } else {
        state.cards = active.map(h => ({
          metaLeft: `MOON ${h.aspect.symbol} ${h.trigger.label} · ${h.trigger.house}H`,
          timingLabel: h.timingLabel,
          subtitle: h.trigger.subtitle,
          roast: getOneLinerForEvent(h.trigger.id, h.aspect.key, h.eventKey)
        }));
      }
    } else {
      const forecast = Astro.getForecastAspects(date, CHART.natalTriggers, 72);
      if (forecast.length === 0) {
        state.cards = [{
          metaLeft: 'NEXT 72 HOURS',
          timingLabel: 'CLEAR',
          subtitle: '',
          roast: 'No exact hits over the next 3 days. Enjoy the peace.'
        }];
      } else {
        state.cards = forecast.map(h => ({
          metaLeft: `MOON ${h.aspect.symbol} ${h.trigger.label} · ${h.trigger.house}H`,
          timingLabel: h.timingLabel,
          subtitle: h.trigger.subtitle,
          roast: getOneLinerForEvent(h.trigger.id, h.aspect.key, h.eventKey)
        }));
      }
    }

    if (state.cardIndex >= state.cards.length) state.cardIndex = 0;
    renderCards();
    if (ENABLE_QA) updateQAStatus(date, astro);
  }

  function renderCards() {
    const track = document.getElementById('cardTrack');
    const footer = document.getElementById('carouselFooter');

    track.innerHTML = state.cards.map(c => `
      <article class="alert-card">
        <div>
          <div class="card-meta-row">
            <span>${c.metaLeft}</span>
            <span class="card-timing">${c.timingLabel}</span>
          </div>
          ${c.subtitle ? `<div class="card-subtag">${c.subtitle}</div>` : ''}
        </div>
        <div class="card-body">
          <p class="card-roast">${c.roast}</p>
        </div>
      </article>
    `).join('');

    track.style.transform = `translateX(-${state.cardIndex * 100}%)`;

    const total = state.cards.length;
    if (total <= 1) {
      footer.innerHTML = `<span class="dot-btn active" aria-hidden="true"></span>`;
    } else if (total <= 8) {
      footer.innerHTML = state.cards.map((_, i) => `
        <button class="dot-btn ${i === state.cardIndex ? 'active' : ''}" data-dot="${i}" type="button" aria-label="Go to alert ${i + 1}"></button>
      `).join('');
    } else {
      const maxDots = 7;
      const start = Math.max(0, Math.min(state.cardIndex - 3, total - maxDots));
      let html = '';
      for (let i = start; i < start + maxDots; i++) {
        html += `<button class="dot-btn ${i === state.cardIndex ? 'active' : ''}" data-dot="${i}" type="button" aria-label="Go to alert ${i + 1}"></button>`;
      }
      html += `<span class="deck-counter">${state.cardIndex + 1}/${total}</span>`;
      footer.innerHTML = html;
    }

    footer.querySelectorAll('[data-dot]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cardIndex = Number(btn.getAttribute('data-dot'));
        renderCards();
      });
    });
  }

  function stepCard(dir) {
    if (state.cards.length <= 1) return;
    state.cardIndex = (state.cardIndex + dir + state.cards.length) % state.cards.length;
    renderCards();
  }

  /* --------------------------------------------------------------------------
     5. INTERACTIONS (TOGGLE, SWIPE, TAP, KEYBOARD)
     -------------------------------------------------------------------------- */
  function bindCoreInteractions() {
    const btnNow = document.getElementById('btnNow');
    const btn3Day = document.getElementById('btn3Day');

    btnNow.addEventListener('click', () => {
      state.alertMode = 'now';
      state.cardIndex = 0;
      btnNow.classList.add('active');
      btnNow.setAttribute('aria-selected', 'true');
      btn3Day.classList.remove('active');
      btn3Day.setAttribute('aria-selected', 'false');
      renderApp();
    });

    btn3Day.addEventListener('click', () => {
      state.alertMode = '3day';
      state.cardIndex = 0;
      btn3Day.classList.add('active');
      btn3Day.setAttribute('aria-selected', 'true');
      btnNow.classList.remove('active');
      btnNow.setAttribute('aria-selected', 'false');
      renderApp();
    });

    document.getElementById('tapPrev').addEventListener('click', () => stepCard(-1));
    document.getElementById('tapNext').addEventListener('click', () => stepCard(1));

    let touchStartX = 0;
    let touchStartY = 0;
    const alertsBox = document.getElementById('alertsBox');
    alertsBox.addEventListener('touchstart', (e) => {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }, { passive: true });

    alertsBox.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) {
        stepCard(dx < 0 ? 1 : -1);
      }
    }, { passive: true });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') stepCard(1);
      if (e.key === 'ArrowLeft') stepCard(-1);
    });
  }

  /* --------------------------------------------------------------------------
     6. QA / PREVIEW DRAWER — SAFE TO DELETE WHEN DONE TESTING
     -------------------------------------------------------------------------- */
  function initQAControls() {
    const qaFab = document.getElementById('qaFabBtn');
    const qaDrawer = document.getElementById('qaDrawer');
    const qaBackdrop = document.getElementById('qaBackdrop');
    const starBtn = document.getElementById('starTrigger');

    if (!ENABLE_QA) {
      if (qaFab) qaFab.remove();
      if (qaDrawer) qaDrawer.remove();
      if (qaBackdrop) qaBackdrop.remove();
      if (starBtn) {
        starBtn.removeAttribute('title');
        starBtn.style.cursor = 'default';
      }
      return;
    }

    function openQA() {
      qaDrawer.classList.add('open');
      qaBackdrop.classList.add('open');
    }
    function closeQA() {
      qaDrawer.classList.remove('open');
      qaBackdrop.classList.remove('open');
    }

    qaFab.addEventListener('click', openQA);
    document.getElementById('qaCloseBtn').addEventListener('click', closeQA);
    qaBackdrop.addEventListener('click', closeQA);

    let starTapCount = 0;
    let starTapTimer = null;
    starBtn.addEventListener('click', () => {
      starTapCount++;
      clearTimeout(starTapTimer);
      if (starTapCount >= 3) {
        starTapCount = 0;
        openQA();
      } else {
        starTapTimer = setTimeout(() => { starTapCount = 0; }, 500);
      }
    });

    const signGrid = document.getElementById('qaSignGrid');
    signGrid.innerHTML = Astro.SIGNS.map(s =>
      `<button class="qa-chip" data-qa-sign="${s}" type="button">${s}</button>`
    ).join('');

    signGrid.querySelectorAll('[data-qa-sign]').forEach(btn => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-qa-sign');
        state.qaSignOverride = (state.qaSignOverride === val) ? null : val;
        syncQAChips();
        renderApp();
      });
    });

    const phaseGrid = document.getElementById('qaPhaseGrid');
    phaseGrid.innerHTML = COPY.phases.map(p =>
      `<button class="qa-chip" data-qa-phase="${p.id}" type="button">${p.w1} ${p.w2}</button>`
    ).join('');

    phaseGrid.querySelectorAll('[data-qa-phase]').forEach(btn => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-qa-phase');
        state.qaPhaseOverride = (state.qaPhaseOverride === val) ? null : val;
        syncQAChips();
        renderApp();
      });
    });

    document.querySelectorAll('[data-scrub]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hrs = Number(btn.getAttribute('data-scrub'));
        state.qaOffsetHours = (hrs === 0) ? 0 : state.qaOffsetHours + hrs;
        state.qaSignOverride = null;
        state.qaPhaseOverride = null;
        syncQAChips();
        renderApp();
      });
    });

    document.getElementById('qaModeLive').addEventListener('click', resetLive);
    document.getElementById('qaModeReset').addEventListener('click', resetLive);
  }

  function resetLive() {
    state.qaOffsetHours = 0;
    state.qaSignOverride = null;
    state.qaPhaseOverride = null;
    syncQAChips();
    renderApp();
  }

  function syncQAChips() {
    const isLive = state.qaOffsetHours === 0 && !state.qaSignOverride && !state.qaPhaseOverride;
    const liveBtn = document.getElementById('qaModeLive');
    if (liveBtn) liveBtn.classList.toggle('active', isLive);

    document.querySelectorAll('[data-qa-sign]').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-qa-sign') === state.qaSignOverride);
    });
    document.querySelectorAll('[data-qa-phase]').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-qa-phase') === state.qaPhaseOverride);
    });
  }

  function updateQAStatus(date, astro) {
    const status = document.getElementById('qaStatusText');
    if (!status) return;
    const isLive = state.qaOffsetHours === 0 && !state.qaSignOverride && !state.qaPhaseOverride;
    status.innerHTML = isLive
      ? `<strong>LIVE TIME</strong><br>Astro: ${astro.sign} ${astro.degreeFormatted} · ${astro.phase.w1} ${astro.phase.w2}`
      : `<strong>QA PREVIEW</strong> (offset: ${state.qaOffsetHours >= 0 ? '+' : ''}${state.qaOffsetHours}h)<br>Sim: ${date.toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
  }

  /* --------------------------------------------------------------------------
     7. PWA SERVICE WORKER & LIFECYCLE BOOT
     -------------------------------------------------------------------------- */
  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  window.addEventListener('DOMContentLoaded', async () => {
    try {
      await loadData();
    } catch (err) {
      document.getElementById('phaseVibeDisplay').textContent =
        'open with VS Code Live Server (or GitHub Pages) so artemis can read data/*.json';
      console.error('artemis:', err);
      return;
    }

    bindCoreInteractions();
    initQAControls();
    renderApp();
    registerServiceWorker();

    // Refresh every 60s when in live mode
    setInterval(() => {
      if (state.qaOffsetHours === 0 && !state.qaSignOverride && !state.qaPhaseOverride) {
        renderApp();
      }
    }, 60000);

    // Refresh immediately when returning to artemis from iOS Home Screen / background
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.qaOffsetHours === 0 && !state.qaSignOverride && !state.qaPhaseOverride) {
        renderApp();
      }
    });
  });
})();