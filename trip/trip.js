/* Family trip page. Everything it shows comes from data.json (same folder). */
(function () {
  "use strict";

  var D, P, map, tiles, allLayer, dayMarkers = [], dayLines = [], cur = -1, todayIdx = -1;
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
  var MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function parts(iso) { var a = iso.split("-").map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])); }
  function fmtDay(iso) { var d = parts(iso); return WD[d.getUTCDay()] + " " + d.getUTCDate() + " " + MO[d.getUTCMonth()]; }
  function chip(iso) { var d = parts(iso); return WD[d.getUTCDay()] + " " + d.getUTCDate(); }
  function chinaToday() {
    // YYYY-MM-DD in China time, whatever the phone's own time zone
    var now = new Date(Date.now() + 8 * 3600 * 1000);
    return now.toISOString().slice(0, 10);
  }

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

  // ---------- icons ----------
  var ICON = {
    area: '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/>',
    food: '<path d="M6 3v7a2 2 0 0 0 4 0V3M8 12v9M16 21V3c-2 1-3 4-3 8h3"/>',
    shop: '<path d="M5 8h14l-1 13H6L5 8zM9 8V6a3 3 0 0 1 6 0v2"/>',
    hotel: '<path d="M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="11.5" r="1.6"/>',
    station: '<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 11h12M9 16l-2 5M15 16l2 5"/>',
    airport: '<path d="M10.5 21 12 15l7 2.5V16l-7-4.5V5a1.5 1.5 0 0 0-3 0v6.5L2 16v1.5L9 15l1.5 6z"/>'
  };
  var TYPE_LABEL = { area: "Area", food: "Eat", shop: "Shop", hotel: "Hotel", station: "Station", airport: "Airport" };
  function svg(type, extra) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' +
      (extra || "") + ' aria-hidden="true">' + (ICON[type] || ICON.area) + "</svg>";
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
    var p = P[id];
    var h = '<div class="pp"><div class="t">' + esc(TYPE_LABEL[p.type] || "") + " · " + esc(p.city) + "</div>" +
      "<h4>" + esc(p.name) + "</h4>";
    if (p.zh) h += '<div class="zh" lang="zh-CN">' + esc(p.zh) + "</div>";
    if (p.addr_zh) h += '<div class="addr" lang="zh-CN">' + esc(p.addr_zh) + "</div>";
    if (p.desc) h += '<div class="d">' + esc(p.desc) + "</div>";
    if (p.lat == null && p.at) h += '<div class="d">No exact pin: shown at ' + esc(P[p.at].name) + ". Amap searches nearby.</div>";
    if (p.approx) h += '<div class="ap">Pin is approximate: check the address in Amap.</div>';
    h += '<div class="acts"><button type="button" class="main" data-driver="' + esc(id) + '">Show to driver</button>' +
      '<a href="' + esc(amap(id)) + '" target="_blank" rel="noopener">Open in Amap</a>' +
      '<a href="' + esc(apple(id)) + '" target="_blank" rel="noopener">Apple Maps</a></div></div>';
    return h;
  }

  // ---------- map ----------
  // OpenStreetMap's own tiles (WGS-84, no key; CARTO now wants one). Dark mode darkens
  // them with a CSS filter (trip.css) instead of loading a second set.
  var TILE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  var ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  function setTiles() {
    tiles = L.tileLayer(TILE, { maxZoom: 19, attribution: ATTR }).addTo(map);
  }

  function dayStops(i) { return D.days[i].route; }
  function dayPicks(i) { return D.days[i].eat.concat(D.days[i].shop); }

  function buildMap() {
    map = L.map("map", { zoomControl: true, attributionControl: true, tap: true }).setView([30.75, 120.8], 8);
    setTiles();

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

      // numbered stops (a place visited twice shows "1·4")
      var nums = {};
      r.forEach(function (s, k) { (nums[s.p] = nums[s.p] || []).push(k + 1); });
      Object.keys(nums).forEach(function (id) {
        var c = ll(id); if (!c) return;
        L.marker(c, { icon: markerIcon(P[id].type, day.color, nums[id].join("·")), zIndexOffset: 500 })
          .bindPopup(popupHTML(id), { autoPanPadding: [16, 16] }).addTo(marks);
      });
      dayPicks(i).forEach(function (id) {
        if (nums[id] || !P[id] || P[id].lat == null) return;
        L.marker([P[id].lat, P[id].lng], { icon: markerIcon(P[id].type, day.color, "", true) }).bindPopup(popupHTML(id)).addTo(marks);
      });
      dayMarkers.push(marks);
    });

    // "All days": every place once, coloured by the first day that uses it
    allLayer = L.layerGroup();
    var seen = {};
    D.days.forEach(function (day, i) {
      dayStops(i).forEach(function (s) { seen[s.p] = seen[s.p] || { c: day.color, pick: false }; });
      dayPicks(i).forEach(function (id) { seen[id] = seen[id] || { c: day.color, pick: true }; });
    });
    Object.keys(seen).forEach(function (id) {
      var p = P[id]; if (!p || p.lat == null) return;
      L.marker([p.lat, p.lng], { icon: markerIcon(p.type, seen[id].c, "", seen[id].pick, 22), zIndexOffset: seen[id].pick ? 0 : 400 })
        .bindPopup(popupHTML(id)).addTo(allLayer);
    });

    $("legend").innerHTML = ["area", "food", "shop", "hotel", "station", "airport"].map(function (t) {
      return "<span>" + svg(t) + TYPE_LABEL[t] + "</span>";
    }).join("") + '<span><svg viewBox="0 0 24 24"><path d="M2 12h20" stroke="currentColor" stroke-width="2.5" stroke-dasharray="2 4"/></svg>Train</span>';

    map.on("popupopen", function (e) {
      var b = e.popup.getElement().querySelector("[data-driver]");
      if (b) b.addEventListener("click", function () { showDriver(b.getAttribute("data-driver")); });
    });
    window.addEventListener("resize", function () { map.invalidateSize(); });
  }

  function boundsFor(i) {
    var pts = [];
    var add = function (id) { var c = ll(id); if (c) pts.push(c); };
    if (i < 0) { Object.keys(P).forEach(function (id) { if (P[id].lat != null) pts.push([P[id].lat, P[id].lng]); }); }
    else { dayStops(i).forEach(function (s) { add(s.p); }); dayPicks(i).forEach(add); }
    return pts;
  }

  // ---------- picking a day ----------
  function selectDay(i, opts) {
    opts = opts || {};
    cur = i;
    var whole = i < 0 || !dayStops(i).length; // a flying day shows the whole trip
    D.days.forEach(function (day, k) {
      var on = whole || k === i;
      dayLines[k].forEach(function (l) {
        l.line.setStyle({ opacity: on ? .95 : .16, weight: (l.train ? 3.5 : 4.5) + (i === k ? 1 : 0) });
        l.casing.setStyle({ opacity: l.train ? 0 : (on ? .8 : 0) });
        if (i === k) { l.casing.bringToFront(); l.line.bringToFront(); }
      });
      if (k === i) dayMarkers[k].addTo(map); else map.removeLayer(dayMarkers[k]);
    });
    if (whole) allLayer.addTo(map); else map.removeLayer(allLayer);
    map.closePopup();
    if (opts.fit !== false) {
      var pts = boundsFor(whole ? -1 : i);
      if (pts.length > 1) map.fitBounds(pts, { padding: [36, 36], maxZoom: 15 });
      else if (pts.length === 1) map.setView(pts[0], 12);
    }
    document.querySelectorAll(".chip").forEach(function (c) {
      c.setAttribute("aria-pressed", String(+c.getAttribute("data-day") === i));
    });
    var active = document.querySelector('.chip[aria-pressed="true"]');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    document.querySelectorAll(".day").forEach(function (c) { c.classList.toggle("is-on", +c.getAttribute("data-day") === i); });
    renderSelected();
  }

  function showMap() {
    if (!WIDE.matches) $("mapSection").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openPlace(id, dayIdx) {
    if (dayIdx != null && dayIdx !== cur) selectDay(dayIdx, { fit: false });
    var c = ll(id); if (!c) return;
    showMap();
    map.setView(c, Math.max(map.getZoom(), 15), { animate: false }); // the popup then pans itself fully into view
    var layer = cur < 0 || !dayStops(cur).length ? allLayer : dayMarkers[cur], found = null;
    if (P[id].lat != null) layer.eachLayer(function (m) { var p = m.getLatLng(); if (!found && p.lat === c[0] && p.lng === c[1]) found = m; });
    if (found) { found.setPopupContent(popupHTML(id)); found.openPopup(); }
    else L.popup({ autoPanPadding: [16, 16] }).setLatLng(c).setContent(popupHTML(id)).openOn(map);
  }

  // ---------- rendering ----------
  function renderChips() {
    var h = '<button class="chip" type="button" data-day="-1">All days</button>';
    D.days.forEach(function (d, i) {
      h += '<button class="chip" type="button" data-day="' + i + '" title="' + esc(fmtDay(d.date) + " · " + d.city) + '">' +
        '<i style="background:' + esc(d.color) + '"></i>' + esc(chip(d.date)) + (i === todayIdx ? ' <span class="today">Today</span>' : "") + "</button>";
    });
    $("dayChips").innerHTML = h;
    $("dayChips").addEventListener("click", function (e) {
      var b = e.target.closest(".chip"); if (b) selectDay(+b.getAttribute("data-day"));
    });
  }

  function pickTag(id, i) {
    var p = P[id]; if (!p) return "";
    return '<button class="tag" type="button" data-place="' + esc(id) + '" data-day="' + i + '">' + svg(p.type) + esc(p.name) +
      (p.zh ? ' <span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") + "</button>";
  }

  function dayCard(i, withId) {
    var d = D.days[i], r = d.route;
    var h = '<article class="card day' + (i === cur ? " is-on" : "") + '"' + (withId ? ' id="day-' + d.date + '"' : "") +
      ' data-day="' + i + '" style="--c:' + esc(d.color) + '">' +
      '<div class="day-head"><div><div class="num">Day ' + (i + 1) + "</div>" +
      '<div><span class="date">' + esc(fmtDay(d.date)) + '</span> · <span class="city">' + esc(d.city) + "</span>" +
      (i === todayIdx ? ' <span class="pill">Today</span>' : "") + "</div>" +
      "<h3>" + esc(d.title) + "</h3></div><span class=\"spacer\"></span>" +
      (withId && r.length ? '<button class="btn btn-ghost btn-sm" type="button" data-show-day="' + i + '">Map</button>' : "") + "</div>";
    if (r.length) {
      h += '<ol class="stops">';
      r.forEach(function (s, k) {
        var p = P[s.p], next = r[k + 1], leg = "";
        if (k > 0) {
          if (s.by === "train") leg = "Train" + (s.train ? " " + s.train : "");
          else { var rt = D.routes && D.routes[r[k - 1].p + ">" + s.p]; if (rt) leg = "~" + rt.km + " km by road"; }
        }
        h += "<li" + (next && next.by === "train" ? ' class="train"' : "") + ">" +
          (leg ? '<span class="leg">↓ ' + esc(leg) + "</span>" : "") +
          '<button class="stop" type="button" data-place="' + esc(s.p) + '" data-day="' + i + '"><span class="n">' + (k + 1) + "</span>" +
          '<span class="nm">' + esc(p.name) + "</span>" + (p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") +
          (s.note ? '<span class="nt">' + esc(s.note) + "</span>" : "") + "</button></li>";
      });
      h += "</ol>";
    }
    if (d.eat.length || d.shop.length) {
      h += '<dl class="picks">';
      if (d.eat.length) h += "<dt>Eat</dt><dd>" + d.eat.map(function (id) { return pickTag(id, i); }).join("") + "</dd>";
      if (d.shop.length) h += "<dt>Shop</dt><dd>" + d.shop.map(function (id) { return pickTag(id, i); }).join("") + "</dd>";
      h += "</dl>";
    }
    if (d.transport) h += "<p><b>Getting around:</b> " + esc(d.transport) + "</p>";
    if (d.notes) h += "<p><b>Notes:</b> " + esc(d.notes) + "</p>";
    return h + "</article>";
  }

  function renderDays() {
    $("dayCards").innerHTML = D.days.map(function (d, i) { return dayCard(i, true); }).join("");
    var tp = D.to_place || [];
    $("toPlace").innerHTML = tp.length ? "<h3 style=\"margin-top:0\">To place</h3><p class=\"small\" style=\"margin:0\">Ideas without a day or a pin yet.</p><ul>" +
      tp.map(function (t) { return "<li>" + esc(t.name) + (t.note ? ' <span class="small">' + esc(t.note) + "</span>" : "") + "</li>"; }).join("") + "</ul>" : "";
    if (!tp.length) $("toPlace").hidden = true;
  }

  function renderSelected() {
    var el = $("selected");
    if (cur >= 0) { el.innerHTML = dayCard(cur, false); return; }
    el.innerHTML = '<div class="card"><p class="eyebrow">' + D.days.length + " days</p><ul class=\"overview\">" +
      D.days.map(function (d, i) {
        return '<li><button type="button" data-show-day="' + i + '"><i style="background:' + esc(d.color) + '"></i>' +
          '<span class="d">' + esc(fmtDay(d.date)) + "</span>" +
          '<span class="t">' + esc(d.city) + " · " + esc(d.title) + "</span>" + (i === todayIdx ? '<span class="pill">Today</span>' : "") + "</button></li>";
      }).join("") + "</ul></div>";
  }

  // food & shops
  var foodType = "all";
  function foodItems() {
    var out = [];
    D.days.forEach(function (d, i) {
      d.eat.forEach(function (id) { out.push({ id: id, day: i, kind: "eat" }); });
      d.shop.forEach(function (id) { out.push({ id: id, day: i, kind: "shop" }); });
    });
    return out;
  }
  function renderFood() {
    var sel = $("foodDay");
    if (!sel.options.length) {
      sel.innerHTML = '<option value="-1">All days</option>' + D.days.map(function (d, i) {
        return (d.eat.length || d.shop.length) ? '<option value="' + i + '">' + esc(fmtDay(d.date) + " · " + d.city) + "</option>" : "";
      }).join("");
    }
    var day = +sel.value;
    var items = foodItems().filter(function (it) {
      return (day < 0 || it.day === day) && (foodType === "all" || it.kind === foodType);
    });
    $("foodList").innerHTML = items.length ? items.map(function (it) {
      var p = P[it.id], d = D.days[it.day];
      return '<li><span class="ic" style="background:' + esc(d.color) + '">' + svg(p.type === "shop" ? "shop" : "food") + "</span>" +
        '<div class="tx"><div class="dy">' + esc(fmtDay(d.date)) + " · " + (it.kind === "eat" ? "Eat" : "Shop") + "</div>" +
        '<div><span class="nm">' + esc(p.name) + "</span>" + (p.zh ? '<span class="zh" lang="zh-CN">' + esc(p.zh) + "</span>" : "") + "</div>" +
        (p.desc ? '<div class="ds">' + esc(p.desc) + "</div>" : "") + "</div>" +
        (ll(it.id) ? '<button class="btn btn-ghost btn-sm go" type="button" data-place="' + esc(it.id) + '" data-day="' + it.day + '">Map</button>' : "") + "</li>";
    }).join("") : '<li class="small">Nothing for this filter.</li>';
  }

  function renderTravel() {
    $("flights").innerHTML = D.flights.map(function (f) {
      return '<div class="card tcard"><div class="top-row"><span class="who">' + esc(f.who) + "</span><span class=\"pill\">" + esc(f.flights) + "</span></div>" +
        '<div class="route">' + esc(f.route) + "</div>" +
        '<div class="meta">Depart: ' + esc(f.depart) + "<br>Arrive: " + esc(f.arrive) + "</div>" +
        (f.note ? '<div class="meta">' + esc(f.note) + "</div>" : "") + "</div>";
    }).join("");
    $("trains").innerHTML = D.trains.map(function (t) {
      var booked = t.status === "booked";
      return '<div class="card tcard"><div class="top-row"><span class="who">' + esc(fmtDay(t.date)) + "</span>" +
        '<span class="pill' + (booked ? "" : " warn") + '">' + (booked ? "Booked" : "Planned") + "</span></div>" +
        "<h4>" + esc(t.train || "Train") + " · " + esc(t.from) + " → " + esc(t.to) + "</h4>" +
        (t.dep ? '<div class="times">' + esc(t.dep) + " <span>→</span> " + esc(t.arr) + "</div>" : "") +
        (t.price ? '<div class="meta">' + esc(t.price) + "</div>" : "") +
        (t.note ? '<div class="meta">' + esc(t.note) + "</div>" : "") + "</div>";
    }).join("");
    $("hotels").innerHTML = D.hotels.map(function (h) {
      var p = h.place ? P[h.place] : null;
      return '<div class="card tcard"><div class="top-row"><span class="who">' + esc(h.stays.join(" · ")) + "</span></div>" +
        "<h4>" + esc(p ? p.name : h.name) + "</h4>" +
        (p && p.zh ? '<div style="font:600 1.15rem var(--zh)" lang="zh-CN">' + esc(p.zh) + "</div>" : "") +
        (p && p.addr_zh ? '<div class="meta" lang="zh-CN">' + esc(p.addr_zh) + "</div>" : "") +
        (h.note ? '<div class="meta">' + esc(h.note) + "</div>" : "") +
        (p ? '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-primary btn-sm" type="button" data-driver="' + esc(h.place) + '">Show to driver</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-place="' + esc(h.place) + '">Map</button></div>' : "") + "</div>";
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
    };
    count();
    $("checklist").addEventListener("change", function (e) {
      var id = e.target.getAttribute("data-check"); if (!id) return;
      done[id] = e.target.checked; store("trip_check_v1", done); count();
    });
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
          '</b><span>min</span></div></div><span class="small">until ' + esc(D.trip.departure_label) + "</span>";
      };
      tick(); clearInterval(renderStatus.t); renderStatus.t = setInterval(tick, 20000);
    } else if (today >= first && today <= last) {
      clearInterval(renderStatus.t);
      var d = D.days[todayIdx];
      el.innerHTML = '<span class="pill">Today · Day ' + (todayIdx + 1) + "</span><span>" + esc(fmtDay(d.date) + " · " + d.city + " · " + d.title) + "</span>";
    } else {
      clearInterval(renderStatus.t);
      el.innerHTML = '<span class="pill">Trip finished</span><span class="small">Welcome home.</span>';
    }
  }

  // ---------- weather (Open-Meteo, no key); hidden if it fails ----------
  var WX = [[0, "☀️", "Clear"], [2, "⛅", "Partly cloudy"], [3, "☁️", "Cloudy"], [48, "🌫️", "Fog"], [57, "🌦️", "Drizzle"],
    [67, "🌧️", "Rain"], [77, "🌨️", "Snow"], [82, "🌧️", "Showers"], [86, "🌨️", "Snow showers"], [99, "⛈️", "Thunderstorm"]];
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
        var dd = w.daily;
        var head = "", ic = "", hi = "", rain = "";
        dd.time.forEach(function (t, n) {
          var e = wx(dd.weather_code[n]);
          head += "<th>" + esc(WD[parts(t).getUTCDay()]) + "<br>" + parts(t).getUTCDate() + "</th>";
          ic += '<td class="e" title="' + esc(e[2]) + '">' + e[1] + "</td>";
          hi += '<td><span class="hi">' + Math.round(dd.temperature_2m_max[n]) + '°</span><br><span class="lo">' + Math.round(dd.temperature_2m_min[n]) + "°</span></td>";
          rain += '<td class="lo">' + (dd.precipitation_probability_max[n] == null ? "–" : dd.precipitation_probability_max[n] + "%") + "</td>";
        });
        return '<div class="card wx"><h4 style="margin:0 0 6px;font:600 .95rem var(--sans)">' + esc(c[k].name) + "</h4><table><tr>" + head +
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
  window.addEventListener("popstate", hideDriver);

  // ---------- one click handler for the whole page ----------
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-place],[data-show-day],[data-driver],#foodType button") : null;
    if (!t || t.closest(".leaflet-popup")) return;
    if (t.hasAttribute("data-driver")) { showDriver(t.getAttribute("data-driver")); return; }
    if (t.hasAttribute("data-show-day")) { selectDay(+t.getAttribute("data-show-day")); showMap(); return; }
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

  // ---------- start ----------
  function start() {
    P = D.places;
    var today = chinaToday();
    D.days.forEach(function (d, i) { if (d.date === today) todayIdx = i; });
    $("tripTitle").textContent = D.trip.title;
    $("heroTitle").textContent = D.trip.title;
    $("heroDates").textContent = D.trip.dates;
    renderStatus();
    renderChips();
    renderDays();
    renderFood();
    renderTravel();
    renderChecklist();
    buildMap();
    selectDay(todayIdx);
    loadWeather();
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
        '<div class="card" style="margin-top:16px">Couldn\'t load the trip data. Check the connection and reload.</div>');
    });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
