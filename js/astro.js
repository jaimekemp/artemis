/* ============================================================================
   ARTEMIS — OFFLINE ASTRONOMY ENGINE (Jean Meeus Solar & Lunar Ecliptic Math)
   Zero APIs. Works 100% offline in the PWA and reusable for Scriptable widgets.
   ============================================================================ */

(function (global) {
  'use strict';

  const DEG2RAD = Math.PI / 180;

  const SIGNS = [
    'aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo',
    'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'
  ];

  const ASPECTS = [
    { key: 'conjunction', symbol: '☌', angle: 0 },
    { key: 'sextile',     symbol: '⚹', angle: 60 },
    { key: 'square',      symbol: '□', angle: 90 },
    { key: 'trine',       symbol: '△', angle: 120 },
    { key: 'opposition',  symbol: '☍', angle: 180 }
  ];

  const STEP_MS = 30 * 60 * 1000; // Fixed 30-minute UTC grid for deterministic exactMs

  function norm360(deg) {
    return ((deg % 360) + 360) % 360;
  }

  // Signed angular distance in (-180, +180]: smoothly crosses 0 from - to + as Moon advances
  function signedLonDiff(lon, targetLon) {
    let d = norm360(lon - targetLon);
    if (d > 180) d -= 360;
    return d;
  }

  function toJulianDay(dateOrMs) {
    const ms = typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime();
    return ms / 86400000 + 2440587.5;
  }

  function getSunLongitude(jd) {
    const T  = (jd - 2451545.0) / 36525.0;
    const L0 = norm360(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
    const M  = norm360(357.52911 + 35999.05029 * T - 0.0001537 * T * T);
    const Mr = M * DEG2RAD;
    const C  = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(Mr)
             + (0.019993 - 0.000101 * T) * Math.sin(2 * Mr)
             + (0.000289 * Math.sin(3 * Mr));
    const trueLon = L0 + C;
    const omega = (125.04 - 1934.136 * T) * DEG2RAD;
    return norm360(trueLon - 0.00569 - 0.00478 * Math.sin(omega));
  }

  function getMoonLongitude(jd) {
    const T  = (jd - 2451545.0) / 36525.0;
    const T2 = T * T;
    const T3 = T2 * T;

    const Lp = norm360(218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841);
    const D  = norm360(297.8501921 + 445267.1114034  * T - 0.0018819 * T2 + T3 / 545868) * DEG2RAD;
    const M  = norm360(357.5291092 + 35999.0502909   * T - 0.0001536 * T2) * DEG2RAD;
    const Mp = norm360(134.9633964 + 477198.8675055  * T + 0.0087414 * T2 + T3 / 69699)  * DEG2RAD;
    const F  = norm360(93.2720950  + 483202.0175233  * T - 0.0036539 * T2) * DEG2RAD;

    // Major periodic perturbation terms (accurate within ~0.05°)
    let dLon = 0;
    dLon +=  6.288774 * Math.sin(Mp);
    dLon +=  1.274027 * Math.sin(2 * D - Mp);
    dLon +=  0.658314 * Math.sin(2 * D);
    dLon +=  0.213618 * Math.sin(2 * Mp);
    dLon += -0.185116 * Math.sin(M);
    dLon += -0.114332 * Math.sin(2 * F);
    dLon +=  0.058793 * Math.sin(2 * D - 2 * Mp);
    dLon +=  0.057066 * Math.sin(2 * D - M - Mp);
    dLon +=  0.053322 * Math.sin(2 * D + Mp);
    dLon +=  0.045758 * Math.sin(2 * D - M);
    dLon += -0.040923 * Math.sin(M - Mp);
    dLon += -0.034720 * Math.sin(D);
    dLon += -0.030383 * Math.sin(M + Mp);
    dLon +=  0.015327 * Math.sin(2 * D - 2 * F);
    dLon += -0.012528 * Math.sin(Mp + 2 * F);
    dLon +=  0.010980 * Math.sin(Mp - 2 * F);
    dLon +=  0.010675 * Math.sin(4 * D - Mp);
    dLon +=  0.010034 * Math.sin(3 * Mp);
    dLon +=  0.008548 * Math.sin(4 * D - 2 * Mp);

    return norm360(Lp + dLon);
  }

  function getMoonState(date, phasesList, firstHouseSign) {
    const jd = toJulianDay(date);
    const moonLon = getMoonLongitude(jd);
    const sunLon  = getSunLongitude(jd);

    const signIndex = Math.floor(moonLon / 30);
    const sign = SIGNS[signIndex];
    const degInSign = moonLon % 30;
    const wholeDeg = Math.floor(degInSign);
    const arcMin = Math.floor((degInSign - wholeDeg) * 60);
    const degreeFormatted = `${String(wholeDeg).padStart(2, '0')}°${String(arcMin).padStart(2, '0')}'`;

    const firstHouseIdx = Math.max(0, SIGNS.indexOf((firstHouseSign || 'taurus').toLowerCase()));
    const house = ((signIndex - firstHouseIdx + 12) % 12) + 1;

    const phaseAngle = norm360(moonLon - sunLon);
    const illumination = Math.round(((1 - Math.cos(phaseAngle * DEG2RAD)) / 2) * 100);
    const phaseIdx = Math.floor(((phaseAngle + 22.5) % 360) / 45);
    const phase = phasesList[phaseIdx];

    return { moonLon, sunLon, signIndex, sign, degreeFormatted, house, phaseAngle, illumination, phase };
  }

  // Exact ecliptic longitudes that produce a given aspect to natalLon
  function getAspectTargets(natalLon, angle) {
    if (angle === 0)   return [norm360(natalLon)];
    if (angle === 180) return [norm360(natalLon + 180)];
    return [norm360(natalLon + angle), norm360(natalLon - angle)];
  }

  function refineTargetCrossing(t1Ms, t2Ms, targetLon) {
    let lo = t1Ms;
    let hi = t2Ms;
    let dLo = signedLonDiff(getMoonLongitude(toJulianDay(lo)), targetLon);
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const dMid = signedLonDiff(getMoonLongitude(toJulianDay(mid)), targetLon);
      if ((dLo <= 0 && dMid <= 0) || (dLo >= 0 && dMid >= 0)) {
        lo = mid;
        dLo = dMid;
      } else {
        hi = mid;
      }
    }
    return (lo + hi) / 2;
  }

  // Deterministic transit event key shared across NOW and 3-DAY windows
  function makeEventKey(triggerId, aspectKey, exactMs) {
    const hourBucket = Math.round(exactMs / 3600000);
    return `${triggerId}:${aspectKey}:${hourBucket}`;
  }

  // Locate exact crossing time near an active transit using the fixed 30-min UTC grid
  function findExactCrossingNear(baseMs, targetLon) {
    const windowMs = 9 * 3600 * 1000;
    const gridStart = Math.floor((baseMs - windowMs) / STEP_MS) * STEP_MS;
    const gridEnd = baseMs + windowMs;
    let prevMs = gridStart;
    let prevDiff = signedLonDiff(getMoonLongitude(toJulianDay(prevMs)), targetLon);

    for (let curMs = gridStart + STEP_MS; curMs <= gridEnd; curMs += STEP_MS) {
      const curDiff = signedLonDiff(getMoonLongitude(toJulianDay(curMs)), targetLon);
      if (prevDiff <= 0 && curDiff >= 0 && Math.abs(prevDiff) < 10 && Math.abs(curDiff) < 10) {
        return refineTargetCrossing(prevMs, curMs, targetLon);
      }
      prevMs = curMs;
      prevDiff = curDiff;
    }
    return baseMs;
  }

  function formatTimeShort(date) {
    return date
      .toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', hour12: true })
      .replace(/\./g, '')
      .toUpperCase();
  }

  function formatDayTime(targetDate, baseDate) {
    const sameDay = targetDate.toDateString() === baseDate.toDateString();
    const tmrw = new Date(baseDate.getTime() + 86400000);
    const isTmrw = targetDate.toDateString() === tmrw.toDateString();
    const dayStr = sameDay
      ? 'TODAY'
      : isTmrw
      ? 'TMRW'
      : targetDate.toLocaleDateString('en-CA', { weekday: 'short' }).toUpperCase();
    return `${dayStr} · ${formatTimeShort(targetDate)}`;
  }

  function getActiveAspects(baseDate, natalTriggers, maxOrbNow) {
    const nowMs = baseDate.getTime();
    const moonNow = getMoonLongitude(toJulianDay(nowMs));
    const hits = [];

    for (const trigger of natalTriggers) {
      for (const asp of ASPECTS) {
        const targets = getAspectTargets(trigger.lon, asp.angle);
        for (const targetLon of targets) {
          const diffNow = signedLonDiff(moonNow, targetLon);
          const orbNow = Math.abs(diffNow);
          if (orbNow <= maxOrbNow) {
            const exactMs = findExactCrossingNear(nowMs, targetLon);
            const applying = diffNow < 0;
            const timingLabel = orbNow < 0.2
              ? 'EXACT NOW'
              : `${applying ? 'APPLYING' : 'SEPARATING'} · ${orbNow.toFixed(1)}°`;

            hits.push({
              trigger,
              aspect: asp,
              orb: orbNow,
              exactMs,
              eventKey: makeEventKey(trigger.id, asp.key, exactMs),
              timingLabel
            });
          }
        }
      }
    }

    hits.sort((a, b) => a.orb - b.orb);
    return hits;
  }

  function getForecastAspects(baseDate, natalTriggers, hoursAhead) {
    const startMs = baseDate.getTime();
    const endMs = startMs + (hoursAhead || 72) * 3600 * 1000;
    const gridStart = Math.floor(startMs / STEP_MS) * STEP_MS;
    const hits = [];

    for (const trigger of natalTriggers) {
      for (const asp of ASPECTS) {
        const targets = getAspectTargets(trigger.lon, asp.angle);
        for (const targetLon of targets) {
          let prevMs = gridStart;
          let prevDiff = signedLonDiff(getMoonLongitude(toJulianDay(prevMs)), targetLon);

          for (let curMs = gridStart + STEP_MS; curMs <= endMs + STEP_MS; curMs += STEP_MS) {
            const curDiff = signedLonDiff(getMoonLongitude(toJulianDay(curMs)), targetLon);
            if (prevDiff <= 0 && curDiff >= 0 && Math.abs(prevDiff) < 10 && Math.abs(curDiff) < 10) {
              const exactMs = refineTargetCrossing(prevMs, curMs, targetLon);
              if (exactMs >= startMs && exactMs <= endMs) {
                hits.push({
                  trigger,
                  aspect: asp,
                  exactMs,
                  eventKey: makeEventKey(trigger.id, asp.key, exactMs),
                  timingLabel: formatDayTime(new Date(exactMs), baseDate)
                });
              }
            }
            prevMs = curMs;
            prevDiff = curDiff;
          }
        }
      }
    }

    hits.sort((a, b) => a.exactMs - b.exactMs);
    return hits;
  }

  global.ArtemisAstro = {
    SIGNS,
    ASPECTS,
    norm360,
    toJulianDay,
    getSunLongitude,
    getMoonLongitude,
    getMoonState,
    getActiveAspects,
    getForecastAspects
  };
})(window);