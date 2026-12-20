/* Family trip: a small phone app with three tabs.
   Days  - the walking-route map: a tab per day, the day's walks drawn street by street, numbered
           stops, dashed detours, tonight's dinner pins. From trip-routes.json (the plan) and
           routes.resolved.json (pins and walking lines, made by tools/trip_resolve.py and
           tools/trip_walks.py; nothing is geocoded or routed at runtime).
   Food  - every food and cafe stop and dinner option, by day.
   Info  - flights, trains, hotels, checklist, weather, the PDF (from data.json).
   Address: #days, #day-2026-12-22, #food, #info. */
(function () {
  "use strict";

  var D, R, RS, P, IDT = {}, OWN = {}, WALKS = {}, DAYS = [], cur = -1;
  var map, layer, you = null, youAcc = null, watchId = null, firstFix = false, tilesDone = {};
  var now = [], markers = {}, sel = -1, pendingStop = null;
  var F = { local: true, luxury: true, food: true, cafe: true, detour: true };
  var foodCity = "all", view = "", scrollMem = {}, inApp = false, weatherLoaded = false, weatherData = null;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- small helpers ----------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function store(k, v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem(k));
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  // ---------- English / Bahasa Indonesia ----------
  // The page is written in English. UI text is translated here; the plan's notes, titles and
  // the Info texts come from id.json (keyed by the English text). Missing text stays English.
  // The choice is shared with the main site (localStorage "ml_lang"); ?lang=id also works.
  var LANG = (function () {
    var q = /[?&]lang=(en|id)\b/.exec(location.search || "");
    if (q) return q[1];
    try { var s0 = localStorage.getItem("ml_lang"); if (s0 === "en" || s0 === "id") return s0; } catch (e) {}
    var ls = navigator.languages || [navigator.language || ""];
    for (var i = 0; i < ls.length; i++) if (/^(id|ms)\b/i.test(ls[i] || "")) return "id";
    return "en";
  })();
  var UI = {
    "Family trip": "Liburan keluarga", "Food": "Makanan", "Trip info": "Info perjalanan", "Days": "Hari", "Info": "Info",
    "Local brand": "Brand lokal", "Luxury": "Mewah", "Café": "Kafe", "Sight": "Tempat wisata", "Station / pier": "Stasiun / dermaga", "Hotel": "Hotel",
    "Local stores": "Toko lokal", "Cafés": "Kafe", "Detours": "Mampir", "Detour": "Mampir", "Show on the map": "Tampilkan di peta",
    "Taxi or metro from {a}, ~{d}": "Taksi atau metro dari {a}, ~{d}", "the last stop": "titik sebelumnya",
    "Detour: ": "Mampir: ", "{d} · {m} min from {a}": "{d} · {m} menit dari {a}",
    "Family must-go": "Wajib (daftar keluarga)", "Family: second must-go": "Wajib kedua (daftar keluarga)", "Family list": "Daftar keluarga",
    "How to find the right one": "Cara memastikan tempatnya benar", "Not on map yet": "Belum ada di peta", "Find in Amap": "Cari di Amap", "Open in Amap": "Buka di Amap",
    "Pin not confirmed: may be another branch": "Pin belum pasti: mungkin cabang lain",
    "1 walk": "1 rute jalan", "{n} walks": "{n} rute jalan", "about {k} km on foot": "sekitar {k} km jalan kaki", "Today": "Hari ini",
    "Walk {n}": "Rute {n}", " · again": " · diulang", " · {k} km · {m} min on foot": " · {k} km · {m} menit jalan kaki",
    "Show on map": "Lihat di peta", "Also today": "Juga hari ini", "No walk planned: a travel day.": "Tidak ada rute jalan: hari perjalanan.",
    "Dinner tonight": "Makan malam hari ini", "On the map": "Ada di peta", "Pin not confirmed": "Pin belum pasti", "Hotel tonight": "Hotel malam ini",
    "Lines follow the streets (OpenStreetMap walking routes). Greyed-out stops aren't on the map yet: use Find in Amap.":
      "Garis mengikuti jalan (rute jalan kaki OpenStreetMap). Tempat berwarna abu-abu belum ada di peta: pakai Cari di Amap.",
    "Dinner option": "Pilihan makan malam", " · detour": " · mampir", "Walk {w}, stop {n}": "Rute {w}, titik {n}",
    "Not on the map yet: OpenStreetMap doesn't list it, and a guessed pin could send you to the wrong branch. Find it in Amap below.":
      "Belum ada di peta: OpenStreetMap tidak mencatatnya, dan pin tebakan bisa mengarah ke cabang yang salah. Cari di Amap di bawah.",
    "Pin not confirmed ({w}): it may be another branch. Find the right one in Amap below.":
      "Pin belum pasti ({w}): mungkin cabang lain. Cari yang benar di Amap di bawah.",
    "Show to taxi driver": "Tunjukkan ke sopir taksi",
    "No Chinese name saved for this place: open it in Amap and show the map instead.": "Belum ada nama China untuk tempat ini: buka di Amap dan tunjukkan petanya.",
    "Hide map": "Sembunyikan peta", "Show map": "Tampilkan peta", "Map": "Peta",
    "All": "Semua", "Dinner": "Makan malam", "Breakfast": "Sarapan", "Lunch": "Makan siang", "Tip": "Saran",
    "Breakfast option": "Pilihan sarapan", "Lunch option": "Pilihan makan siang", "Nothing here.": "Tidak ada.",
    "via {c}": "via {c}", "Depart": "Berangkat", "Arrive": "Tiba", "Booked": "Sudah dipesan", "To book": "Belum dipesan",
    "Still to fit in": "Belum dijadwalkan", "{n} of {m}": "{n} dari {m}",
    "Day": "Hari", "Sky": "Cuaca", "High / low": "Tertinggi / terendah", "Chance of rain, %": "Peluang hujan, %",
    "Clear": "Cerah", "Partly cloudy": "Berawan sebagian", "Cloudy": "Berawan", "Fog": "Kabut", "Drizzle": "Gerimis", "Rain": "Hujan",
    "Snow": "Salju", "Showers": "Hujan lokal", "Snow showers": "Hujan salju", "Thunderstorm": "Badai petir",
    "This phone can't share its location here.": "Ponsel ini tidak bisa membagikan lokasi di sini.",
    "Location is off or not allowed. Check the browser's location setting.": "Lokasi mati atau tidak diizinkan. Cek pengaturan lokasi di browser.",
    "Couldn't load the trip data. Check the connection and reload.": "Data perjalanan gagal dimuat. Cek koneksi lalu muat ulang.",
    // the page's own text (index.html, data-t / data-ta)
    "All days": "Semua hari", "Light or dark mode": "Mode terang atau gelap", "Language": "Bahasa", "Day by day": "Hari per hari",
    "Pick a day": "Pilih hari", "Map of the day's walks": "Peta rute jalan hari ini", "Where am I": "Saya di mana",
    "Every place to eat and drink, day by day. Tap one to see it on that day's map.": "Semua tempat makan dan minum, per hari. Ketuk untuk melihatnya di peta hari itu.",
    "City": "Kota", "Download the itinerary (PDF)": "Unduh itinerary (PDF)", "The whole trip on one page, ready to print": "Seluruh perjalanan dalam satu halaman, siap dicetak",
    "Flights": "Penerbangan", "Trains": "Kereta", "Hotels": "Hotel", "Weather, next 7 days": "Cuaca, 7 hari ke depan", "Forecast from Open-Meteo.": "Prakiraan dari Open-Meteo.",
    "Before we go": "Sebelum berangkat", "Ticks are saved on this phone only.": "Centang hanya tersimpan di ponsel ini.", "Photo credits": "Kredit foto",
    "Photos from Wikimedia Commons under free licences; tap a name for the original. Fonts: Inter, Fraunces and JetBrains Mono, under the SIL Open Font License. Map and walking routes © OpenStreetMap contributors (routing.openstreetmap.de).":
      "Foto dari Wikimedia Commons dengan lisensi bebas; ketuk nama untuk foto aslinya. Font: Inter, Fraunces dan JetBrains Mono, dengan SIL Open Font License. Peta dan rute jalan kaki © kontributor OpenStreetMap (routing.openstreetmap.de).",
    "All times are China time (UTC+8) unless marked. Map pins come from OpenStreetMap. A stop is only pinned when its name, city and street check out; the rest stay in the list with Find in Amap.":
      "Semua jam memakai waktu China (UTC+8) kecuali ditandai. Pin peta dari OpenStreetMap. Tempat hanya diberi pin kalau nama, kota dan jalannya cocok; sisanya tetap di daftar dengan Cari di Amap.",
    "Sections": "Bagian", "Stop": "Tempat", "Close": "Tutup", "Show to driver": "Tunjukkan ke sopir"
  };
  function t(s, v) {
    var o = LANG === "id" && UI[s] ? UI[s] : s;
    if (v) Object.keys(v).forEach(function (k) { o = o.split("{" + k + "}").join(v[k]); });
    return o;
  }
  // notes sometimes carry an instruction for the geocoder ("Do not pin"): not for the family
  function clean(s) {
    return String(s || "").replace(/\s*(Do NOT accept a match named [^.]*|Must be on the river side, not a clinic or office|Do not pin|No pin|Confirm the address before pinning)\.?/g, "").trim();
  }
  function tx(s) { s = clean(s); return LANG === "id" && IDT[s] ? IDT[s] : s; }
  var WDS = { en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], id: ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] };
  var MOS = { en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    id: ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"] };
  function WD(n) { return WDS[LANG][n]; }
  function parts(iso) { var a = iso.split("-").map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])); }
  function fmtDay(iso) { var d = parts(iso); return WD(d.getUTCDay()) + " " + d.getUTCDate() + " " + MOS[LANG][d.getUTCMonth()]; }
  function chinaToday() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
  // flight and train codes (SQ 839, G262) are the only monospace text; takes escaped text
  function codes(h) { return h.replace(/\b([A-Z]{2} \d{3,4}|[GD]\d{1,4})\b/g, '<span class="code">$1</span>'); }
  function dist(km) { return km < 1 ? Math.max(10, Math.round(km * 100) * 10) + " m" : km.toFixed(1) + " km"; }
  function hasZh(s) { return /[一-鿿]/.test(s || ""); }

  var CITY = { "杭州": "Hangzhou", "上海": "Shanghai", "苏州": "Suzhou" };
  var CITYC = { Hangzhou: "#2f7d55", Shanghai: "#c8433a", Suzhou: "#2b6cb0", Flying: "#7a8580" };
  var PREFIX = { hz: "杭州", sh: "上海", sz: "苏州" };
  var HOTEL = { "杭州": "hz-hotel", "上海": "sh-hotel" };
  // stop categories (cat in trip-routes.json)
  var CAT = {
    local: { c: "#3d7553", t: "Local brand" }, luxury: { c: "#151917", t: "Luxury" },
    food: { c: "#d9822b", t: "Food" }, cafe: { c: "#e8b04f", t: "Café" },
    anchor: { c: "#8a938e", t: "Sight" }, transit: { c: "#68716c", t: "Station / pier" }, hotel: { c: "#4b5550", t: "Hotel" }
  };
  var LINE = "#2f6fde"; // the walking line

  // ---------- coordinates ----------
  // The pins are WGS-84 (OpenStreetMap), drawn on OpenStreetMap tiles. Amap wants GCJ-02, so
  // only the Amap links are converted.
  function wgs2gcj(lat, lng) {
    if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) return [lat, lng];
    var PI = Math.PI, a = 6378245.0, ee = 0.00669342162296594323, x = lng - 105, y = lat - 35;
    var dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    dLat += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    dLat += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3;
    dLat += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
    var dLng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    dLng += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    dLng += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3;
    dLng += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
    var rad = lat / 180 * PI, m = Math.sin(rad); m = 1 - ee * m * m;
    var sq = Math.sqrt(m);
    dLat = (dLat * 180) / ((a * (1 - ee)) / (m * sq) * PI);
    dLng = (dLng * 180) / (a / sq * Math.cos(rad) * PI);
    return [lat + dLat, lng + dLng];
  }
  function decode(s) { // encoded polyline, precision 5 (OSRM)
    var pts = [], i = 0, lat = 0, lng = 0;
    while (i < s.length) {
      for (var k = 0; k < 2; k++) {
        var shift = 0, res = 0, b;
        do { b = s.charCodeAt(i++) - 63; res |= (b & 31) << shift; shift += 5; } while (b >= 32);
        var d = res & 1 ? ~(res >> 1) : res >> 1;
        if (k === 0) lat += d; else lng += d;
      }
      pts.push([lat / 1e5, lng / 1e5]);
    }
    return pts;
  }

  // ---------- icons ----------
  var ICON = {
    area: '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/>',
    food: '<path d="M6 3v7a2 2 0 0 0 4 0V3M8 12v9M16 21V3c-2 1-3 4-3 8h3"/>',
    station: '<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 11h12M9 16l-2 5M15 16l2 5"/>',
    airport: '<path d="M10.5 21 12 15l7 2.5V16l-7-4.5V5a1.5 1.5 0 0 0-3 0v6.5L2 16v1.5L9 15l1.5 6z"/>',
    car: '<path d="M5 17h14v-4l-2-5H7l-2 5v4zM5 13h14M7.5 17v2M16.5 17v2"/>',
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M10 21l2-6-2.5-3 1-5 3.5 3 3 1M9.5 12 7 14"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
    bed: '<path d="M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    locate: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'
  };
  function svg(type) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICON[type] || ICON.area) + "</svg>";
  }

  // ---------- the plan: trip-routes.json + routes.resolved.json ----------
  function baseOf(s) { // follow "ref" to the stop that carries the data
    var b = s, guard = 0;
    while (b.ref && OWN[b.ref] && !b.q && guard++ < 6) b = OWN[b.ref];
    return b;
  }
  function stopOf(entry, role) {
    var b = baseOf(entry), e = {};
    Object.keys(b).forEach(function (k) { e[k] = b[k]; });
    Object.keys(entry).forEach(function (k) { if (k !== "ref") e[k] = entry[k]; }); // the entry's own words win
    var pin = RS.stops[b.id] || null;
    return {
      id: entry.id || b.id, base: b.id, e: e, role: role || entry.role || b.role || "route", cat: e.cat || "anchor",
      pin: pin, off: RS.off_line ? RS.off_line[entry.id] || "" : "",
      city: PREFIX[b.id.split("-")[0]] || b.city || ""
    };
  }
  // the family's own list: a small tag wherever the stop shows
  function famTag(st) {
    var f = st.e.fam;
    return f ? ' <span class="tag fam">' + t(f === "must" ? "Family must-go" : f === "second" ? "Family: second must-go" : "Family list") + "</span>" : "";
  }
  // a pin we trust: geocoded, not low confidence, and on the walk
  function sure(st) { return !!st.pin && st.pin.confidence !== "low" && !st.off; }

  function meals(list, meal) { // breakfast / lunch / dinner options; an empty "q" is advice, never a pin
    return (list || []).map(function (s) { var st = stopOf(s, "option"); st.meal = meal; st.tip = !baseOf(s).q; return st; });
  }
  function buildModel() {
    R.hotels.forEach(function (h) { OWN[h.id] = h; });
    R.days.forEach(function (d) {
      (d.walks || []).forEach(function (w) {
        if (w.ref_walk) return;
        WALKS[w.id] = w;
        w.stops.forEach(function (s) { if (!s.ref || s.q) OWN[s.id] = s; });
      });
      ["pins_only", "dinner_options", "breakfast_options", "lunch_options"].forEach(function (k) {
        (d[k] || []).forEach(function (s) { if (s.id && (!s.ref || s.q)) OWN[s.id] = s; });
      });
    });
    DAYS = R.days.map(function (d, di) {
      var n = 0, walks = [];
      (d.walks || []).forEach(function (w0, wi) {
        var w = w0;
        if (w0.ref_walk) { // a walk done again: the old stops and line, the new title
          w = {}; Object.keys(WALKS[w0.ref_walk]).forEach(function (k) { w[k] = WALKS[w0.ref_walk][k]; });
          Object.keys(w0).forEach(function (k) { w[k] = w0[k]; });
        }
        var geo = RS.walks[w0.ref_walk || w0.id] || { legs: [], detours: [], km: 0, min: 0 };
        var stops = w.stops.map(function (s) {
          var st = stopOf(s);
          st.n = ++n; st.walk = wi;
          var find = function (list, key) { for (var k = 0; k < list.length; k++) if (list[k][key] === s.id) return list[k]; return null; };
          var lg = st.role === "detour" ? find(geo.detours, "id") : find(geo.legs, "to");
          if (lg) st.leg = { km: lg.km, min: lg.min, mode: lg.mode || "walk", from: lg.from, detour: st.role === "detour" };
          return st;
        });
        stops.forEach(function (st) {
          if (!st.leg) return;
          stops.forEach(function (o) { if (o.id === st.leg.from) st.leg.fromName = o.e.en; });
        });
        walks.push({ id: w0.id, title: w.title, hint: w.start_hint || "", geo: geo, stops: stops, again: !!w0.ref_walk });
      });
      var hotels = d.city.split("→").map(function (c) { return HOTEL[c.trim()]; }).filter(Boolean)
        .map(function (id) { var h = R.hotels.filter(function (x) { return x.id === id; })[0]; var st = stopOf(h, "hotel"); st.cat = "hotel"; return st; });
      var day = {
        i: di, date: d.date, label: d.label || fmtDay(d.date), city: d.city, walks: walks,
        breakfast: meals(d.breakfast_options, "breakfast"),
        lunch: meals(d.lunch_options, "lunch"),
        dinner: meals(d.dinner_options, "dinner"),
        morning: d.morning || "",
        pins: (d.pins_only || []).map(function (s) { return stopOf(s, "pin"); }),
        hotels: hotels
      };
      day.all = [];
      walks.forEach(function (w) { day.all = day.all.concat(w.stops); });
      day.all = day.all.concat(day.pins, day.breakfast, day.lunch, day.dinner, hotels);
      day.all.forEach(function (st, k) { st.k = k; st.day = di; });
      day.km = walks.reduce(function (a, w) { return a + (w.geo.km || 0); }, 0);
      day.cityEn = d.city.split("→").map(function (c) { return CITY[c.trim()] || c.trim(); }).join(" → ");
      day.color = CITYC[CITY[d.city.split("→")[0].trim()]] || CITYC.Flying;
      return day;
    });
  }

  // ---------- links ----------
  function amapLink(st) {
    var e = st.e, name = e.zh || e.en;
    if (sure(st)) {
      var g = wgs2gcj(st.pin.lat, st.pin.lng);
      return "https://uri.amap.com/marker?position=" + g[1].toFixed(6) + "," + g[0].toFixed(6) + "&name=" +
        encodeURIComponent(name) + "&src=familytrip&coordinate=gaode&callnative=1";
    }
    // no pin we trust: let Amap find it by its Chinese name in the city
    return "https://uri.amap.com/search?keyword=" + encodeURIComponent(hasZh(e.zh) ? e.zh : e.en) + "&city=" + encodeURIComponent(st.city) +
      "&callnative=1";
  }
  // the Amap app's own links (lbs.amap.com/api/amap-mobile: iOS iosamap://, Android androidamap://)
  var OS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "ios" :
    /Android/.test(navigator.userAgent) ? "android" : "";
  var BOX = { "杭州": [30.45, 119.95, 30.1, 120.4], "上海": [31.45, 121.2, 30.95, 121.8], "苏州": [31.45, 120.5, 31.2, 120.8] }; // N, W, S, E (tools/trip_resolve.py)
  function amapApp(st) {
    if (!OS) return "";
    var e = st.e, q = "?sourceApplication=familytrip";
    if (sure(st)) { // the pin itself, already in GCJ-02 (dev=0)
      var g = wgs2gcj(st.pin.lat, st.pin.lng);
      return (OS === "ios" ? "iosamap" : "androidamap") + "://viewMap" + q + "&poiname=" + encodeURIComponent(e.zh || e.en) +
        "&lat=" + g[0].toFixed(6) + "&lon=" + g[1].toFixed(6) + "&dev=0";
    }
    var b = BOX[st.city], kw = encodeURIComponent(hasZh(e.zh) ? e.zh : e.en); // search by name inside the city (box in WGS-84: dev=1)
    return (OS === "ios" ? "iosamap://poi" + q + "&name=" + kw : "androidamap://poi" + q + "&keywords=" + kw) +
      (b ? "&lat1=" + b[0] + "&lon1=" + b[1] + "&lat2=" + b[2] + "&lon2=" + b[3] : "") + "&dev=1";
  }
  function amapA(st, cls, label) {
    var app = amapApp(st);
    return '<a class="' + cls + '" href="' + esc(amapLink(st)) + '"' + (app ? ' data-app="' + esc(app) + '"' : ' target="_blank" rel="noopener"') + ">" + svg("ext") + label + "</a>";
  }
  function openApp(app, web) { // try the app; if the page is still in front after a moment, the app isn't there: open the web page
    var gone = false, away = function () { if (document.hidden) gone = true; };
    document.addEventListener("visibilitychange", away); window.addEventListener("pagehide", away);
    location.href = app;
    setTimeout(function () {
      document.removeEventListener("visibilitychange", away); window.removeEventListener("pagehide", away);
      if (!gone && !document.hidden) location.href = web;
    }, 1600);
  }
  function addrOf(st) {
    if (st.e.addr) return st.e.addr;
    var m = st.pin && st.pin.matched_addr;
    if (!m || !hasZh(m)) return "";
    // OpenStreetMap gives small-to-large ("王星记专卖店, 94, 大井巷, …, 杭州市, 浙江省, 310009"); a Chinese
    // address goes large-to-small: city, district, road, number ("杭州市上城区大井巷94号")
    var bits = m.split(/,\s*/).filter(function (b) {
      return b && b !== st.pin.matched_name && !/^\d{6}$/.test(b) && !/(省|社区|街道|中国)$/.test(b);
    });
    if (/^\d+$/.test(bits[0] || "")) bits[0] += "号"; // "94, 大井巷" -> "大井巷94号" once reversed
    else if (bits.length === 1) bits = [bits[0].replace(/\s+(\d+)$/, "$1号")]; // "浙江中路 441"
    var seen = {};
    return bits.reverse().filter(function (b) { if (seen[b]) return false; seen[b] = 1; return true; }).join("");
  }

  // ---------- map ----------
  // OpenStreetMap's own tiles (WGS-84, no key), the same system as the pins. Dark mode darkens
  // them with a CSS filter.
  var TILE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  var ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

  function buildMap() {
    map = L.map("map", { zoomControl: false, attributionControl: true, tap: true }).setView([31, 120.8], 8);
    L.tileLayer(TILE, { maxZoom: 19, attribution: ATTR }).addTo(map);
    L.control.zoom({ position: "topright" }).addTo(map);
    layer = L.layerGroup().addTo(map);
    window.addEventListener("resize", function () { map.invalidateSize(); });
  }

  function visible(st) {
    if (st.role === "detour" && !F.detour) return false;
    return F[st.cat] !== false;
  }

  function iconFor(st, on) {
    var cls = "pin c-" + st.cat + (on ? " on" : "") + (st.pin && !sure(st) ? " unc" : "") + (st.role === "detour" ? " det" : "");
    var html, size = 24;
    if (st.role === "hotel") { size = 28; html = '<div class="' + cls + ' sq big">' + svg("bed") + "</div>"; }
    else if (st.role === "option" || (st.role === "pin" && st.cat === "food")) { size = on ? 32 : 28; html = '<div class="' + cls + ' opt">' + svg("food") + "</div>"; }
    else if (st.role === "pin") { size = on ? 32 : 28; html = '<div class="' + cls + ' big">' + svg("area") + "</div>"; }
    else if (st.cat === "anchor" || st.cat === "transit") { // small grey dot or square; the name shows on tap
      html = '<div class="hit"><div class="' + cls + (st.cat === "transit" ? " sq" : " dot") + '"></div></div>';
    } else {
      size = on ? 32 : 26;
      html = '<div class="' + cls + '">' + st.n + (st.cat === "luxury" ? '<i class="dia"></i>' : "") + "</div>";
    }
    return L.divIcon({ className: "", html: html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  }

  function drawDay(fit) {
    var d = DAYS[cur], pts = [];
    layer.clearLayers(); markers = {}; sel = -1;
    var line = function (p, opt) {
      L.polyline(p, { color: "#fff", weight: opt.w + 4, opacity: .85, interactive: false, lineCap: "round", lineJoin: "round" }).addTo(layer);
      L.polyline(p, { color: LINE, weight: opt.w, opacity: .95, dashArray: opt.dash || null, interactive: false, lineCap: "round", lineJoin: "round" }).addTo(layer);
    };
    d.walks.forEach(function (w) {
      w.geo.legs.forEach(function (l) {
        if (l.mode !== "walk" || !l.poly) return; // taxi/metro hops are not drawn
        var p = decode(l.poly); pts = pts.concat(p); line(p, { w: 5 });
      });
      w.geo.detours.forEach(function (t) {
        var st = w.stops.filter(function (s) { return s.id === t.id; })[0];
        if (!st || !visible(st)) return;
        var p = decode(t.poly); pts = pts.concat(p); line(p, { w: 3.5, dash: "1 8" });
      });
    });
    var placed = {};
    d.all.forEach(function (st) {
      if (!st.pin || !visible(st)) return;
      if (placed[st.base] != null) { markers[st.k] = markers[placed[st.base]]; return; } // one pin per place
      var at = [st.pin.lat, st.pin.lng];
      // the view fits the walks; dinner pins (sometimes back in another city) count only on a day without walks
      if (!st.off && st.role !== "hotel" && (st.walk != null || (!d.walks.length && (st.role === "pin" || !d.pins.length)))) pts.push(at);
      var m = L.marker(at, { icon: iconFor(st, false), keyboard: false, title: st.e.en,
        zIndexOffset: st.role === "hotel" ? 100 : st.cat === "anchor" || st.cat === "transit" ? 200 : 600 }).addTo(layer);
      m.on("click", function () { openStop(st.k, { fly: false }); });
      m._st = st;
      markers[st.k] = m; placed[st.base] = st.k;
    });
    if (fit !== false) {
      if (!pts.length) d.hotels.forEach(function (h) { if (h.pin) pts.push([h.pin.lat, h.pin.lng]); });
      if (pts.length > 1) map.fitBounds(pts, { padding: [26, 26], maxZoom: 16, animate: false });
      else if (pts.length === 1) map.setView(pts[0], 15, { animate: false });
      setTimeout(function () { warmTiles(pts); }, 1500);
    }
  }

  function highlight(k) {
    if (sel >= 0 && markers[sel]) markers[sel].setIcon(iconFor(markers[sel]._st, false));
    sel = -1;
    if (k >= 0 && markers[k]) { markers[k].setIcon(iconFor(markers[k]._st, true)); markers[k].setZIndexOffset(1000); sel = k; }
  }

  // Offline: once a day has been opened, fetch its tiles at street zooms (14-16) so the service
  // worker keeps them. A day is a few dozen tiles, about what panning around it would load.
  function warmTiles(pts) {
    if (!pts.length || !navigator.serviceWorker || !navigator.serviceWorker.controller || tilesDone[cur]) return;
    tilesDone[cur] = true;
    var la = pts.map(function (p) { return p[0]; }), lo = pts.map(function (p) { return p[1]; });
    var s = Math.min.apply(null, la) - .004, n = Math.max.apply(null, la) + .004, w = Math.min.apply(null, lo) - .004, e = Math.max.apply(null, lo) + .004;
    var tx = function (x, z) { return Math.floor((x + 180) / 360 * Math.pow(2, z)); };
    var ty = function (y, z) { var r = y * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z)); };
    var urls = [];
    for (var z = 14; z <= 16; z++) {
      for (var x = tx(w, z); x <= tx(e, z); x++) for (var y = ty(n, z); y <= ty(s, z); y++) urls.push("https://tile.openstreetmap.org/" + z + "/" + x + "/" + y + ".png");
    }
    if (urls.length > 160) return; // a day spread over two cities: leave it to normal browsing
    var go = function () { var u = urls.shift(); if (!u) return; fetch(u, { mode: "no-cors" }).catch(function () {}).then(function () { setTimeout(go, 120); }); };
    go();
  }

  // ---------- where am I ----------
  function locate() {
    var btn = $("locate");
    if (watchId != null) {
      navigator.geolocation.clearWatch(watchId); watchId = null;
      if (you) { map.removeLayer(you); map.removeLayer(youAcc); you = youAcc = null; }
      btn.classList.remove("on"); return;
    }
    if (!navigator.geolocation) { toast(t("This phone can't share its location here.")); return; }
    btn.classList.add("on"); firstFix = true;
    watchId = navigator.geolocation.watchPosition(function (p) {
      // GPS gives WGS-84, the same system as these tiles and pins: no conversion
      var at = [p.coords.latitude, p.coords.longitude];
      if (!you) {
        youAcc = L.circle(at, { radius: p.coords.accuracy, color: "#1a73e8", weight: 1, opacity: .4, fillOpacity: .12, interactive: false }).addTo(map);
        you = L.circleMarker(at, { radius: 7, color: "#fff", weight: 3, fillColor: "#1a73e8", fillOpacity: 1, interactive: false }).addTo(map);
      } else { you.setLatLng(at); youAcc.setLatLng(at).setRadius(p.coords.accuracy); }
      if (firstFix) { firstFix = false; map.setView(at, Math.max(map.getZoom(), 16)); }
    }, function () {
      btn.classList.remove("on"); watchId = null;
      toast(t("Location is off or not allowed. Check the browser's location setting."));
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  }
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3500);
  }

  // ---------- the day panel ----------
  function badge(st) {
    var c = CAT[st.cat] || CAT.anchor;
    return '<span class="bd c-' + esc(st.cat) + (st.pin ? "" : " nopin") + (st.role === "detour" ? " det" : "") + '" style="--c:' + c.c + '">' +
      (st.role === "option" || st.role === "pin" ? svg(st.cat === "food" ? "food" : "area") : st.role === "hotel" ? svg("bed") : st.n) + "</span>";
  }
  function legText(st) {
    var l = st.leg;
    if (!l) return "";
    var from = esc(l.fromName ? tx(l.fromName) : t("the last stop"));
    if (l.mode === "ride") return t("Taxi or metro from {a}, ~{d}", { a: from, d: dist(l.km) });
    return (l.detour ? t("Detour: ") : "") + t("{d} · {m} min from {a}", { d: dist(l.km), m: Math.max(1, l.min), a: from });
  }
  function stopRow(st) {
    var sub = !st.pin ? '<span class="tag nomap">' + t("Not on map yet") + "</span>" :
      st.off ? '<span class="lg muted">' + t("Pin not confirmed: may be another branch") + "</span>" :
      st.leg ? '<span class="lg">' + svg("walk") + legText(st) + "</span>" : "";
    var note = tx(st.e.note);
    return '<li class="st' + (st.pin ? "" : " nopin") + '" data-cat="' + esc(st.cat) + '" data-role="' + esc(st.role) + '"><button type="button" data-stop="' + st.k + '">' + badge(st) +
      '<span class="ptx"><b>' + esc(tx(st.e.en)) + (st.role === "detour" ? ' <span class="tag">' + t("Detour") + "</span>" : "") + famTag(st) + "</b>" +
      (st.e.zh && hasZh(st.e.zh) ? '<span class="zh" lang="zh-CN">' + esc(st.e.zh) + "</span>" : "") +
      (note ? '<span class="ds">' + codes(esc(note)) + "</span>" : "") + sub + "</span></button>" +
      (st.pin ? "" : amapA(st, "findamap", t("Find in Amap"))) + "</li>";
  }

  function renderDay() {
    var d = DAYS[cur], h = "";
    var facts = ['<span><i style="background:' + d.color + '"></i>' + esc(d.cityEn) + "</span>"];
    if (d.walks.length) facts.push("<span>" + (d.walks.length > 1 ? t("{n} walks", { n: d.walks.length }) : t("1 walk")) + "</span>");
    if (d.km) facts.push("<span>" + svg("walk") + t("about {k} km on foot", { k: d.km.toFixed(1) }) + "</span>");
    h += '<div class="dayhead"><h1>' + esc(fmtDay(d.date)) + (d.date === chinaToday() ? " <em>" + t("Today") + "</em>" : "") + "</h1>" +
      '<div class="facts">' + facts.join("") + "</div></div>";
    h += '<div class="fchips" role="group" aria-label="' + t("Show on the map") + '">' +
      [["local", "Local stores"], ["luxury", "Luxury"], ["food", "Food"], ["cafe", "Cafés"], ["detour", "Detours"]].map(function (c) {
        return '<button type="button" class="fchip f-' + c[0] + '" data-filter="' + c[0] + '" aria-pressed="' + F[c[0]] + '"><i></i>' + t(c[1]) + "</button>";
      }).join("") + "</div>";

    d.walks.forEach(function (w, wi) {
      var g = w.geo;
      h += '<section class="walk"><button class="wk-h" type="button" data-walk="' + wi + '">' +
        '<span class="wk-k">' + t("Walk {n}", { n: wi + 1 }) + (w.again ? t(" · again") : "") + (g.km ? t(" · {k} km · {m} min on foot", { k: g.km.toFixed(1), m: g.min }) : "") + "</span>" +
        "<b>" + esc(tx(w.title)) + "</b>" + (w.hint ? '<span class="wk-hint">' + svg("station") + esc(tx(w.hint)) + "</span>" : "") +
        '<span class="wk-zoom">' + svg("map") + t("Show on map") + "</span></button>" +
        '<ol class="stops">' + w.stops.map(stopRow).join("") + "</ol></section>";
    });
    if (d.pins.length) h += '<h2 class="sh">' + t("Also today") + '</h2><ol class="stops card0">' + d.pins.map(stopRow).join("") + "</ol>";
    if (!d.walks.length && !d.pins.length) h += '<p class="lead">' + t("No walk planned: a travel day.") + "</p>";
    if (d.morning) h += '<p class="lead">' + esc(tx(d.morning)) + "</p>";

    [["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner tonight"]].forEach(function (m) {
      var list = d[m[0]];
      if (!list.length) return;
      h += '<h2 class="sh">' + t(m[1]) + '</h2><div class="dinner">' + list.map(function (st) {
        var note = tx(st.e.note), tag = st.tip ? t("Tip") : st.pin ? (sure(st) ? t("On the map") : t("Pin not confirmed")) : t("Not on map yet");
        var inner = '<span class="dn-t">' + svg("food") + tag + "</span>" +
          "<b>" + esc(tx(st.e.en)) + famTag(st) + "</b>" + (st.e.zh && hasZh(st.e.zh) ? '<span class="zh" lang="zh-CN">' + esc(st.e.zh) + "</span>" : "") +
          (note ? '<span class="ds">' + esc(note) + "</span>" : "");
        return st.tip ? '<div class="dn tip">' + inner + "</div>" :
          '<button type="button" class="dn' + (st.pin ? "" : " nopin") + '" data-stop="' + st.k + '" data-cat="' + esc(st.cat) + '">' + inner + "</button>";
      }).join("") + "</div>";
    });
    if (d.hotels.length) h += '<h2 class="sh">' + t("Hotel tonight") + '</h2><ol class="stops card0">' + d.hotels.slice(-1).map(stopRow).join("") + "</ol>";
    h += '<p class="fine">' + t("Lines follow the streets (OpenStreetMap walking routes). Greyed-out stops aren't on the map yet: use Find in Amap.") + "</p>";
    $("dayPanel").innerHTML = h;
    applyFilters();
  }

  function applyFilters() {
    var p = $("v-days");
    Object.keys(F).forEach(function (k) { p.classList.toggle("hide-" + k, !F[k]); });
  }

  function renderTabs() {
    $("dayTabs").innerHTML = DAYS.map(function (d, i) {
      var p = parts(d.date);
      return '<button type="button" class="dtab" data-day="' + i + '" aria-pressed="' + (i === cur) + '" style="--c:' + d.color + '"><small>' + WD(p.getUTCDay()) + "</small><b>" + p.getUTCDate() + "</b><i></i></button>";
    }).join("");
  }

  function selectDay(i, opts) {
    opts = opts || {};
    backTo = null; // a new day starts at the top
    i = Math.max(0, Math.min(DAYS.length - 1, i));
    var changed = i !== cur;
    cur = i;
    closeCard(true);
    now = DAYS[i].all;
    document.querySelectorAll(".dtab").forEach(function (b) { b.setAttribute("aria-pressed", String(+b.getAttribute("data-day") === i)); });
    var a = document.querySelector('.dtab[aria-pressed="true"]'), row = $("dayTabs");
    if (a && row.scrollTo) row.scrollTo({ left: a.offsetLeft - row.clientWidth / 2 + a.clientWidth / 2, behavior: changed ? "smooth" : "auto" });
    renderDay();
    $("topTitle").textContent = fmtDay(DAYS[i].date) + " · " + DAYS[i].cityEn;
    if (map) drawDay(true);
    if (changed && !opts.keepScroll) window.scrollTo(0, 0);
    try { history.replaceState(history.state, "", "#day-" + DAYS[i].date); } catch (e) {}
  }

  function zoomWalk(wi) {
    if (!mapInView()) { bringMap(function () { zoomWalk(wi); }); return; }
    var w = DAYS[cur].walks[wi], pts = [];
    w.geo.legs.forEach(function (l) { if (l.poly) pts = pts.concat(decode(l.poly)); });
    w.stops.forEach(function (st) { if (st.pin && !st.off) pts.push([st.pin.lat, st.pin.lng]); });
    if (pts.length > 1) map.flyToBounds(pts, { padding: [26, 26], maxZoom: 17, duration: .6 });
    else if (pts.length) map.flyTo(pts[0], 16, { duration: .6 });
  }

  // ---------- the map: folded away or not, and where the page was before a stop pulled it into view ----------
  var mapMin = false, backTo = null;
  try { mapMin = localStorage.getItem("trip_map") === "min"; } catch (e) {}
  function mapUi() {
    $("mapWrap").classList.toggle("min", mapMin);
    var b = $("mapToggle");
    b.setAttribute("aria-expanded", String(!mapMin));
    b.querySelector("span").textContent = t(mapMin ? "Show map" : "Hide map");
    fabUi();
  }
  function setMapMin(v) {
    mapMin = v;
    try { localStorage.setItem("trip_map", v ? "min" : ""); } catch (e) {}
    mapUi();
    if (!v && map) setTimeout(function () { map.invalidateSize(); drawDay(true); }, 300);
  }
  function stickyBottom() { return $("dayTabs").getBoundingClientRect().bottom; }
  function mapInView() { // most of the map on screen, below the day strip
    var r = $("rmap").getBoundingClientRect();
    return !mapMin && r.bottom - Math.max(r.top, stickyBottom()) > r.height * 0.6;
  }
  function fabUi() {
    var f = $("mapFab");
    if (!f) return;
    var r = $("mapWrap").getBoundingClientRect();
    f.hidden = !$("v-days").offsetParent || r.bottom > stickyBottom() + 8 || !$("sheet").hidden;
  }
  function bringMap(then) { // unfold it, glide up to it, remember where the list was
    var y = window.scrollY, wasMin = mapMin;
    if (wasMin) setMapMin(false);
    if (!mapInView() || wasMin) {
      if (backTo == null && y > 40) backTo = y;
      window.scrollTo({ top: 0, behavior: "smooth" });
      setTimeout(then, wasMin ? 360 : 320);
    } else then();
  }
  window.addEventListener("scroll", fabUi, { passive: true });

  // ---------- the stop card ----------
  function openStop(k, opts) {
    opts = opts || {};
    var st = now[k]; if (!st) return;
    highlight(k);
    if (st.pin && opts.fly !== false && map && !mapMin) {
      var fly = function () { map.flyTo([st.pin.lat, st.pin.lng], Math.max(map.getZoom(), 16), { duration: .5 }); };
      if (mapInView()) fly(); else bringMap(fly);
    }
    var c = CAT[st.cat] || CAT.anchor, w = st.walk != null ? DAYS[cur].walks[st.walk] : null;
    var kind = st.role === "option" ? t(st.meal === "breakfast" ? "Breakfast option" : st.meal === "lunch" ? "Lunch option" : "Dinner option") : st.role === "hotel" ? t("Hotel") : st.role === "detour" ? t(c.t) + t(" · detour") : t(c.t);
    var where = w ? t("Walk {w}, stop {n}", { w: st.walk + 1, n: st.n }) : "";
    var h = '<p class="sc-k"><i style="background:' + c.c + '"></i>' + esc(kind) + (where ? " · " + esc(where) : "") + "</p>" +
      "<h2>" + esc(tx(st.e.en)) + "</h2>" + (st.e.fam ? '<p class="sc-fam">' + famTag(st) + "</p>" : "") + (st.e.zh && hasZh(st.e.zh) ? '<p class="sc-zh" lang="zh-CN">' + esc(st.e.zh) + "</p>" : "");
    var ad = addrOf(st);
    if (ad) h += '<p class="sc-addr" lang="zh-CN">' + esc(ad) + "</p>";
    if (tx(st.e.note)) h += '<p class="sc-note">' + codes(esc(tx(st.e.note))) + "</p>";
    if (tx(st.e.desc)) h += '<div class="sc-find"><b>' + t("How to find the right one") + "</b><p>" + codes(esc(tx(st.e.desc))) + "</p></div>";
    if (st.leg) h += '<p class="sc-leg">' + svg(st.leg.mode === "ride" ? "car" : "walk") + legText(st) + "</p>";
    if (!st.pin) h += '<p class="sc-warn">' + t("Not on the map yet: OpenStreetMap doesn't list it, and a guessed pin could send you to the wrong branch. Find it in Amap below.") + "</p>";
    else if (!sure(st)) h += '<p class="sc-warn">' + t("Pin not confirmed ({w}): it may be another branch. Find the right one in Amap below.", { w: esc(st.off || st.pin.confidence) }) + "</p>";
    h += '<div class="sc-acts">' + amapA(st, "main", sure(st) ? t("Open in Amap") : t("Find in Amap")) +
      '<button type="button" data-driver="' + k + '">' + svg("car") + t("Show to taxi driver") + "</button>" +
      (st.pin && mapMin ? '<button type="button" data-showpin="' + k + '">' + svg("map") + t("Show on map") + "</button>" : "") + "</div>";
    $("sheetBody").innerHTML = h;
    var s = $("sheet");
    if (s.hidden) { s.hidden = false; try { history.pushState({ sheet: 1 }, ""); } catch (e) {} }
    s.querySelector(".sheet-card").scrollTop = 0;
    fabUi();
  }
  function closeCard(silent) {
    var s = $("sheet"); if (!s || s.hidden) return;
    s.hidden = true; highlight(-1);
    if (!silent && history.state && history.state.sheet) history.back();
    if (backTo != null) { var y = backTo; backTo = null; window.scrollTo({ top: y, behavior: "smooth" }); }
    fabUi();
  }

  // ---------- show to driver ----------
  function showDriver(zh, addr, en) {
    $("driverZh").textContent = zh || en;
    $("driverAddr").textContent = addr || "";
    $("driverEn").textContent = zh ? en : t("No Chinese name saved for this place: open it in Amap and show the map instead.");
    $("driver").hidden = false;
    try { history.pushState({ driver: 1 }, ""); } catch (e) {}
  }
  function hideDriver() { $("driver").hidden = true; }
  $("driverClose").addEventListener("click", function () { if (history.state && history.state.driver) history.back(); else hideDriver(); });
  window.addEventListener("popstate", function () {
    if (!$("driver").hidden) { hideDriver(); return; }
    if (!$("sheet").hidden) closeCard(true);
  });

  // ---------- food ----------
  function renderFood() {
    var cities = ["all", "Hangzhou", "Shanghai", "Suzhou"];
    $("foodCity").innerHTML = cities.map(function (c) {
      return '<button type="button" data-city="' + c + '" aria-pressed="' + (c === foodCity) + '">' + (c === "all" ? t("All") : c) + "</button>";
    }).join("");
    var out = "";
    DAYS.forEach(function (d) {
      var seen = {}, rows = d.all.filter(function (st) {
        if ((st.cat !== "food" && st.cat !== "cafe") || st.tip) return false;
        if (foodCity !== "all" && CITY[st.city] !== foodCity) return false;
        if (seen[st.base]) return false;
        seen[st.base] = 1; return true;
      });
      if (!rows.length) return;
      out += '<h2 class="sh sm"><i style="background:' + d.color + '"></i>' + esc(fmtDay(d.date)) + "</h2><div class=\"list\">" + rows.map(function (st) {
        var tag = st.role === "option" ? t(st.meal === "breakfast" ? "Breakfast" : st.meal === "lunch" ? "Lunch" : "Dinner") : st.role === "detour" ? t("Detour") : st.walk != null ? t("Walk {n}", { n: st.walk + 1 }) : "";
        var note = tx(st.e.note);
        return '<button class="frow' + (st.pin ? "" : " nopin") + '" type="button" data-food="' + d.i + ":" + st.k + '">' + badge(st) + '<span class="ptx"><b>' + esc(tx(st.e.en)) +
          (tag ? ' <span class="tag">' + tag + "</span>" : "") + famTag(st) + "</b>" + (st.e.zh && hasZh(st.e.zh) ? '<span class="zh" lang="zh-CN">' + esc(st.e.zh) + "</span>" : "") +
          (note ? '<span class="ds">' + esc(note) + "</span>" : "") + "</span></button>";
      }).join("") + "</div>";
    });
    $("foodList").innerHTML = out || '<p class="fine">' + t("Nothing here.") + "</p>";
  }

  // ---------- info (data.json) ----------
  function photoOf(id) { var p = P[id]; return p && p.photo && D.photos[p.photo] ? p.photo : null; }
  function thumb(id) {
    var pid = photoOf(id);
    return '<span class="thumb">' + (pid ? '<img src="img/' + pid + '-s.jpg" alt="" loading="lazy" decoding="async">' : "") + "</span>";
  }
  function ends(route) { // "Jakarta CGK → Singapore → Hangzhou HGH"
    var bits = route.split("→").map(function (s) { return s.trim(); });
    var city = function (s) { var m = s.match(/^(.*?)\s+([A-Z]{3})$/); return m ? { city: m[1], code: m[2] } : { city: s, code: "" }; };
    return { from: city(bits[0]), to: city(bits[bits.length - 1]), via: bits.slice(1, -1).map(function (s) { return city(s).city; }) };
  }
  function renderInfo() {
    $("flights").innerHTML = D.flights.map(function (f) {
      var e = ends(f.route);
      return '<div class="ticket"><div class="tk-top"><span>' + esc(tx(f.who)) + '</span><span class="code">' + esc(f.flights) + "</span></div>" +
        '<div class="tk-route"><div><b>' + esc(e.from.code || e.from.city) + "</b><span>" + esc(e.from.city) + "</span></div>" +
        '<div class="tk-mid">' + svg("airport") + (e.via.length ? "<span>" + t("via {c}", { c: esc(e.via.join(", ")) }) + "</span>" : "") + "</div>" +
        '<div class="r"><b>' + esc(e.to.code || e.to.city) + "</b><span>" + esc(e.to.city) + "</span></div></div>" +
        '<div class="tk-times"><div><small>' + t("Depart") + "</small>" + esc(tx(f.depart)) + '</div><div class="r"><small>' + t("Arrive") + "</small>" + esc(tx(f.arrive)) + "</div></div>" +
        (f.note ? '<p class="tk-note">' + codes(esc(tx(f.note))) + "</p>" : "") + "</div>";
    }).join("");
    $("trains").innerHTML = D.trains.map(function (tr) {
      var booked = tr.status === "booked";
      return '<div class="ticket train"><div class="tk-top"><span>' + esc(fmtDay(tr.date)) + (tr.train ? ' · <span class="code">' + esc(tr.train) + "</span>" : "") + "</span>" +
        '<span class="status' + (booked ? " ok" : "") + '">' + (booked ? t("Booked") : t("To book")) + "</span></div>" +
        '<div class="tk-route"><div><b>' + esc(tr.dep || "—") + "</b><span>" + esc(tx(tr.from)) + "</span></div>" +
        '<div class="tk-mid">' + svg("station") + "</div>" +
        '<div class="r"><b>' + esc(tr.arr || "—") + "</b><span>" + esc(tx(tr.to)) + "</span></div></div>" +
        (tr.price ? '<p class="tk-note">' + esc(tx(tr.price)) + "</p>" : "") + (tr.note ? '<p class="tk-note">' + codes(esc(tx(tr.note))) + "</p>" : "") + "</div>";
    }).join("");
    $("hotels").innerHTML = D.hotels.map(function (h) {
      var p = h.place ? P[h.place] : null;
      return '<div class="hotel">' + (p ? thumb(h.place) : '<span class="thumb"></span>') +
        '<div class="htx"><small>' + esc(h.stays.map(tx).join(" · ")) + "</small><b>" + esc(p ? p.name : tx(h.name)) + "</b>" +
        (p && p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
        (p && p.addr_zh ? '<span class="addr" lang="zh-CN">' + esc(p.addr_zh) + "</span>" : "") +
        (h.note ? '<span class="ds">' + esc(tx(h.note)) + "</span>" : "") +
        (p ? '<span class="acts"><button type="button" class="main" data-hotel="' + esc(h.place) + '">' + svg("car") + t("Show to taxi driver") + "</button></span>" : "") +
        "</div></div>";
    }).join("");
    var tp = D.to_place || [];
    $("toPlace").innerHTML = tp.length ? '<h2 class="sh">' + t("Still to fit in") + '</h2><div class="card"><ul class="plain">' +
      tp.map(function (x) { return "<li><b>" + esc(tx(x.name)) + "</b>" + (x.note ? " <span>" + esc(tx(x.note)) + "</span>" : "") + "</li>"; }).join("") + "</ul></div>" : "";
    var used = {};
    D.hotels.forEach(function (h) { var pid = h.place && photoOf(h.place); if (pid) used[pid] = 1; });
    $("creditList").innerHTML = Object.keys(used).map(function (k) {
      var ph = D.photos[k];
      return "<li>" + esc(ph.label || k) + ': <a href="' + esc(ph.src) + '" target="_blank" rel="noopener">' + esc(ph.credit || "Wikimedia Commons") + "</a>" +
        (ph.license ? ", " + esc(ph.license) : "") + "</li>";
    }).join("");
  }

  function checkCount() {
    var done = store("trip_check_v1") || {};
    var n = D.checklist.filter(function (c) { return done[c.id]; }).length;
    $("checkCount").textContent = t("{n} of {m}", { n: n, m: D.checklist.length });
    $("checkBar").style.width = (100 * n / D.checklist.length) + "%";
  }
  function renderChecklist() { // runs again on a language switch; the listener below is added once
    var done = store("trip_check_v1") || {};
    $("checklist").innerHTML = D.checklist.map(function (c) {
      return '<li><label><input type="checkbox" data-check="' + esc(c.id) + '"' + (done[c.id] ? " checked" : "") + "><span>" + codes(esc(tx(c.text))) + "</span></label></li>";
    }).join("");
    checkCount();
  }
  $("checklist").addEventListener("change", function (e) {
    var id = e.target.getAttribute("data-check"); if (!id) return;
    var done = store("trip_check_v1") || {};
    done[id] = e.target.checked; store("trip_check_v1", done); checkCount();
  });

  // ---------- weather (Open-Meteo, no key); hidden if it fails ----------
  var CL = '<path d="M7 15h10a4 4 0 0 0 .4-8A6 6 0 0 0 5.2 8.4 3.4 3.4 0 0 0 7 15z"/>';
  var WXI = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    part: '<path d="M8 2.5V4M3.4 6.4l1 1M2 11h1.5M12.6 6.4l-1 1"/><path d="M5 13a4 4 0 1 1 7-4.2"/><path d="M10 21h8a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 8.7 14.4 3.3 3.3 0 0 0 10 21z"/>',
    cloud: '<path d="M7 18h10a4.5 4.5 0 0 0 .4-9A6.5 6.5 0 0 0 5 10.6 3.8 3.8 0 0 0 7 18z"/>',
    fog: '<path d="M4 8h16M3 12h18M5 16h14M8 20h8"/>',
    drizzle: CL + '<path d="M8 19v.5M12 19v.5M16 19v.5"/>',
    rain: CL + '<path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
    snow: CL + '<path d="M8 19h.01M12 20h.01M16 19h.01M10 22h.01M14 22h.01"/>',
    storm: CL + '<path d="M13 15l-2.5 4h3.5l-2 4"/>'
  };
  var WX = [[0, "sun", "Clear"], [2, "part", "Partly cloudy"], [3, "cloud", "Cloudy"], [48, "fog", "Fog"], [57, "drizzle", "Drizzle"],
    [67, "rain", "Rain"], [77, "snow", "Snow"], [82, "rain", "Showers"], [86, "snow", "Snow showers"], [99, "storm", "Thunderstorm"]];
  function wx(code) { for (var k = 0; k < WX.length; k++) if (code <= WX[k][0]) return WX[k]; return WX[WX.length - 1]; }
  function wxIcon(k, title) {
    return '<svg class="wx-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="' +
      esc(title) + '"><title>' + esc(title) + "</title>" + WXI[k] + "</svg>";
  }
  function loadWeather() {
    var c = D.weather || []; if (weatherLoaded || !c.length || !window.fetch) return;
    weatherLoaded = true;
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + c.map(function (x) { return x.lat; }).join(",") +
      "&longitude=" + c.map(function (x) { return x.lng; }).join(",") +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=7";
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      clearTimeout(timer);
      weatherData = j; renderWeather();
    }).catch(function () { clearTimeout(timer); });
  }
  function renderWeather() { // kept apart so a language switch can redraw it
    var c = D.weather || [], j = weatherData; if (!j) return;
    (function () {
      var list = Array.isArray(j) ? j : [j];
      $("weatherGrid").innerHTML = list.map(function (w, k) {
        var dd = w.daily, head = '<th scope="col"><span class="sr">' + t("Day") + "</span></th>", ic = '<th scope="row"><span class="sr">' + t("Sky") + "</span></th>",
          hi = '<th scope="row">' + t("High / low") + "</th>", rain = '<th scope="row">' + t("Chance of rain, %") + "</th>";
        dd.time.forEach(function (day, n) {
          var e = wx(dd.weather_code[n]);
          head += "<th>" + esc(WD(parts(day).getUTCDay())) + "<br>" + parts(day).getUTCDate() + "</th>";
          ic += "<td>" + wxIcon(e[1], t(e[2])) + "</td>";
          hi += '<td><span class="hi">' + Math.round(dd.temperature_2m_max[n]) + '°</span><br><span class="lo">' + Math.round(dd.temperature_2m_min[n]) + "°</span></td>";
          rain += '<td class="lo">' + (dd.precipitation_probability_max[n] == null ? "–" : dd.precipitation_probability_max[n]) + "</td>";
        });
        return '<div class="card wx"><h3>' + esc(c[k].name) + "</h3><table><tr>" + head +
          "</tr><tr>" + ic + "</tr><tr>" + hi + "</tr><tr>" + rain + "</tr></table></div>";
      }).join("");
      $("weather").hidden = false;
    })();
  }

  // ---------- views ----------
  var TITLES = { food: "Food", info: "Trip info" };
  // the page's own words (index.html): data-t holds the English for the text, data-ta for aria-label
  function applyStatic() {
    var pdf = document.querySelector("a.pdf");
    if (pdf) { pdf.href = LANG === "id" ? "itinerary-id.pdf" : "itinerary.pdf"; pdf.setAttribute("download", LANG === "id" ? "Hangzhou-Shanghai-itinerary-ID.pdf" : "Hangzhou-Shanghai-itinerary.pdf"); }
    document.documentElement.lang = LANG;
    document.querySelectorAll("[data-t]").forEach(function (el) { el.textContent = t(el.getAttribute("data-t")); });
    document.querySelectorAll("[data-ta]").forEach(function (el) { el.setAttribute("aria-label", t(el.getAttribute("data-ta"))); });
    document.querySelectorAll("[data-lang]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-lang") === LANG)); });
    if ($("mapToggle")) mapUi();
  }
  function setLang(l) {
    if (l === LANG) return;
    LANG = l;
    try { localStorage.setItem("ml_lang", l); } catch (e) {}
    applyStatic(); renderTabs(); renderFood(); renderInfo(); renderChecklist(); renderWeather();
    if (cur >= 0) {
      renderDay();
      var open = !$("sheet").hidden && sel >= 0 ? sel : -1;
      if (open >= 0) openStop(open, { fly: false });
    }
    $("topTitle").textContent = view === "days" && cur >= 0 ? fmtDay(DAYS[cur].date) + " · " + DAYS[cur].cityEn : t(TITLES[view] || "Family trip");
  }
  function startDay() { // today during the trip, else the first day
    var t = chinaToday();
    for (var i = 0; i < DAYS.length; i++) if (DAYS[i].date === t) return i;
    return t > DAYS[DAYS.length - 1].date ? DAYS.length - 1 : 0;
  }
  function route() {
    var h = decodeURIComponent(location.hash.slice(1)) || "days", v = h, di = -1;
    var m = h.match(/^day-(\d{4}-\d\d-\d\d)$/);
    if (m) { DAYS.forEach(function (d, i) { if (d.date === m[1]) di = i; }); v = "days"; }
    if (v !== "food" && v !== "info") v = "days";
    if (view) scrollMem[view] = window.scrollY;
    var was = view; view = v;
    document.body.setAttribute("data-view", v);
    ["days", "food", "info"].forEach(function (k) { $("v-" + k).hidden = k !== v; });
    document.querySelectorAll(".tabbar a").forEach(function (a) {
      var on = a.getAttribute("data-tab") === v;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    if (v === "days") {
      requestAnimationFrame(function () {
        if (!map) buildMap();
        map.invalidateSize();
        var target = di >= 0 ? di : cur >= 0 ? cur : startDay();
        if (target !== cur || !layer.getLayers().length) selectDay(target, { keepScroll: was !== "days" });
        else $("topTitle").textContent = fmtDay(DAYS[cur].date) + " · " + DAYS[cur].cityEn;
        if (pendingStop != null) { var k = pendingStop; pendingStop = null; setTimeout(function () { openStop(k); }, 60); }
      });
    } else {
      closeCard(true);
      $("topTitle").textContent = t(TITLES[v]);
      window.scrollTo(0, scrollMem[v] || 0);
    }
    if (v === "info") loadWeather();
  }
  window.addEventListener("hashchange", function () { inApp = true; route(); });

  // ---------- one click handler for the whole page ----------
  document.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest("a[data-app]") : null;
    if (a) { e.preventDefault(); openApp(a.getAttribute("data-app"), a.href); return; }
    var t = e.target.closest ? e.target.closest("[data-day],[data-stop],[data-walk],[data-filter],[data-driver],[data-hotel],[data-city],[data-food],[data-close],[data-lang],[data-showpin],#locate,#mapToggle,#mapFab") : null;
    if (!t) return;
    if (t.id === "mapToggle") { setMapMin(!mapMin); return; }
    if (t.id === "mapFab") { backTo = null; bringMap(function () {}); return; }
    if (t.hasAttribute("data-showpin")) {
      var sp = now[+t.getAttribute("data-showpin")]; backTo = null; t.remove();
      bringMap(function () { if (sp && sp.pin) map.flyTo([sp.pin.lat, sp.pin.lng], 16, { duration: .5 }); });
      return;
    }
    if (t.hasAttribute("data-lang")) { setLang(t.getAttribute("data-lang")); return; }
    if (t.id === "locate") { if (mapMin) setMapMin(false); locate(); return; }
    if (t.hasAttribute("data-close")) { closeCard(); return; }
    if (t.hasAttribute("data-driver")) {
      var st = now[+t.getAttribute("data-driver")];
      if (st) showDriver(hasZh(st.e.zh) ? st.e.zh : "", addrOf(st), tx(st.e.en));
      return;
    }
    if (t.hasAttribute("data-hotel")) { var p = P[t.getAttribute("data-hotel")]; showDriver(p.zh, p.addr_zh, p.name); return; }
    if (t.hasAttribute("data-day")) { selectDay(+t.getAttribute("data-day")); return; }
    if (t.hasAttribute("data-stop")) { openStop(+t.getAttribute("data-stop")); return; }
    if (t.hasAttribute("data-walk")) { zoomWalk(+t.getAttribute("data-walk")); return; }
    if (t.hasAttribute("data-filter")) {
      var f = t.getAttribute("data-filter"); F[f] = !F[f];
      t.setAttribute("aria-pressed", String(F[f])); applyFilters(); closeCard(true); drawDay(false); return;
    }
    if (t.hasAttribute("data-city")) { foodCity = t.getAttribute("data-city"); renderFood(); return; }
    if (t.hasAttribute("data-food")) {
      var b = t.getAttribute("data-food").split(":");
      pendingStop = +b[1];
      var to = "#day-" + DAYS[+b[0]].date;
      if (location.hash === to) route(); else location.hash = to;
    }
  });

  // ---------- start ----------
  function start() {
    P = D.places; D.photos = D.photos || {};
    applyStatic();
    buildModel();
    renderTabs();
    renderFood();
    renderInfo();
    renderChecklist();
    route();
  }

  var get = function (u) { return fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); }); };
  Promise.all([get("data.json"), get("trip-routes.json"), get("routes.resolved.json"),
    get("id.json").catch(function () { return {}; })]).then(function (j) {
    D = j[0]; R = j[1]; RS = j[2]; IDT = j[3]; start();
  }).catch(function () {
    document.querySelector(".app").insertAdjacentHTML("afterbegin",
      '<div class="card" style="margin:16px">' + t("Couldn't load the trip data. Check the connection and reload.") + "</div>");
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
