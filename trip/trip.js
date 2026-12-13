/* Family trip itinerary. Everything it shows comes from data.json (same folder);
   photos live in img/ (from Wikimedia Commons, see tools/trip_photos.py). */
(function () {
  "use strict";

  var D, P, map, allLayer, dayMarkers = [], dayLines = [], cur = -2, todayIdx = -1, lockUntil = 0;
  var WIDE = window.matchMedia("(min-width: 980px)");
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
  function chinaToday() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }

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

  // ---------- photos ----------
  // photo id -> img/<id>.jpg (1100 px wide) and img/<id>-s.jpg (480 px)
  function photoOf(id) { var p = P[id]; return p && p.photo && D.photos[p.photo] ? p.photo : null; }
  function img(pid, cls, alt, big) {
    if (!pid || !D.photos[pid]) return "";
    var s = "img/" + pid + "-s.jpg";
    var set = big ? ' srcset="' + s + " 480w, img/" + pid + '.jpg 1100w" sizes="(min-width:980px) 50vw, 100vw"' : "";
    return '<img class="' + cls + '" src="' + s + '"' + set + ' alt="' + esc(alt || "") + '" loading="lazy" decoding="async">';
  }
  // flight and train codes (SQ 839, G262) are the only monospace text; takes escaped text
  function codes(h) { return h.replace(/\b([A-Z]{2} \d{3,4}|[GD]\d{1,4})\b/g, '<span class="code">$1</span>'); }
  // a place with no photo: its first character as a tile, in the day's colour
  function phTile(id, color, name) {
    var p = P[id] || { name: name }, zh = p.zh && /[\u4e00-\u9fff]/.test(p.zh) ? p.zh.match(/[\u4e00-\u9fff]/)[0] : "";
    var ch = zh || (p.name || "?").replace(/^the\s+/i, "").charAt(0).toUpperCase();
    return '<span class="ph-tile' + (zh ? "" : " lat") + '"' + (color ? ' style="--c:' + esc(color) + '"' : "") +
      ' aria-hidden="true"><b' + (zh ? ' lang="zh-CN"' : "") + ">" + esc(ch) + "</b></span>";
  }
  // flying days: the flight drawn as a dotted arc between the two airport codes
  function flightOf(i) {
    var key = fmtDay(D.days[i].date);
    for (var k = 0; k < D.flights.length; k++) if (D.flights[k].depart.indexOf(key) === 0) return D.flights[k];
    return null;
  }
  function flyArt(i) {
    var f = flightOf(i), e = f ? ends(f.route) : null;
    var a = e ? e.from.code || e.from.city : "", b = e ? e.to.code || e.to.city : "";
    return '<span class="fly-art" aria-hidden="true"><svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMid meet">' +
      '<path class="arc" d="M40 86 Q160 -6 280 86"/><circle class="end" cx="40" cy="86" r="5"/><circle class="end" cx="280" cy="86" r="5"/>' +
      '<g transform="translate(160 40) rotate(90) scale(1.25) translate(-12 -12)"><path class="pl" d="' +
      "M10.5 21 12 15l7 2.5V16l-7-4.5V5a1.5 1.5 0 0 0-3 0v6.5L2 16v1.5L9 15l1.5 6z" + '"/></g>' +
      (a ? '<text x="40" y="112" text-anchor="middle">' + esc(a) + '</text><text x="280" y="112" text-anchor="middle">' + esc(b) + "</text>" : "") +
      (e && e.via.length ? '<text class="via" x="160" y="74" text-anchor="middle">via ' + esc(e.via.join(", ")) + "</text>" : "") +
      "</svg></span>";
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
  // one colour per city (the day colours in data.json follow it)
  var CITY = { Hangzhou: "#2f7d55", Shanghai: "#c8433a", Suzhou: "#2b6cb0", Flying: "#7a8580" };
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
    var h = '<div class="pp">' + (pid ? '<div class="pp-img">' + img(pid, "", p.name) + (p.dish ? '<span class="dish">' + esc(p.dish) + "</span>" : "") + "</div>" : "") +
      '<div class="pp-in"><div class="t">' + esc(TYPE_LABEL[p.type] || "") + " · " + esc(p.city) + "</div>" +
      "<h4>" + esc(p.name) + "</h4>";
    if (p.zh) h += '<div class="zh" lang="zh-CN">' + esc(p.zh) + "</div>";
    if (p.addr_zh) h += '<div class="addr" lang="zh-CN">' + esc(p.addr_zh) + "</div>";
    if (p.desc) h += '<div class="d">' + esc(p.desc) + "</div>";
    if (p.lat == null && p.at) h += '<div class="d">No exact pin: shown at ' + esc(P[p.at].name) + ". Amap searches nearby.</div>";
    if (p.approx) h += '<div class="ap">Pin is approximate: check the address in Amap.</div>';
    h += '<div class="acts"><button type="button" class="main" data-driver="' + esc(id) + '">Show to driver</button>' +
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
    return rt.km < 1.2 ? { walk: true, km: rt.km, text: "Short walk · " + rt.km + " km" } : { km: rt.km, text: rt.km + " km by car" };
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

  // ---------- map ----------
  // OpenStreetMap's own tiles (WGS-84, no key; CARTO now wants one). Dark mode darkens
  // them with a CSS filter (trip.css) instead of loading a second set.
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
    }).join("") + '<span class="sep"></span>' + ["area", "food", "shop", "hotel", "station"].map(function (t) {
      return "<span>" + svg(t) + TYPE_LABEL[t] + "</span>";
    }).join("") + '<span><svg viewBox="0 0 24 24"><path d="M2 12h20" stroke="currentColor" stroke-width="2.5" stroke-dasharray="2 4"/></svg>Train</span>';

    window.addEventListener("resize", function () { map.invalidateSize(); });
  }

  function boundsFor(i) {
    var pts = [];
    var add = function (id) { var c = ll(id); if (c) pts.push(c); };
    if (i < 0) { Object.keys(P).forEach(function (id) { if (P[id].lat != null) pts.push([P[id].lat, P[id].lng]); }); }
    else { D.days[i].route.forEach(function (s) { add(s.p); }); dayPicks(i).forEach(add); }
    return pts;
  }

  // the chosen day's route draws itself in
  function drawIn(lines) {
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

  // ---------- picking a day ----------
  function selectDay(i, opts) {
    opts = opts || {};
    if (i === cur && !opts.force) return;
    cur = i;
    var whole = i < 0 || !D.days[i].route.length; // a flying day shows the whole trip
    D.days.forEach(function (day, k) {
      var on = whole || k === i;
      dayLines[k].forEach(function (l) {
        l.line.setStyle({ opacity: on ? .95 : .14, weight: (l.train ? 3.5 : 4.5) + (i === k ? 1 : 0) });
        l.casing.setStyle({ opacity: l.train ? 0 : (on ? .8 : 0) });
        if (i === k) { l.casing.bringToFront(); l.line.bringToFront(); }
      });
      if (k === i) dayMarkers[k].addTo(map); else map.removeLayer(dayMarkers[k]);
    });
    if (whole) allLayer.addTo(map); else map.removeLayer(allLayer);
    map.closePopup();
    if (opts.fit !== false) {
      var pts = boundsFor(whole ? -1 : i);
      if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15, animate: !opts.instant });
      else if (pts.length === 1) map.setView(pts[0], 12);
      if (!whole) setTimeout(function () { drawIn(dayLines[i]); }, opts.instant ? 0 : 300);
    }
    document.querySelectorAll(".chip").forEach(function (c) {
      c.setAttribute("aria-pressed", String(+c.getAttribute("data-day") === i));
    });
    var active = document.querySelector('.chip[aria-pressed="true"]'), row = $("dayChips");
    if (active && row.scrollTo) row.scrollTo({ left: active.offsetLeft - row.clientWidth / 2 + active.clientWidth / 2, behavior: "smooth" });
    document.querySelectorAll(".dsec").forEach(function (c) { c.classList.toggle("is-on", +c.getAttribute("data-day") === i); });
    renderMapDay();
  }

  function renderMapDay() {
    var el = $("mapDay");
    if (cur < 0) {
      el.innerHTML = '<span class="md-dot" style="background:var(--ml-accent)"></span><div class="md-tx"><b>Whole trip</b><span>' +
        D.days.length + " days · pick a day above, or tap a pin</span></div>" +
        '<button class="md-btn" type="button" data-step="1" aria-label="Day 1">' + svg("right") + "</button>";
      return;
    }
    var d = D.days[cur], n = d.route.length, km = dayKm(d);
    el.innerHTML = '<button class="md-btn" type="button" data-step="-1" aria-label="Previous day"' + (cur === 0 ? " disabled" : "") + ">" + svg("left") + "</button>" +
      '<span class="md-dot" style="background:' + esc(d.color) + '"></span>' +
      '<div class="md-tx"><b>Day ' + (cur + 1) + " · " + esc(fmtDay(d.date)) + " · " + esc(d.city) + "</b><span>" + esc(d.title) + "</span>" +
      (n ? '<span class="md-meta">' + n + " stop" + (n > 1 ? "s" : "") + (km ? " · ~" + km + " km by road" : "") + "</span>" : "") + "</div>" +
      '<button class="md-btn" type="button" data-step="1" aria-label="Next day"' + (cur === D.days.length - 1 ? " disabled" : "") + ">" + svg("right") + "</button>";
  }

  // ---------- map pane: inline / full screen on phones, side column on wide screens ----------
  // On a phone the map in the page is a preview (the page scrolls over it); tapping it
  // opens it full screen, where it pans and zooms.
  // On a wide screen the scroll wheel scrolls the page until you click the map (zoom with
  // the + / - buttons meanwhile); leaving the map hands the wheel back to the page.
  var wheelOn = false;
  function setInteractive() {
    var full = document.body.classList.contains("map-open"), on = WIDE.matches || full;
    ["dragging", "touchZoom", "doubleClickZoom", "scrollWheelZoom", "boxZoom", "keyboard"].forEach(function (h) {
      var yes = h === "scrollWheelZoom" ? full || (WIDE.matches && wheelOn) : on;
      if (map[h]) { if (yes) map[h].enable(); else map[h].disable(); }
    });
  }
  function wheelGuard() {
    var box = map.getContainer(), hint = document.createElement("div"), t;
    hint.className = "map-hint"; hint.textContent = "Click the map to zoom with the scroll wheel";
    box.parentNode.appendChild(hint);
    map.on("click", function () { if (!wheelOn) { wheelOn = true; setInteractive(); hint.classList.remove("on"); } });
    box.addEventListener("mouseleave", function () { if (wheelOn) { wheelOn = false; setInteractive(); } });
    box.addEventListener("wheel", function () {
      if (!WIDE.matches || wheelOn) return;
      hint.classList.add("on"); clearTimeout(t); t = setTimeout(function () { hint.classList.remove("on"); }, 1400);
    }, { passive: true });
  }
  function openMap() {
    if (WIDE.matches || document.body.classList.contains("map-open")) return;
    document.body.classList.add("map-open");
    try { history.pushState({ map: 1 }, ""); } catch (e) {}
    map.invalidateSize(); setInteractive();
  }
  function closeMap() {
    if (!document.body.classList.contains("map-open")) return;
    document.body.classList.remove("map-open");
    map.invalidateSize(); setInteractive();
  }

  function openPlace(id, dayIdx) {
    openMap();
    if (dayIdx != null && dayIdx !== cur) selectDay(dayIdx, { fit: false });
    var c = ll(id); if (!c) return;
    map.invalidateSize();
    map.setView(c, Math.max(map.getZoom(), 15), { animate: false }); // the popup then pans itself fully into view
    var layer = cur < 0 || !D.days[cur].route.length ? allLayer : dayMarkers[cur], found = null;
    if (P[id].lat != null) layer.eachLayer(function (m) { var p = m.getLatLng(); if (!found && p.lat === c[0] && p.lng === c[1]) found = m; });
    if (found) { found.setPopupContent(popupHTML(id)); found.openPopup(); }
    else L.popup(POP).setLatLng(c).setContent(popupHTML(id)).openOn(map);
  }

  function showDayOnMap(i) {
    if (WIDE.matches) { goToDay(i); return; }
    openMap();
    selectDay(i, { force: true, instant: true });
  }

  function goToDay(i) { // scroll the itinerary to a day (the map follows on wide screens)
    var sec = document.querySelector('.dsec[data-day="' + i + '"]');
    if (!sec) return;
    lockUntil = Date.now() + 1200;
    selectDay(i);
    sec.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- rendering: cover, at a glance ----------
  function renderCover() {
    var t = D.trip, pid = t.cover && D.photos[t.cover] ? t.cover : null;
    $("heroTitle").textContent = t.title;
    $("heroDates").textContent = t.dates;
    $("tripTitle").textContent = t.title;
    if (pid) {
      $("coverImg").innerHTML = img(pid, "", "", true).replace(' loading="lazy"', ' fetchpriority="high"');
    }
    var cities = {}, hotels = (D.hotels || []).filter(function (h) { return h.place; }).length;
    D.days.forEach(function (d) { if (d.city !== "Flying") cities[d.city] = 1; });
    $("coverSub").textContent = D.days.length + " days · " + Object.keys(cities).length + " cities · " + hotels + " hotels";
  }

  function renderGlance() {
    $("glanceRow").innerHTML = D.days.map(function (d, i) {
      var pid = coverOf(i);
      return '<button class="gl" type="button" data-goto="' + i + '" style="--c:' + esc(d.color) + '">' +
        '<span class="gl-img">' + (pid ? img(pid, "", "") : d.city === "Flying" ? flyArt(i) : phTile(d.route.length ? d.route[0].p : "", d.color)) +
        '<span class="gl-n">' + (i + 1) + "</span>" + (i === todayIdx ? '<span class="gl-today">Today</span>' : "") + "</span>" +
        '<span class="gl-d">' + esc(fmtDay(d.date)) + " · " + esc(d.city) + "</span>" +
        '<span class="gl-t">' + esc(d.title) + "</span></button>";
    }).join("");
  }

  function renderChips() {
    var h = '<button class="chip" type="button" data-day="-1">All days</button>';
    D.days.forEach(function (d, i) {
      h += '<button class="chip" type="button" data-day="' + i + '" title="' + esc(fmtDay(d.date) + " · " + d.city) + '">' +
        '<i style="background:' + esc(d.color) + '"></i>' + esc(chip(d.date)) + (i === todayIdx ? ' <span class="today">Today</span>' : "") + "</button>";
    });
    $("dayChips").innerHTML = h;
  }

  // ---------- rendering: the days ----------
  function eatCard(id, i, inFood) {
    var p = P[id]; if (!p) return "";
    var pid = photoOf(id), d = D.days[i];
    var name = ll(id) ? '<button class="eat-link" type="button" data-place="' + esc(id) + '" data-day="' + i + '">' + esc(p.name) + "</button>" : esc(p.name);
    return '<article class="eat" style="--c:' + esc(d.color) + '">' +
      '<div class="eat-img">' + (pid ? img(pid, "", p.dish || p.name) : phTile(id, d.color)) +
      (p.dish ? '<span class="dish">' + esc(p.dish) + "</span>" : "") +
      (inFood ? '<span class="when">Day ' + (i + 1) + " · " + esc(chip(d.date)) + "</span>" : "") + "</div>" +
      '<button class="drv" type="button" data-driver="' + esc(id) + '" aria-label="Show ' + esc(p.name) + ' to a driver" title="Show to driver">' + svg("car") + "</button>" +
      '<div class="eat-tx"><span class="kind">' + (p.type === "shop" ? "Shop" : "Eat") + " · " + esc(p.city) + "</span>" +
      "<h4>" + name + "</h4>" + (p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
      (p.desc ? "<p>" + esc(p.desc) + "</p>" : "") + "</div></article>";
  }

  function shopRow(id, i) {
    var p = P[id]; if (!p) return "";
    var pid = photoOf(id);
    return '<button class="shop" type="button" data-place="' + esc(id) + '" data-day="' + i + '">' +
      (pid ? img(pid, "shop-img", p.name) : '<span class="shop-img">' + phTile(id, D.days[i].color) + "</span>") +
      '<span class="shop-tx"><b>' + esc(p.name) + "</b>" + (p.zh ? ' <span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
      (p.desc ? "<span>" + esc(p.desc) + "</span>" : "") + "</span>" + svg("right") + "</button>";
  }

  function daySection(i) {
    var d = D.days[i], r = d.route, pid = coverOf(i), hotel = nightHotel(d.date), km = dayKm(d);
    var h = '<section class="dsec' + (i === cur ? " is-on" : "") + '" id="day-' + d.date + '" data-day="' + i + '" style="--c:' + esc(d.color) + '">';
    h += '<header class="dhead">' +
      (pid ? '<figure class="dcover">' + img(pid, "", D.photos[pid].label || "", true) + "</figure>" :
        '<div class="dcover fly">' + (d.city === "Flying" ? flyArt(i) : phTile(r.length ? r[0].p : "", d.color)) + "</div>") +
      '<div class="dtitle"><div class="dnum"><span>Day</span><b>' + (i + 1) + "</b></div>" +
      '<div class="dtx"><p class="ddate">' + esc(fmtLong(d.date)) + " · " + esc(d.city) + (i === todayIdx ? ' <span class="pill">Today</span>' : "") + "</p>" +
      "<h2>" + esc(d.title) + "</h2></div></div></header>";

    // quick facts
    var facts = [];
    if (r.length) facts.push(svg("area") + r.length + " stop" + (r.length > 1 ? "s" : ""));
    if (km) facts.push(svg("car") + "~" + km + " km by road");
    var trains = r.filter(function (s) { return s.by === "train"; });
    if (trains.length) facts.push(svg("station") + (trains.some(function (s) { return s.train; }) ?
      "Train " + trains.map(function (s) { return codes(esc(s.train || "")); }).filter(Boolean).join(", ") :
      trains.length > 1 ? "Train both ways" : "Train"));
    if (hotel) facts.push(svg("bed") + (hotel.place ? "Sleep: " + esc(P[hotel.place].name) : "No hotel tonight"));
    if (facts.length) h += '<ul class="facts">' + facts.map(function (f) { return "<li>" + f + "</li>"; }).join("") + "</ul>";

    if (d.transport && !r.length) h += '<p class="lead">' + codes(esc(d.transport)) + "</p>";

    // timeline
    if (r.length) {
      h += '<ol class="tl">';
      r.forEach(function (s, k) {
        var p = P[s.p], leg = legOf(d, k), sp = photoOf(s.p);
        if (leg) h += '<li class="tl-leg' + (leg.train ? " train" : "") + '"><span>' + svg(leg.train ? "station" : leg.walk ? "walk" : "car") + codes(esc(leg.text)) + "</span></li>";
        h += '<li class="tl-stop"><span class="tl-dot">' + (k + 1) + "</span>" +
          '<button class="tl-card" type="button" data-place="' + esc(s.p) + '" data-day="' + i + '">' +
          (sp ? img(sp, "tl-img", p.name) : '<span class="tl-img">' + phTile(s.p, d.color) + "</span>") +
          '<span class="tl-tx"><span class="kind">' + (s.time ? '<b class="time">' + esc(s.time) + "</b>" : "") + esc(TYPE_LABEL[p.type] || "") + "</span>" +
          '<span class="nm">' + esc(p.name) + "</span>" + (p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
          (s.note ? '<span class="nt">' + codes(esc(s.note)) + "</span>" : (p.desc ? '<span class="ds">' + esc(p.desc) + "</span>" : "")) +
          "</span></button></li>";
      });
      h += "</ol>";
      h += '<button class="routebtn" type="button" data-show-day="' + i + '">' + svg("map") + "<span>See Day " + (i + 1) + "&rsquo;s route on the map</span>" + svg("right") + "</button>";
    }

    if (d.eat.length) h += '<div class="dsub"><h3>Where to eat</h3><div class="eats">' + d.eat.map(function (id) { return eatCard(id, i); }).join("") + "</div></div>";
    if (d.shop.length) h += '<div class="dsub"><h3>Shopping</h3><div class="shops">' + d.shop.map(function (id) { return shopRow(id, i); }).join("") + "</div></div>";
    if ((d.transport && r.length) || d.notes) {
      h += '<aside class="tips">' + (d.transport && r.length ? "<p><b>Getting around</b>" + codes(esc(d.transport)) + "</p>" : "") +
        (d.notes ? "<p><b>Good to know</b>" + codes(esc(d.notes)) + "</p>" : "") + "</aside>";
    }
    return h + "</section>";
  }

  function renderDays() {
    $("plan").innerHTML = D.days.map(function (d, i) { return daySection(i); }).join("");
    var tp = D.to_place || [];
    if (tp.length) {
      $("plan").insertAdjacentHTML("beforeend", '<div class="toplace"><h3>Still to fit in</h3><ul>' +
        tp.map(function (t) { return "<li><b>" + esc(t.name) + "</b>" + (t.note ? " <span>" + esc(t.note) + "</span>" : "") + "</li>"; }).join("") + "</ul></div>");
    }
  }

  // ---------- food & shops ----------
  var foodType = "all";
  function renderFood() {
    var sel = $("foodDay");
    if (!sel.options.length) {
      sel.innerHTML = '<option value="-1">All days</option>' + D.days.map(function (d, i) {
        return (d.eat.length || d.shop.length) ? '<option value="' + i + '">Day ' + (i + 1) + " · " + esc(fmtDay(d.date) + " · " + d.city) + "</option>" : "";
      }).join("");
    }
    var day = +sel.value, out = [];
    D.days.forEach(function (d, i) {
      if (day >= 0 && i !== day) return;
      if (foodType !== "shop") d.eat.forEach(function (id) { out.push(eatCard(id, i, true)); });
      if (foodType !== "eat") d.shop.forEach(function (id) { out.push(eatCard(id, i, true)); });
    });
    $("foodList").innerHTML = out.length ? out.join("") : '<p class="small">Nothing for this filter.</p>';
  }

  // ---------- travel ----------
  function ends(route) { // "Jakarta CGK → Singapore → Hangzhou HGH"
    var bits = route.split("→").map(function (s) { return s.trim(); });
    var city = function (s) { var m = s.match(/^(.*?)\s+([A-Z]{3})$/); return m ? { city: m[1], code: m[2] } : { city: s, code: "" }; };
    return { from: city(bits[0]), to: city(bits[bits.length - 1]), via: bits.slice(1, -1).map(function (s) { return city(s).city; }) };
  }
  function renderTravel() {
    $("flights").innerHTML = D.flights.map(function (f) {
      var e = ends(f.route);
      return '<div class="ticket"><div class="tk-top"><span>' + esc(f.who) + '</span><span class="pill">' + codes(esc(f.flights)) + "</span></div>" +
        '<div class="tk-route"><div><b>' + esc(e.from.code || e.from.city) + "</b><span>" + esc(e.from.city) + "</span></div>" +
        '<div class="tk-mid">' + svg("airport") + (e.via.length ? "<span>via " + esc(e.via.join(", ")) + "</span>" : "") + "</div>" +
        '<div class="r"><b>' + esc(e.to.code || e.to.city) + "</b><span>" + esc(e.to.city) + "</span></div></div>" +
        '<div class="tk-times"><div><span>Depart</span>' + esc(f.depart) + '</div><div class="r"><span>Arrive</span>' + esc(f.arrive) + "</div></div>" +
        (f.note ? '<p class="tk-note">' + codes(esc(f.note)) + "</p>" : "") + "</div>";
    }).join("");
    $("trains").innerHTML = D.trains.map(function (t) {
      var booked = t.status === "booked";
      return '<div class="ticket train"><div class="tk-top"><span>' + esc(fmtDay(t.date)) + (t.train ? " · " + codes(esc(t.train)) : "") + "</span>" +
        '<span class="pill' + (booked ? "" : " warn") + '">' + (booked ? "Booked" : "Planned") + "</span></div>" +
        '<div class="tk-route"><div><b>' + esc(t.dep || "—") + "</b><span>" + esc(t.from) + "</span></div>" +
        '<div class="tk-mid">' + svg("station") + "</div>" +
        '<div class="r"><b>' + esc(t.arr || "—") + "</b><span>" + esc(t.to) + "</span></div></div>" +
        (t.price ? '<p class="tk-note">' + esc(t.price) + "</p>" : "") + (t.note ? '<p class="tk-note">' + esc(t.note) + "</p>" : "") + "</div>";
    }).join("");
    $("hotels").innerHTML = D.hotels.map(function (h) {
      var p = h.place ? P[h.place] : null, pid = p ? photoOf(h.place) : null;
      return '<div class="hotel">' + (pid ? img(pid, "hotel-img", p.name) : '<span class="hotel-img">' + phTile(h.place || "", p && CITY[p.city], h.name) + "</span>") +
        '<div class="hotel-tx"><span class="kind">' + esc(h.stays.join(" · ")) + "</span>" +
        "<h4>" + esc(p ? p.name : h.name) + "</h4>" +
        (p && p.zh ? '<div class="zh" lang="zh-CN">' + esc(p.zh) + "</div>" : "") +
        (p && p.addr_zh ? '<div class="addr" lang="zh-CN">' + esc(p.addr_zh) + "</div>" : "") +
        (h.note ? "<p>" + esc(h.note) + "</p>" : "") +
        (p ? '<div class="acts"><button type="button" class="main" data-driver="' + esc(h.place) + '">' + svg("car") + "Show to driver</button>" +
          '<button type="button" data-place="' + esc(h.place) + '">' + svg("map") + "Map</button></div>" : "") + "</div></div>";
    }).join("");
  }

  function renderChecklist() {
    var done = store("trip_check_v1") || {};
    $("checklist").innerHTML = D.checklist.map(function (c) {
      return '<li><label><input type="checkbox" data-check="' + esc(c.id) + '"' + (done[c.id] ? " checked" : "") + "><span>" + esc(c.text) + "</span></label></li>";
    }).join("");
    var count = function () {
      var n = D.checklist.filter(function (c) { return done[c.id]; }).length;
      $("checkCount").textContent = n + " / " + D.checklist.length;
      $("checkBar").style.width = (100 * n / D.checklist.length) + "%";
    };
    count();
    $("checklist").addEventListener("change", function (e) {
      var id = e.target.getAttribute("data-check"); if (!id) return;
      done[id] = e.target.checked; store("trip_check_v1", done); count();
    });
  }

  function renderCredits() {
    var ids = Object.keys(D.photos).filter(function (k) { return D.photos[k].src; });
    if (!ids.length) { $("credits").hidden = true; return; }
    $("creditList").innerHTML = ids.map(function (k) {
      var ph = D.photos[k];
      return "<li>" + esc(ph.label || k) + ': <a href="' + esc(ph.src) + '" target="_blank" rel="noopener">' + esc(ph.credit || "Wikimedia Commons") + "</a>" +
        (ph.license ? ", " + esc(ph.license) : "") + "</li>";
    }).join("");
  }

  function renderStatus() {
    var el = $("status"), today = chinaToday(), dep = new Date(D.trip.departure).getTime();
    var first = D.days[0].date, last = D.days[D.days.length - 1].date;
    if (Date.now() < dep) {
      var tick = function () {
        var s = Math.max(0, Math.floor((dep - Date.now()) / 1000));
        if (s === 0) { renderStatus(); return; }
        el.innerHTML = '<div class="count-box"><div><b>' + Math.floor(s / 86400) + "</b><span>days</span></div><div><b>" +
          Math.floor(s % 86400 / 3600) + "</b><span>hours</span></div><div><b>" + Math.floor(s % 3600 / 60) +
          '</b><span>min</span></div></div><span class="count-lbl">until ' + codes(esc(D.trip.departure_label)) + "</span>";
      };
      tick(); clearInterval(renderStatus.t); renderStatus.t = setInterval(tick, 20000);
    } else if (today >= first && today <= last) {
      clearInterval(renderStatus.t);
      var d = D.days[todayIdx];
      el.innerHTML = '<button class="today-btn" type="button" data-goto="' + todayIdx + '"><span class="pill">Today · Day ' + (todayIdx + 1) + "</span><span>" +
        esc(d.city + " · " + d.title) + "</span>" + svg("right") + "</button>";
    } else {
      clearInterval(renderStatus.t);
      el.innerHTML = '<span class="pill">Trip finished</span><span class="count-lbl">Welcome home.</span>';
    }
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
  function wxIcon(k, title) {
    return '<svg class="wx-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="' +
      esc(title) + '"><title>' + esc(title) + "</title>" + WXI[k] + "</svg>";
  }
  function wx(code) { for (var k = 0; k < WX.length; k++) if (code <= WX[k][0]) return WX[k]; return WX[WX.length - 1]; }
  function loadWeather() {
    var c = D.weather || []; if (!c.length || !window.fetch) return;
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
        return '<div class="card wx"><h4>' + esc(c[k].name) + "</h4><table><tr>" + head +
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
  $("mapClose").addEventListener("click", function () { if (history.state && history.state.map) history.back(); else closeMap(); });
  window.addEventListener("popstate", function () {
    if (!$("driver").hidden) { hideDriver(); return; }
    closeMap();
  });

  // ---------- one click handler for the whole page ----------
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-place],[data-show-day],[data-driver],[data-goto],[data-step],[data-open-map],.chip,#foodType button") : null;
    if (!t) return;
    if (t.hasAttribute("data-driver")) { showDriver(t.getAttribute("data-driver")); return; }
    if (t.closest(".leaflet-popup")) return;
    if (t.hasAttribute("data-open-map")) { e.preventDefault(); openMap(); return; }
    if (t.classList.contains("chip")) {
      var ci = +t.getAttribute("data-day");
      if (WIDE.matches && ci >= 0) goToDay(ci); else selectDay(ci, { force: true });
      return;
    }
    if (t.hasAttribute("data-step")) {
      var ni = Math.max(0, Math.min(D.days.length - 1, cur + +t.getAttribute("data-step")));
      if (WIDE.matches) goToDay(ni); else selectDay(ni, { force: true });
      return;
    }
    if (t.hasAttribute("data-goto")) { goToDay(+t.getAttribute("data-goto")); return; }
    if (t.hasAttribute("data-show-day")) { showDayOnMap(+t.getAttribute("data-show-day")); return; }
    if (t.hasAttribute("data-place")) {
      var d = t.getAttribute("data-day");
      openPlace(t.getAttribute("data-place"), d == null ? null : +d);
      return;
    }
    if (t.parentNode.id === "foodType") {
      foodType = t.getAttribute("data-type");
      t.parentNode.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b === t)); });
      renderFood();
    }
  });
  $("foodDay").addEventListener("change", renderFood);

  // wide screens: the map follows the day you are reading
  function followScroll() {
    if (!("IntersectionObserver" in window)) return;
    var io = new IntersectionObserver(function (entries) {
      if (!WIDE.matches || Date.now() < lockUntil) return;
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        selectDay(en.target.hasAttribute("data-day") ? +en.target.getAttribute("data-day") : -1);
      });
    }, { rootMargin: "-40% 0px -55% 0px" });
    document.querySelectorAll(".dsec").forEach(function (s) { io.observe(s); });
    ["cover", "glance", "food", "travel", "check"].forEach(function (id) { io.observe($(id)); });
  }

  // bottom nav: highlight the section in view
  function navSpy() {
    if (!("IntersectionObserver" in window)) return;
    var links = document.querySelectorAll(".bottomnav a[href^='#']");
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) { a.classList.toggle("on", a.getAttribute("href") === "#" + en.target.id); });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    ["plan", "food", "travel", "check"].forEach(function (id) { io.observe($(id)); });
  }

  // ---------- start ----------
  function start() {
    P = D.places; D.photos = D.photos || {};
    var today = chinaToday();
    D.days.forEach(function (d, i) { if (d.date === today) todayIdx = i; });
    renderCover();
    renderStatus();
    renderGlance();
    renderChips();
    renderDays();
    renderFood();
    renderTravel();
    renderChecklist();
    renderCredits();
    buildMap();
    selectDay(todayIdx, { instant: true });
    wheelGuard();
    setInteractive();
    if (WIDE.addEventListener) WIDE.addEventListener("change", function () { closeMap(); setInteractive(); map.invalidateSize(); });
    followScroll();
    navSpy();
    loadWeather();
    // a link to a day (#day-2026-12-26) or section: the days exist only now, so jump again
    var target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) setTimeout(function () {
      if (target.hasAttribute("data-day")) goToDay(+target.getAttribute("data-day")); else target.scrollIntoView();
    }, 300);
    else if (todayIdx >= 0) setTimeout(function () { goToDay(todayIdx); }, 400);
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
      document.querySelector(".content").insertAdjacentHTML("afterbegin",
        '<div class="card" style="margin:16px">Couldn\'t load the trip data. Check the connection and reload.</div>');
    });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
