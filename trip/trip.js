/* Family trip itinerary: a small phone app with four tabs (Days, Map, Food, Info) and a
   page per day. Everything comes from data.json (same folder); photos live in img/
   (Wikimedia Commons, see tools/trip_photos.py); the PDF is made by tools/trip_pdf.py.
   Views follow the address: #days, #day-2026-12-21, #map, #food, #info. */
(function () {
  "use strict";

  var D, P, map, allLayer, dayMarkers = [], dayLines = [], cur = -2, todayIdx = -1, pending = null;
  var foodCity = "all", view = "", scrollMem = {}, inApp = false, weatherLoaded = false;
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
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var WDL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function parts(iso) { var a = iso.split("-").map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])); }
  function fmtDay(iso) { var d = parts(iso); return WD[d.getUTCDay()] + " " + d.getUTCDate() + " " + MO[d.getUTCMonth()]; }
  function fmtLong(iso) { var d = parts(iso); return WDL[d.getUTCDay()] + ", " + d.getUTCDate() + " " + MO[d.getUTCMonth()]; }
  function chip(iso) { var d = parts(iso); return WD[d.getUTCDay()] + " " + d.getUTCDate(); }
  function span(a, b) { // "20–22 Dec", "30 Dec – 1 Jan"
    var x = parts(a), y = parts(b);
    if (a === b) return x.getUTCDate() + " " + MO[x.getUTCMonth()];
    if (x.getUTCMonth() === y.getUTCMonth()) return x.getUTCDate() + "–" + y.getUTCDate() + " " + MO[y.getUTCMonth()];
    return x.getUTCDate() + " " + MO[x.getUTCMonth()] + " – " + y.getUTCDate() + " " + MO[y.getUTCMonth()];
  }
  function chinaToday() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
  // flight and train codes (SQ 839, G262) are the only monospace text; takes escaped text
  function codes(h) { return h.replace(/\b([A-Z]{2} \d{3,4}|[GD]\d{1,4})\b/g, '<span class="code">$1</span>'); }

  // one colour per city (the day colours in data.json follow it)
  var CITY = { Hangzhou: "#2f7d55", Shanghai: "#c8433a", Suzhou: "#2b6cb0", Flying: "#7a8580" };

  // ---------- coordinates ----------
  // WGS-84 (OpenStreetMap, Apple) -> GCJ-02 (Amap). Used only for Amap links.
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
  function decode(s) { // Google encoded polyline, precision 5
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
  function ll(id) { // the place's own pin, or the area it belongs to
    var p = P[id];
    if (!p) return null;
    if (p.lat != null) return [p.lat, p.lng];
    return p.at ? ll(p.at) : null;
  }

  // ---------- photos and placeholders ----------
  // photo id -> img/<id>.jpg (1100 px wide) and img/<id>-s.jpg (480 px)
  function photoOf(id) { var p = P[id]; return p && p.photo && D.photos[p.photo] ? p.photo : null; }
  function img(pid, cls, alt, big) {
    if (!pid || !D.photos[pid]) return "";
    var s = "img/" + pid + "-s.jpg";
    var set = big ? ' srcset="' + s + " 480w, img/" + pid + '.jpg 1100w" sizes="(min-width:640px) 600px, 100vw"' : "";
    return '<img class="' + (cls || "") + '" src="' + s + '"' + set + ' alt="' + esc(alt || "") + '" loading="lazy" decoding="async">';
  }
  // a place with no photo: its first character on a soft tile in the city colour
  function phTile(id, color, name) {
    var p = P[id] || { name: name }, zh = p.zh && /[一-鿿]/.test(p.zh) ? p.zh.match(/[一-鿿]/)[0] : "";
    var ch = zh || (p.name || "?").replace(/^the\s+/i, "").charAt(0).toUpperCase();
    return '<span class="ph' + (zh ? "" : " lat") + '"' + (color ? ' style="--c:' + esc(color) + '"' : "") +
      ' aria-hidden="true"><b' + (zh ? ' lang="zh-CN"' : "") + ">" + esc(ch) + "</b></span>";
  }
  function thumb(id, color) {
    var pid = photoOf(id);
    return '<span class="thumb">' + (pid ? img(pid, "", "") : phTile(id, color)) + "</span>";
  }

  // ---------- icons ----------
  var ICON = {
    area: '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/>',
    food: '<path d="M6 3v7a2 2 0 0 0 4 0V3M8 12v9M16 21V3c-2 1-3 4-3 8h3"/>',
    shop: '<path d="M5 8h14l-1 13H6L5 8zM9 8V6a3 3 0 0 1 6 0v2"/>',
    hotel: '<path d="M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="11.5" r="1.6"/>',
    station: '<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 11h12M9 16l-2 5M15 16l2 5"/>',
    airport: '<path d="M10.5 21 12 15l7 2.5V16l-7-4.5V5a1.5 1.5 0 0 0-3 0v6.5L2 16v1.5L9 15l1.5 6z"/>',
    car: '<path d="M5 17h14v-4l-2-5H7l-2 5v4zM5 13h14M7.5 17v2M16.5 17v2"/>',
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M10 21l2-6-2.5-3 1-5 3.5 3 3 1M9.5 12 7 14"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
    bed: '<path d="M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6"/>',
    left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>'
  };
  var TYPE_LABEL = { area: "Visit", food: "Eat", shop: "Shop", hotel: "Hotel", station: "Station", airport: "Airport" };
  function svg(type) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICON[type] || ICON.area) + "</svg>";
  }
  function markerIcon(type, color, label, pick, small) {
    var sq = type === "hotel" || type === "station" || type === "airport";
    var size = small || (pick ? 26 : 30);
    var inner = label && !sq ? esc(label) : svg(type);
    var badge = label && sq ? '<span class="badge">' + esc(label) + "</span>" : "";
    var style = pick ? "color:" + color + ";border-color:" + color : "background:" + color;
    return L.divIcon({
      className: "",
      html: '<div class="mk' + (sq ? " sq" : "") + (pick ? " pick" : "") + (small ? " sm" : "") + '" style="width:' + size + "px;height:" + size + "px;" + style + '">' + inner + badge + "</div>",
      iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2]
    });
  }

  // ---------- links ----------
  function amap(id) {
    var p = P[id], c = ll(id); if (!c) return "";
    var g = wgs2gcj(c[0], c[1]);
    if (p.lat == null) { // chain / no pin: search near the area
      return "https://uri.amap.com/search?keyword=" + encodeURIComponent(p.zh || p.name) + "&center=" + g[1].toFixed(6) + "," +
        g[0].toFixed(6) + "&city=" + encodeURIComponent(p.city) + "&view=map&src=familytrip&coordinate=gaode&callnative=1";
    }
    return "https://uri.amap.com/marker?position=" + g[1].toFixed(6) + "," + g[0].toFixed(6) + "&name=" +
      encodeURIComponent(p.zh || p.name) + "&src=familytrip&coordinate=gaode&callnative=1";
  }
  function apple(id) {
    var p = P[id], c = ll(id); if (!c) return "";
    if (p.lat == null) return "https://maps.apple.com/?q=" + encodeURIComponent(p.zh || p.name) + "&sll=" + c[0] + "," + c[1];
    return "https://maps.apple.com/?q=" + encodeURIComponent(p.name) + "&ll=" + c[0] + "," + c[1];
  }

  function popupHTML(id) {
    var p = P[id], pid = photoOf(id);
    var h = '<div class="pp">' + (pid ? '<div class="pp-img">' + img(pid, "", p.name) + "</div>" : "") +
      '<div class="pp-in"><div class="pp-t">' + esc(TYPE_LABEL[p.type] || "") + " · " + esc(p.city) + "</div>" +
      "<h4>" + esc(p.name) + "</h4>";
    if (p.zh) h += '<div class="zh" lang="zh-CN">' + esc(p.zh) + "</div>";
    if (p.addr_zh) h += '<div class="addr" lang="zh-CN">' + esc(p.addr_zh) + "</div>";
    if (p.desc) h += '<div class="d">' + esc(p.desc) + "</div>";
    if (p.lat == null && p.at) h += '<div class="d">No exact pin: shown at ' + esc(P[p.at].name) + ". Amap searches nearby.</div>";
    if (p.approx) h += '<div class="ap">Pin is approximate: check the address in Amap.</div>';
    h += '<div class="acts"><button type="button" class="main" data-driver="' + esc(id) + '">' + svg("car") + "Show driver</button>" +
      '<a href="' + esc(amap(id)) + '" target="_blank" rel="noopener">Amap</a>' +
      '<a href="' + esc(apple(id)) + '" target="_blank" rel="noopener">Apple Maps</a></div></div></div>';
    return h;
  }

  // ---------- day facts ----------
  function legOf(day, k) { // how you get from stop k-1 to stop k
    var r = day.route, s = r[k];
    if (k === 0 || r[k - 1].p === s.p) return null;
    if (s.by === "train") return { train: true, text: "High-speed train" + (s.train ? " " + s.train : "") };
    var rt = D.routes && D.routes[r[k - 1].p + ">" + s.p];
    if (!rt) return null;
    return rt.km < 1.2 ? { walk: true, km: rt.km, text: "Short walk, " + rt.km + " km" } : { km: rt.km, text: rt.km + " km by car" };
  }
  function dayKm(day) {
    var km = 0;
    day.route.forEach(function (s, k) { var l = legOf(day, k); if (l && l.km) km += l.km; });
    return Math.round(km);
  }
  function nightHotel(iso) { // where we sleep that night (check-in <= night < check-out)
    var out = null;
    (D.hotels || []).forEach(function (h) {
      (h.nights || []).forEach(function (n) { if (iso >= n[0] && iso < n[1]) out = h; });
    });
    return out;
  }
  function coverOf(i) {
    var d = D.days[i];
    if (d.cover && D.photos[d.cover]) return d.cover;
    for (var k = 0; k < d.route.length; k++) {
      var p = P[d.route[k].p];
      if (p.type === "area" && photoOf(d.route[k].p)) return p.photo;
    }
    return null;
  }
  function ends(route) { // "Jakarta CGK → Singapore → Hangzhou HGH"
    var bits = route.split("→").map(function (s) { return s.trim(); });
    var city = function (s) { var m = s.match(/^(.*?)\s+([A-Z]{3})$/); return m ? { city: m[1], code: m[2] } : { city: s, code: "" }; };
    return { from: city(bits[0]), to: city(bits[bits.length - 1]), via: bits.slice(1, -1).map(function (s) { return city(s).city; }) };
  }
  function flightOf(i) {
    var key = fmtDay(D.days[i].date);
    for (var k = 0; k < D.flights.length; k++) if (D.flights[k].depart.indexOf(key) === 0) return D.flights[k];
    return null;
  }
  // flying days: the flight drawn as a dotted arc between the two airport codes
  function flyArt(i) {
    var f = flightOf(i), e = f ? ends(f.route) : null;
    var a = e ? e.from.code || e.from.city : "", b = e ? e.to.code || e.to.city : "";
    return '<span class="fly-art" aria-hidden="true"><svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMid meet">' +
      '<path class="arc" d="M40 86 Q160 -6 280 86"/><circle class="end" cx="40" cy="86" r="5"/><circle class="end" cx="280" cy="86" r="5"/>' +
      '<g transform="translate(160 40) rotate(90) scale(1.25) translate(-12 -12)"><path class="pl" d="' + ICON.airport.match(/d="([^"]+)"/)[1] + '"/></g>' +
      (a ? '<text x="40" y="112" text-anchor="middle">' + esc(a) + '</text><text x="280" y="112" text-anchor="middle">' + esc(b) + "</text>" : "") +
      (e && e.via.length ? '<text class="via" x="160" y="74" text-anchor="middle">via ' + esc(e.via.join(", ")) + "</text>" : "") +
      "</svg></span>";
  }
  function stayOf(i) { // the city we sleep in (a Suzhou day trip still sleeps in Shanghai)
    var d = D.days[i], h = nightHotel(d.date);
    if (h && h.place) return { city: P[h.place].city, hotel: P[h.place].name };
    return { city: d.city === "Flying" ? "Flying" : d.city, hotel: h ? h.name : "" };
  }

  // ---------- map ----------
  // OpenStreetMap's own tiles (WGS-84, no key). Dark mode darkens them with a CSS filter.
  var TILE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  var ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  var POP = { autoPanPadding: [16, 16], maxWidth: 280, minWidth: 240 };

  function dayPicks(i) { return D.days[i].eat.concat(D.days[i].shop); }

  function buildMap() {
    map = L.map("map", { zoomControl: true, attributionControl: true, tap: true }).setView([30.75, 120.8], 8);
    L.tileLayer(TILE, { maxZoom: 19, attribution: ATTR }).addTo(map);

    D.days.forEach(function (day, i) {
      var r = day.route, lines = [], marks = L.layerGroup();
      for (var k = 1; k < r.length; k++) {
        var a = ll(r[k - 1].p), b = ll(r[k].p);
        if (!a || !b || r[k - 1].p === r[k].p) continue;
        var train = r[k].by === "train", key = r[k - 1].p + ">" + r[k].p;
        var pts = !train && D.routes && D.routes[key] ? decode(D.routes[key].g) : [a, b];
        var casing = L.polyline(pts, { color: "#fff", weight: train ? 0 : 8, opacity: train ? 0 : .8, interactive: false });
        var line = L.polyline(pts, { color: day.color, weight: train ? 3.5 : 4.5, opacity: .9, dashArray: train ? "2 9" : null,
          lineCap: "round", interactive: false });
        lines.push({ casing: casing, line: line, train: train });
        casing.addTo(map); line.addTo(map);
      }
      dayLines.push(lines);

      var nums = {}; // a place visited twice shows "1·4"
      r.forEach(function (s, k) { (nums[s.p] = nums[s.p] || []).push(k + 1); });
      Object.keys(nums).forEach(function (id) {
        var c = ll(id); if (!c) return;
        L.marker(c, { icon: markerIcon(P[id].type, day.color, nums[id].join("·")), zIndexOffset: 500 })
          .bindPopup(popupHTML(id), POP).addTo(marks);
      });
      dayPicks(i).forEach(function (id) {
        if (nums[id] || !P[id] || P[id].lat == null) return;
        L.marker([P[id].lat, P[id].lng], { icon: markerIcon(P[id].type, day.color, "", true) })
          .bindPopup(popupHTML(id), POP).addTo(marks);
      });
      dayMarkers.push(marks);
    });

    // "All days": every place once, coloured by the first day that uses it
    allLayer = L.layerGroup();
    var seen = {};
    D.days.forEach(function (day, i) {
      day.route.forEach(function (s) { seen[s.p] = seen[s.p] || { c: day.color, pick: false }; });
      dayPicks(i).forEach(function (id) { seen[id] = seen[id] || { c: day.color, pick: true }; });
    });
    Object.keys(seen).forEach(function (id) {
      var p = P[id]; if (!p || p.lat == null) return;
      L.marker([p.lat, p.lng], { icon: markerIcon(p.type, seen[id].c, "", seen[id].pick, 22), zIndexOffset: seen[id].pick ? 0 : 400 })
        .bindPopup(popupHTML(id), POP).addTo(allLayer);
    });

    $("legend").innerHTML = ["Hangzhou", "Shanghai", "Suzhou"].map(function (c) {
      return '<span><i style="background:' + CITY[c] + '"></i>' + c + "</span>";
    }).join("") + '<span><svg viewBox="0 0 24 24"><path d="M2 12h20" stroke="currentColor" stroke-width="2.5" stroke-dasharray="2 4"/></svg>Train</span>';

    var h = '<button class="chip" type="button" data-day="-1">All</button>';
    D.days.forEach(function (d, i) {
      h += '<button class="chip" type="button" data-day="' + i + '"><i style="background:' + esc(d.color) + '"></i>' + esc(chip(d.date)) + "</button>";
    });
    $("dayChips").innerHTML = h;
    window.addEventListener("resize", function () { map.invalidateSize(); });
  }

  function boundsFor(i) {
    var pts = [];
    var add = function (id) { var c = ll(id); if (c) pts.push(c); };
    if (i < 0) { Object.keys(P).forEach(function (id) { if (P[id].lat != null) pts.push([P[id].lat, P[id].lng]); }); }
    else { D.days[i].route.forEach(function (s) { add(s.p); }); dayPicks(i).forEach(add); }
    return pts;
  }

  function drawIn(lines) { // the chosen day's route draws itself in
    lines.forEach(function (l) {
      if (l.train) return;
      var el = l.line.getElement && l.line.getElement();
      if (!el || !el.getTotalLength) return;
      var len = el.getTotalLength(); if (!len) return;
      el.style.transition = "none";
      el.style.strokeDasharray = len + " " + len;
      el.style.strokeDashoffset = len;
      el.getBoundingClientRect();
      el.style.transition = "stroke-dashoffset 1.1s ease-out";
      el.style.strokeDashoffset = "0";
      setTimeout(function () { el.style.transition = ""; el.style.strokeDasharray = ""; el.style.strokeDashoffset = ""; }, 1200);
    });
  }

  function selectDay(i, opts) {
    opts = opts || {};
    if (i === cur && !opts.force) return;
    cur = i;
    var whole = i < 0 || !D.days[i].route.length; // a flying day shows the whole trip
    D.days.forEach(function (day, k) {
      var on = whole || k === i;
      dayLines[k].forEach(function (l) {
        l.line.setStyle({ opacity: on ? .95 : .12, weight: (l.train ? 3.5 : 4.5) + (i === k ? 1 : 0) });
        l.casing.setStyle({ opacity: l.train ? 0 : (on ? .8 : 0) });
        if (i === k) { l.casing.bringToFront(); l.line.bringToFront(); }
      });
      if (k === i) dayMarkers[k].addTo(map); else map.removeLayer(dayMarkers[k]);
    });
    if (whole) allLayer.addTo(map); else map.removeLayer(allLayer);
    map.closePopup();
    if (opts.fit !== false) {
      var pts = boundsFor(whole ? -1 : i);
      if (pts.length > 1) map.fitBounds(pts, { padding: [36, 36], maxZoom: 15, animate: !opts.instant });
      else if (pts.length === 1) map.setView(pts[0], 12);
      if (!whole) setTimeout(function () { drawIn(dayLines[i]); }, opts.instant ? 0 : 300);
    }
    document.querySelectorAll(".chip").forEach(function (c) {
      c.setAttribute("aria-pressed", String(+c.getAttribute("data-day") === i));
    });
    var active = document.querySelector('.chip[aria-pressed="true"]'), row = $("dayChips");
    if (active && row.scrollTo) row.scrollTo({ left: active.offsetLeft - row.clientWidth / 2 + active.clientWidth / 2, behavior: "smooth" });
    renderMapDay();
  }

  function renderMapDay() {
    var el = $("mapDay");
    if (cur < 0) {
      el.innerHTML = '<div class="md-tx"><b>Whole trip</b><span>Pick a day above, or tap a pin.</span></div>' +
        '<button class="md-btn" type="button" data-step="1" aria-label="Day 1">' + svg("right") + "</button>";
      return;
    }
    var d = D.days[cur], n = d.route.length, km = dayKm(d);
    el.innerHTML = '<button class="md-btn" type="button" data-step="-1" aria-label="Previous day"' + (cur === 0 ? " disabled" : "") + ">" + svg("left") + "</button>" +
      '<a class="md-tx" href="#day-' + d.date + '"><b><i style="background:' + esc(d.color) + '"></i>Day ' + (cur + 1) + " · " + esc(fmtDay(d.date)) + "</b>" +
      "<span>" + esc(d.title) + "</span>" +
      (n ? "<small>" + n + " stop" + (n > 1 ? "s" : "") + (km ? " · ~" + km + " km" : "") + " · Open the day ›</small>" : "") + "</a>" +
      '<button class="md-btn" type="button" data-step="1" aria-label="Next day"' + (cur === D.days.length - 1 ? " disabled" : "") + ">" + svg("right") + "</button>";
  }

  function showMap() {
    if (!map) buildMap();
    map.invalidateSize();
    var p = pending; pending = null;
    if (p) {
      selectDay(p.day == null ? -1 : p.day, { force: true, instant: true, fit: !p.place });
      if (p.place) openPlace(p.place);
    } else if (cur === -2) selectDay(todayIdx, { instant: true });
  }
  function openPlace(id) {
    var c = ll(id); if (!c) return;
    map.setView(c, Math.max(map.getZoom(), 15), { animate: false }); // the popup then pans itself into view
    var layer = cur < 0 || !D.days[cur].route.length ? allLayer : dayMarkers[cur], found = null;
    if (P[id].lat != null) layer.eachLayer(function (m) { var q = m.getLatLng(); if (!found && q.lat === c[0] && q.lng === c[1]) found = m; });
    if (found) { found.setPopupContent(popupHTML(id)); found.openPopup(); }
    else L.popup(POP).setLatLng(c).setContent(popupHTML(id)).openOn(map);
  }

  // ---------- Days: cover and the list ----------
  function renderHero() {
    var t = D.trip, pid = t.cover && D.photos[t.cover] ? t.cover : null;
    $("heroTitle").textContent = t.title;
    $("heroDates").textContent = t.dates;
    if (pid) $("heroImg").innerHTML = img(pid, "", "", true).replace(' loading="lazy"', ' fetchpriority="high"');
  }

  function renderStatus() {
    var el = $("status"), today = chinaToday(), dep = new Date(D.trip.departure).getTime();
    var first = D.days[0].date, last = D.days[D.days.length - 1].date;
    clearInterval(renderStatus.t);
    if (Date.now() < dep) {
      var tick = function () {
        var s = Math.max(0, Math.floor((dep - Date.now()) / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600);
        if (s === 0) { renderStatus(); return; }
        el.innerHTML = '<span class="pill">' + (d ? d + (d > 1 ? " days" : " day") + ", " : "") + h + (h === 1 ? " hour" : " hours") + " to go</span>";
      };
      tick(); renderStatus.t = setInterval(tick, 60000);
    } else if (today >= first && today <= last) {
      el.innerHTML = '<a class="pill" href="#day-' + today + '">Today: Day ' + (todayIdx + 1) + " ›</a>";
    } else el.innerHTML = '<span class="pill">Trip finished. Welcome home.</span>';
  }

  function renderDayList() {
    var groups = [], last = null;
    D.days.forEach(function (d, i) {
      var st = stayOf(i), key = st.city + "|" + st.hotel;
      if (!last || last.key !== key) { last = { key: key, stay: st, days: [] }; groups.push(last); }
      last.days.push(i);
    });
    $("dayList").innerHTML = groups.map(function (g) {
      var a = D.days[g.days[0]].date, b = D.days[g.days[g.days.length - 1]].date;
      var name = g.stay.city === "Flying" ? "Going home" : g.stay.city;
      return '<section class="group"><header class="gh"><i style="background:' + CITY[g.stay.city] + '"></i><h2>' + esc(name) + "</h2>" +
        "<span>" + esc(span(a, b)) + (g.stay.hotel && g.stay.city !== "Flying" ? " · " + esc(g.stay.hotel) : "") + "</span></header>" +
        '<div class="list">' + g.days.map(dayRow).join("") + "</div></section>";
    }).join("");
  }
  function dayRow(i) {
    var d = D.days[i], dt = parts(d.date), pid = coverOf(i), n = d.route.length;
    var meta = d.city === "Flying" ? "Flight" + (flightOf(i) ? " " + codes(esc(flightOf(i).flights)) : "") :
      (d.city !== stayOf(i).city ? esc(d.city) + " day trip · " : "") + n + " stop" + (n === 1 ? "" : "s") +
      (d.eat.length ? " · " + d.eat.length + " to eat" : "");
    return '<a class="row' + (i === todayIdx ? " is-today" : "") + '" href="#day-' + d.date + '" style="--c:' + esc(d.color) + '">' +
      '<span class="dt"><small>' + WD[dt.getUTCDay()] + "</small><b>" + dt.getUTCDate() + "</b></span>" +
      '<span class="rt"><small>Day ' + (i + 1) + (i === todayIdx ? ' · <em>Today</em>' : "") + "</small><b>" + esc(d.title) + "</b><span>" + meta + "</span></span>" +
      '<span class="thumb">' + (pid ? img(pid, "", "") : d.city === "Flying" ? '<span class="fly-ic">' + svg("airport") + "</span>" : "") + "</span></a>";
  }

  // ---------- one day ----------
  function placeRow(id, i, tag) {
    var p = P[id]; if (!p) return "";
    return '<div class="prow"><button class="pmain" type="button" data-place="' + esc(id) + '" data-day="' + i + '">' + thumb(id, D.days[i].color) +
      '<span class="ptx"><b>' + esc(p.name) + (tag ? ' <span class="tag">' + tag + "</span>" : "") + "</b>" +
      (p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
      (p.desc ? '<span class="ds">' + esc(p.desc) + "</span>" : "") + "</span></button>" +
      '<button class="drv" type="button" data-driver="' + esc(id) + '" aria-label="Show ' + esc(p.name) + ' to a driver">' + svg("car") + "</button></div>";
  }

  function renderDay(i) {
    var d = D.days[i], r = d.route, pid = coverOf(i), hotel = nightHotel(d.date), km = dayKm(d);
    var h = '<div class="dhero" style="--c:' + esc(d.color) + '">' +
      (pid ? img(pid, "", D.photos[pid].label || "", true) : d.city === "Flying" ? flyArt(i) : "") +
      '<div class="dhero-tx"><p>' + esc(fmtLong(d.date)) + (i === todayIdx ? ' · <em>Today</em>' : "") + "</p><h1>" + esc(d.title) + "</h1></div></div>";

    var facts = ['<span><i style="background:' + esc(d.color) + '"></i>' + esc(d.city === "Flying" ? "Travel day" : d.city) + "</span>"];
    if (r.length) facts.push("<span>" + r.length + " stop" + (r.length > 1 ? "s" : "") + "</span>");
    if (km) facts.push("<span>about " + km + " km by road</span>");
    if (hotel) facts.push("<span>" + svg("bed") + esc(hotel.place ? P[hotel.place].name : "No hotel tonight") + "</span>");
    h += '<div class="facts">' + facts.join("") + "</div>";

    if (d.transport && !r.length) h += '<p class="lead">' + codes(esc(d.transport)) + "</p>";

    if (r.length) {
      h += '<h2 class="sh">Plan</h2><ol class="tl" style="--c:' + esc(d.color) + '">';
      r.forEach(function (s, k) {
        var p = P[s.p], leg = legOf(d, k), sp = photoOf(s.p);
        if (leg) h += '<li class="leg' + (leg.train ? " train" : "") + '"><span></span><span class="ax"></span><span class="lt">' +
          svg(leg.train ? "station" : leg.walk ? "walk" : "car") + codes(esc(leg.text)) + "</span></li>";
        h += '<li class="st"><span class="tm">' + esc(s.time || "") + '</span><span class="ax"><i></i></span>' +
          '<button class="sb" type="button" data-place="' + esc(s.p) + '" data-day="' + i + '"><span class="ptx">' +
          "<b>" + esc(p.name) + "</b>" + (p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
          (s.note ? '<span class="ds">' + codes(esc(s.note)) + "</span>" : (p.desc ? '<span class="ds">' + esc(p.desc) + "</span>" : "")) +
          "</span>" + (sp ? '<span class="thumb">' + img(sp, "", "") + "</span>" : "") + "</button></li>";
      });
      h += "</ol>";
      h += '<button class="wide-btn" type="button" data-show-day="' + i + '">' + svg("map") + "See the route on the map</button>";
    }
    if (d.eat.length) h += '<h2 class="sh">Where to eat</h2><div class="list">' + d.eat.map(function (id) { return placeRow(id, i); }).join("") + "</div>";
    if (d.shop.length) h += '<h2 class="sh">Shopping</h2><div class="list">' + d.shop.map(function (id) { return placeRow(id, i); }).join("") + "</div>";
    if ((d.transport && r.length) || d.notes) {
      h += '<h2 class="sh">Good to know</h2><div class="card note">' + (d.transport && r.length ? "<p>" + codes(esc(d.transport)) + "</p>" : "") +
        (d.notes ? "<p>" + codes(esc(d.notes)) + "</p>" : "") + "</div>";
    }
    var prev = D.days[i - 1], next = D.days[i + 1];
    h += '<nav class="pager">' + (prev ? '<a href="#day-' + prev.date + '"><small>Previous</small>' + esc(fmtDay(prev.date)) + "</a>" : "<span></span>") +
      (next ? '<a class="nx" href="#day-' + next.date + '"><small>Next</small>' + esc(fmtDay(next.date)) + "</a>" : "<span></span>") + "</nav>";
    $("dayBody").innerHTML = h;
  }

  // ---------- food & shops ----------
  function renderFood() {
    var cities = ["all", "Hangzhou", "Shanghai", "Suzhou"];
    $("foodCity").innerHTML = cities.map(function (c) {
      return '<button type="button" data-city="' + c + '" aria-pressed="' + (c === foodCity) + '">' + (c === "all" ? "All" : c) + "</button>";
    }).join("");
    var out = "";
    D.days.forEach(function (d, i) {
      var rows = d.eat.concat(d.shop).filter(function (id) { return P[id] && (foodCity === "all" || P[id].city === foodCity); });
      if (!rows.length) return;
      out += '<h2 class="sh sm"><i style="background:' + esc(d.color) + '"></i>Day ' + (i + 1) + " · " + esc(fmtDay(d.date)) + "</h2>" +
        '<div class="list">' + rows.map(function (id) { return placeRow(id, i, P[id].type === "shop" ? "Shop" : ""); }).join("") + "</div>";
    });
    $("foodList").innerHTML = out || '<p class="fine">Nothing here.</p>';
  }

  // ---------- info ----------
  function renderInfo() {
    $("flights").innerHTML = D.flights.map(function (f) {
      var e = ends(f.route);
      return '<div class="ticket"><div class="tk-top"><span>' + esc(f.who) + '</span><span class="code">' + esc(f.flights) + "</span></div>" +
        '<div class="tk-route"><div><b>' + esc(e.from.code || e.from.city) + "</b><span>" + esc(e.from.city) + "</span></div>" +
        '<div class="tk-mid">' + svg("airport") + (e.via.length ? "<span>via " + esc(e.via.join(", ")) + "</span>" : "") + "</div>" +
        '<div class="r"><b>' + esc(e.to.code || e.to.city) + "</b><span>" + esc(e.to.city) + "</span></div></div>" +
        '<div class="tk-times"><div><small>Depart</small>' + esc(f.depart) + '</div><div class="r"><small>Arrive</small>' + esc(f.arrive) + "</div></div>" +
        (f.note ? '<p class="tk-note">' + codes(esc(f.note)) + "</p>" : "") + "</div>";
    }).join("");
    $("trains").innerHTML = D.trains.map(function (t) {
      var booked = t.status === "booked";
      return '<div class="ticket train"><div class="tk-top"><span>' + esc(fmtDay(t.date)) + (t.train ? ' · <span class="code">' + esc(t.train) + "</span>" : "") + "</span>" +
        '<span class="status' + (booked ? " ok" : "") + '">' + (booked ? "Booked" : "To book") + "</span></div>" +
        '<div class="tk-route"><div><b>' + esc(t.dep || "—") + "</b><span>" + esc(t.from) + "</span></div>" +
        '<div class="tk-mid">' + svg("station") + "</div>" +
        '<div class="r"><b>' + esc(t.arr || "—") + "</b><span>" + esc(t.to) + "</span></div></div>" +
        (t.price ? '<p class="tk-note">' + esc(t.price) + "</p>" : "") + (t.note ? '<p class="tk-note">' + codes(esc(t.note)) + "</p>" : "") + "</div>";
    }).join("");
    $("hotels").innerHTML = D.hotels.map(function (h) {
      var p = h.place ? P[h.place] : null;
      return '<div class="hotel">' + (p ? thumb(h.place, CITY[p.city]) : '<span class="thumb">' + phTile("", CITY.Flying, h.name) + "</span>") +
        '<div class="htx"><small>' + esc(h.stays.join(" · ")) + "</small>" +
        "<b>" + esc(p ? p.name : h.name) + "</b>" +
        (p && p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
        (p && p.addr_zh ? '<span class="addr" lang="zh-CN">' + esc(p.addr_zh) + "</span>" : "") +
        (h.note ? '<span class="ds">' + esc(h.note) + "</span>" : "") +
        (p ? '<span class="acts"><button type="button" class="main" data-driver="' + esc(h.place) + '">' + svg("car") + "Show driver</button>" +
          '<button type="button" data-place="' + esc(h.place) + '">' + svg("map") + "Map</button></span>" : "") + "</div></div>";
    }).join("");
    var tp = D.to_place || [];
    $("toPlace").innerHTML = tp.length ? '<h2 class="sh">Still to fit in</h2><div class="card"><ul class="plain">' +
      tp.map(function (t) { return "<li><b>" + esc(t.name) + "</b>" + (t.note ? " <span>" + esc(t.note) + "</span>" : "") + "</li>"; }).join("") + "</ul></div>" : "";
    var ids = Object.keys(D.photos).filter(function (k) { return D.photos[k].src; });
    $("creditList").innerHTML = ids.map(function (k) {
      var ph = D.photos[k];
      return "<li>" + esc(ph.label || k) + ': <a href="' + esc(ph.src) + '" target="_blank" rel="noopener">' + esc(ph.credit || "Wikimedia Commons") + "</a>" +
        (ph.license ? ", " + esc(ph.license) : "") + "</li>";
    }).join("");
  }

  function renderChecklist() {
    var done = store("trip_check_v1") || {};
    $("checklist").innerHTML = D.checklist.map(function (c) {
      return '<li><label><input type="checkbox" data-check="' + esc(c.id) + '"' + (done[c.id] ? " checked" : "") + "><span>" + codes(esc(c.text)) + "</span></label></li>";
    }).join("");
    var count = function () {
      var n = D.checklist.filter(function (c) { return done[c.id]; }).length;
      $("checkCount").textContent = n + " of " + D.checklist.length;
      $("checkBar").style.width = (100 * n / D.checklist.length) + "%";
    };
    count();
    $("checklist").addEventListener("change", function (e) {
      var id = e.target.getAttribute("data-check"); if (!id) return;
      done[id] = e.target.checked; store("trip_check_v1", done); count();
    });
  }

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
      var list = Array.isArray(j) ? j : [j];
      $("weatherGrid").innerHTML = list.map(function (w, k) {
        var dd = w.daily, head = '<th scope="col"><span class="sr">Day</span></th>', ic = '<th scope="row"><span class="sr">Sky</span></th>',
          hi = '<th scope="row">High / low</th>', rain = '<th scope="row">Chance of rain, %</th>';
        dd.time.forEach(function (t, n) {
          var e = wx(dd.weather_code[n]);
          head += "<th>" + esc(WD[parts(t).getUTCDay()]) + "<br>" + parts(t).getUTCDate() + "</th>";
          ic += "<td>" + wxIcon(e[1], e[2]) + "</td>";
          hi += '<td><span class="hi">' + Math.round(dd.temperature_2m_max[n]) + '°</span><br><span class="lo">' + Math.round(dd.temperature_2m_min[n]) + "°</span></td>";
          rain += '<td class="lo">' + (dd.precipitation_probability_max[n] == null ? "–" : dd.precipitation_probability_max[n]) + "</td>";
        });
        return '<div class="card wx"><h3>' + esc(c[k].name) + "</h3><table><tr>" + head +
          "</tr><tr>" + ic + "</tr><tr>" + hi + "</tr><tr>" + rain + "</tr></table></div>";
      }).join("");
      $("weather").hidden = false;
    }).catch(function () { clearTimeout(timer); });
  }

  // ---------- show to driver ----------
  function showDriver(id) {
    var p = P[id]; if (!p) return;
    $("driverZh").textContent = p.zh || p.name;
    $("driverAddr").textContent = p.addr_zh || "";
    $("driverEn").textContent = p.zh ? p.name : "No Chinese name saved for this place: open it in Amap and show the map instead.";
    $("driver").hidden = false;
    try { history.pushState({ driver: 1 }, ""); } catch (e) {}
  }
  function hideDriver() { $("driver").hidden = true; }
  $("driverClose").addEventListener("click", function () { if (history.state && history.state.driver) history.back(); else hideDriver(); });
  window.addEventListener("popstate", function () { if (!$("driver").hidden) hideDriver(); });

  // ---------- views ----------
  var TITLES = { days: "Family trip", map: "Map", food: "Family trip", info: "Family trip" };
  function route() {
    var h = decodeURIComponent(location.hash.slice(1)) || "days", v = h, di = -1;
    var m = h.match(/^day-(\d{4}-\d\d-\d\d)$/);
    if (m) { D.days.forEach(function (d, i) { if (d.date === m[1]) di = i; }); v = di < 0 ? "days" : "day"; }
    if (!TITLES[v] && v !== "day") v = "days";
    if (view) scrollMem[view === "day" ? "day" : view] = window.scrollY;
    var was = view; view = v;
    document.body.setAttribute("data-view", v);
    ["days", "day", "map", "food", "info"].forEach(function (k) { $("v-" + k).hidden = k !== v; });
    document.querySelectorAll(".tabbar a").forEach(function (a) {
      var on = a.getAttribute("data-tab") === (v === "day" ? "days" : v);
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    $("back").hidden = v !== "day";
    $("brand").hidden = v === "day";
    $("topTitle").textContent = v === "day" ? "Day " + (di + 1) + " · " + fmtDay(D.days[di].date) : TITLES[v];
    if (v === "day") { renderDay(di); window.scrollTo(0, 0); }
    else window.scrollTo(0, was === "day" && v === "days" ? (scrollMem.days || 0) : (scrollMem[v] || 0));
    if (v === "map") requestAnimationFrame(showMap);
    if (v === "info") loadWeather();
  }
  window.addEventListener("hashchange", function () { inApp = true; route(); });
  $("back").addEventListener("click", function () { if (inApp && history.length > 1) history.back(); else location.hash = "#days"; });

  // ---------- one click handler for the whole page ----------
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-place],[data-show-day],[data-driver],[data-step],.chip,[data-city]") : null;
    if (!t) return;
    if (t.hasAttribute("data-driver")) { showDriver(t.getAttribute("data-driver")); return; }
    if (t.closest(".leaflet-popup")) return;
    if (t.classList.contains("chip")) { selectDay(+t.getAttribute("data-day"), { force: true }); return; }
    if (t.hasAttribute("data-step")) {
      selectDay(Math.max(0, Math.min(D.days.length - 1, cur + +t.getAttribute("data-step"))), { force: true });
      return;
    }
    if (t.hasAttribute("data-city")) { foodCity = t.getAttribute("data-city"); renderFood(); return; }
    var d = t.getAttribute("data-day");
    if (t.hasAttribute("data-show-day")) pending = { day: +t.getAttribute("data-show-day") };
    else pending = { day: d == null ? (cur < 0 ? null : cur) : +d, place: t.getAttribute("data-place") };
    if (view === "map") showMap(); else location.hash = "#map";
  });

  // ---------- start ----------
  function start() {
    P = D.places; D.photos = D.photos || {};
    var today = chinaToday();
    D.days.forEach(function (d, i) { if (d.date === today) todayIdx = i; });
    renderHero();
    renderStatus();
    renderDayList();
    renderFood();
    renderInfo();
    renderChecklist();
    route();
  }

  async function sha256(s) {
    var buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }
  function gate(next) {
    var want = (D.trip.passcode_sha256 || "").toLowerCase();
    if (!want || store("trip_pass") === want) return next();
    $("gate").hidden = false;
    $("gateForm").addEventListener("submit", function (e) {
      e.preventDefault();
      sha256($("gateInput").value.trim()).then(function (h) {
        if (h === want) { store("trip_pass", h); $("gate").hidden = true; next(); }
        else $("gateErr").hidden = false;
      });
    });
  }

  fetch("data.json").then(function (r) { return r.json(); }).then(function (j) { D = j; gate(start); })
    .catch(function () {
      document.querySelector(".app").insertAdjacentHTML("afterbegin",
        '<div class="card" style="margin:16px">Couldn\'t load the trip data. Check the connection and reload.</div>');
    });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
