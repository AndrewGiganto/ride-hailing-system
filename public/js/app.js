/* ===== ride-hailing system: accounts, booking and dispatch ===== */

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const peso = (n) => `₱${Number(n).toFixed(2)}`;

// Used by the model classes in models.js
function logStdout(message) {
  console.log(`[RIDE-HAILING LOG]: ${message}`);
}

let toastTimer = null;
function toast(message) {
  const t = $("toast");
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2800);
}

/* ---------- constants and state ---------- */
// Simulation speed: how long (real seconds) a 1 km trip takes on screen
const SIM_SECONDS_PER_KM = 5;
const MIN_LEG_SECONDS = 4;
const MAX_LEG_SECONDS = 20;

const ACTIVE = ["REQUESTED", "ASSIGNED", "ARRIVED", "IN_PROGRESS"];
const RIDER_ACTIVE = ["ASSIGNED", "ARRIVED", "IN_PROGRESS"];
const CUSTOMER_CAN_CANCEL = ["REQUESTED", "ASSIGNED", "ARRIVED"];
const RIDER_CAN_CANCEL = ["ASSIGNED", "ARRIVED"];
const STEPS = [
  ["REQUESTED", "Waiting for a rider"],
  ["ASSIGNED", "Rider on the way"],
  ["ARRIVED", "Rider arrived"],
  ["IN_PROGRESS", "Trip in progress"],
  ["COMPLETED", "Completed"],
];

let authMode = "login";
let signupRole = "Customer";
let custVehicle = "Motorcycle";

const currentAccount = () => {
  const id = Store.session.get();
  return id ? Store.account(id) : null;
};

/* ---------- queries ---------- */
function currentBookingFor(customerId) {
  const list = Store.bookings().filter(
    (b) => b.customerId === customerId && (ACTIVE.includes(b.status) || !b.dismissed)
  );
  return list.length ? list[list.length - 1] : null;
}

function activeBookingForRider(riderId) {
  return Store.bookings().find((b) => b.riderId === riderId && RIDER_ACTIVE.includes(b.status)) || null;
}

const finished = (b) => b.status === "COMPLETED" || b.status === "CANCELLED";

/* ---------- map (plain SVG, works offline) ---------- */
const MAP_W = 300, MAP_H = 180, PAD = 22;
const lats = PLACES.map((p) => p.latitude);
const lons = PLACES.map((p) => p.longitude);
const minLat = Math.min(...lats), maxLat = Math.max(...lats);
const minLon = Math.min(...lons), maxLon = Math.max(...lons);
const mapScale = Math.min((MAP_W - 2 * PAD) / (maxLon - minLon), (MAP_H - 2 * PAD) / (maxLat - minLat));
const offX = (MAP_W - (maxLon - minLon) * mapScale) / 2;
const offY = (MAP_H - (maxLat - minLat) * mapScale) / 2;

function project(loc) {
  return { x: offX + (loc.longitude - minLon) * mapScale, y: offY + (maxLat - loc.latitude) * mapScale };
}

/* ---------- moving rider: a "leg" is one trip from point A to point B ---------- */
function makeLeg(from, to) {
  const km = from.distance_to(to);
  const seconds = Math.min(MAX_LEG_SECONDS, Math.max(MIN_LEG_SECONDS, km * SIM_SECONDS_PER_KM));
  return {
    fromLat: from.latitude,
    fromLon: from.longitude,
    toLat: to.latitude,
    toLon: to.longitude,
    km,
    start: Date.now(),
    duration: seconds * 1000,
  };
}

// Where the rider is right now on a leg (calculated from the clock, so every screen agrees)
function legState(leg, now = Date.now()) {
  if (!leg) return null;
  const t = Math.min(1, Math.max(0, (now - leg.start) / leg.duration));
  return {
    lat: leg.fromLat + (leg.toLat - leg.fromLat) * t,
    lon: leg.fromLon + (leg.toLon - leg.fromLon) * t,
    t,
    done: t >= 1,
    secondsLeft: Math.max(0, Math.ceil((leg.start + leg.duration - now) / 1000)),
    kmLeft: leg.km * (1 - t),
  };
}

// Stop the rider where they are (used when a ride is cancelled)
function freezeLeg(leg) {
  const st = legState(leg);
  if (!st) return leg;
  return { ...leg, fromLat: st.lat, fromLon: st.lon, toLat: st.lat, toLon: st.lon, km: 0, start: Date.now(), duration: 1000 };
}

function riderMarker(rec) {
  if (!rec.riderId) return null;
  const st = legState(rec.leg);
  if (st) return { pos: { latitude: st.lat, longitude: st.lon }, leg: rec.leg };
  const rider = Store.account(rec.riderId);
  return { pos: PLACES[rider.locIdx], leg: null };
}

function drawMap(svgEl, pickup, dropoff, marker) {
  const a = project(pickup);
  const b = project(dropoff);
  let svg = "";
  PLACES.forEach((p) => {
    const { x, y } = project(p);
    svg += `<circle cx="${x}" cy="${y}" r="2.5" fill="#334155"/>`;
  });
  svg += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#00f0ff" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.7"/>`;

  if (marker) {
    const p = project(marker.pos);
    let icon = `<circle cx="${p.x}" cy="${p.y}" r="6" fill="#facc15"/>`;
    if (marker.leg) {
      const f = project({ latitude: marker.leg.fromLat, longitude: marker.leg.fromLon });
      const t = project({ latitude: marker.leg.toLat, longitude: marker.leg.toLon });
      svg += `<line x1="${f.x}" y1="${f.y}" x2="${t.x}" y2="${t.y}" stroke="#facc15" stroke-width="1" stroke-dasharray="2 4" opacity="0.35"/>`;
      svg += `<line x1="${f.x}" y1="${f.y}" x2="${p.x}" y2="${p.y}" stroke="#facc15" stroke-width="2.5" stroke-linecap="round"/>`;
      const dx = t.x - f.x;
      const dy = t.y - f.y;
      if (Math.hypot(dx, dy) > 0.5) {
        const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
        icon = `<path d="M0,-9 L6,7 L0,3.5 L-6,7 Z" fill="#facc15" stroke="#07090e" stroke-width="1" transform="translate(${p.x} ${p.y}) rotate(${deg})"/>`;
      }
    }
    svg += icon;
  }

  svg += `<circle cx="${a.x}" cy="${a.y}" r="7" fill="none" stroke="#00f0ff" stroke-width="2"/>`;
  svg += `<circle cx="${b.x}" cy="${b.y}" r="6" fill="#ff1744"/>`;
  svgEl.innerHTML = svg;
}

function renderSteps(ol, status) {
  if (status === "CANCELLED") {
    ol.innerHTML = '<li class="cancelled">Cancelled</li>';
    return;
  }
  const idx = STEPS.findIndex((s) => s[0] === status);
  ol.innerHTML = STEPS.map(([, label], i) => {
    let cls = "";
    if (i < idx || (status === "COMPLETED" && i === idx)) cls = "done";
    else if (i === idx) cls = "active";
    return `<li class="${cls}">${label}</li>`;
  }).join("");
}

// Shared by the customer's "Your ride" card and the rider's "Active passenger" card
function renderRideCard(rec, prefix, viewer) {
  const pickup = PLACES[rec.pickupIdx];
  const dropoff = PLACES[rec.dropoffIdx];
  const customer = Store.account(rec.customerId);
  const rider = rec.riderId ? Store.account(rec.riderId) : null;

  const lines = [
    `${rec.id}  |  ${rec.vehicleType}`,
    `${pickup.get_address()} to ${dropoff.get_address()}`,
    `Fare: ${peso(rec.fare)}`,
  ];
  if (viewer === "Customer") {
    lines.push(rider ? `Rider: ${rider.name} - ${rider.vehicleDetails} (${rider.phone})` : "Waiting for a rider to accept...");
  } else {
    lines.push(`Passenger: ${customer.name} (${customer.phone})`);
  }
  if (rec.status === "CANCELLED" && rec.cancelFee) lines.push(`Cancellation fee: ${peso(rec.cancelFee)}`);

  $(prefix + "Info").textContent = lines.join("\n");
  renderSteps($(prefix + "Steps"), rec.status);
  drawMap($(prefix + "Map"), pickup, dropoff, riderMarker(rec));
  $(prefix + "Eta").textContent = etaText(rec, viewer);
}

// The countdown line under the map
function etaText(rec, viewer) {
  const st = legState(rec.leg);
  const moving = st && !st.done;
  const customer = viewer === "Customer";
  switch (rec.status) {
    case "REQUESTED":
      return "Searching for a rider...";
    case "ASSIGNED":
      if (moving) {
        return customer
          ? `Rider arriving in ${st.secondsLeft}s (${st.kmLeft.toFixed(1)} km away)`
          : `Arrive at pickup in ${st.secondsLeft}s (${st.kmLeft.toFixed(1)} km to go)`;
      }
      return customer ? "Your rider has reached the pickup point." : "You are at the pickup point.";
    case "ARRIVED":
      return customer ? "Your rider is waiting at the pickup point." : "Waiting for the passenger. Start the trip when ready.";
    case "IN_PROGRESS":
      return moving ? `Arriving at destination in ${st.secondsLeft}s (${st.kmLeft.toFixed(1)} km to go)` : "You have reached the destination.";
    case "COMPLETED":
      return "Trip completed.";
    default:
      return "Ride cancelled.";
  }
}

// Called many times a second: moves the rider on the map and updates the countdown
function refreshLive() {
  const acc = currentAccount();
  if (!acc) return;
  if (acc.role === "Customer") {
    if ($("custRideCard").hidden) return;
    const cur = currentBookingFor(acc.id);
    if (!cur) return;
    drawMap($("rcMap"), PLACES[cur.pickupIdx], PLACES[cur.dropoffIdx], riderMarker(cur));
    $("rcEta").textContent = etaText(cur, "Customer");
  } else {
    if ($("activeCard").hidden) return;
    const act = activeBookingForRider(acc.id);
    if (!act) return;
    drawMap($("actMap"), PLACES[act.pickupIdx], PLACES[act.dropoffIdx], riderMarker(act));
    $("actEta").textContent = etaText(act, "Rider");
    updateActButton(act);
  }
}

// The rider's main button waits until the rider has finished driving
function updateActButton(act) {
  const st = legState(act.leg);
  const moving = !!st && !st.done;
  const btn = $("actPrimary");
  if (act.status === "ASSIGNED") btn.textContent = moving ? `On the way (${st.secondsLeft}s)` : "I've arrived at pickup";
  else if (act.status === "ARRIVED") btn.textContent = "Start trip";
  else btn.textContent = moving ? `Driving (${st.secondsLeft}s)` : "Complete trip";
  btn.disabled = moving && act.status !== "ARRIVED";
}

function renderHistory(ul, items, role) {
  if (!items.length) {
    ul.innerHTML = '<li class="muted">No trips yet.</li>';
    return;
  }
  ul.innerHTML = items
    .map((b) => {
      const done = b.status === "COMPLETED";
      const amount = done ? b.fare : b.cancelFee || 0;
      let who = "";
      if (role === "Rider") {
        const c = Store.account(b.customerId);
        who = c ? ` | ${esc(c.name)}` : "";
      } else if (b.riderId) {
        const r = Store.account(b.riderId);
        who = r ? ` | ${esc(r.name)}` : "";
      }
      return (
        `<li><strong>${esc(b.id)}</strong> ${esc(PLACES[b.pickupIdx].get_address())} to ${esc(PLACES[b.dropoffIdx].get_address())}<br>` +
        `<span class="${done ? "ok" : "bad"}">${b.status}</span> | ${esc(b.vehicleType)} | ${peso(amount)}${who}</li>`
      );
    })
    .join("");
}

/* ====================== ACCOUNTS ====================== */
function authError(message) {
  $("authMsg").textContent = message;
}

function setAuthMode(mode) {
  authMode = mode;
  $("loginForm").hidden = mode !== "login";
  $("signupForm").hidden = mode !== "signup";
  document.querySelectorAll("[data-auth]").forEach((b) => b.classList.toggle("active", b.dataset.auth === mode));
  authError("");
}

function setSignupRole(role) {
  signupRole = role;
  $("riderFields").hidden = role !== "Rider";
  document.querySelectorAll("[data-role]").forEach((b) => b.classList.toggle("active", b.dataset.role === role));
}

function handleSignup() {
  const name = $("suName").value.trim();
  const phone = $("suPhone").value.trim();
  const pass = $("suPass").value;

  if (!name) return authError("Enter your full name.");
  if (!/^\d{7,13}$/.test(phone)) return authError("Enter a valid phone number (digits only).");
  if (pass.length < 4) return authError("Password needs at least 4 characters.");
  if (Store.accountByPhone(phone)) return authError("That phone number is already registered.");

  // Note: this is a classroom simulation, so the password is stored as typed on this device.
  const acc = { id: Store.nextId("U", 0), role: signupRole, name, phone, password: pass };
  if (signupRole === "Rider") {
    const details = $("suVDetails").value.trim();
    if (!details) return authError("Enter your vehicle model and plate.");
    Object.assign(acc, { vehicleType: $("suVType").value, vehicleDetails: details, online: false, locIdx: 3 });
  }

  Store.addAccount(acc);
  Store.session.set(acc.id);
  logStdout(`${signupRole} account created for ${name}.`);
  ["suName", "suPhone", "suPass", "suVDetails"].forEach((id) => ($(id).value = ""));
  authError("");
  render();
}

function handleLogin() {
  const phone = $("loginPhone").value.trim();
  const acc = Store.accountByPhone(phone);
  if (!acc || acc.password !== $("loginPass").value) return authError("Wrong phone number or password.");
  Store.session.set(acc.id);
  logStdout(`${acc.role} ${acc.name} logged in.`);
  $("loginPhone").value = "";
  $("loginPass").value = "";
  authError("");
  render();
}

function handleLogout() {
  const acc = currentAccount();
  if (acc) logStdout(`${acc.name} logged out.`);
  Store.session.clear();
  render();
}

/* ====================== CUSTOMER ====================== */
function estimate() {
  const pi = Number($("pickup").value);
  const di = Number($("dropoff").value);
  if (pi === di) {
    $("estimate").textContent = "Pickup and drop-off must be different.";
    return null;
  }
  const pickup = PLACES[pi];
  const dropoff = PLACES[di];
  const km = pickup.distance_to(dropoff);
  const fare = calculateFare(km, custVehicle);
  $("estimate").textContent = `Estimate: ${km.toFixed(1)} km  |  ${peso(fare)}`;
  return { pi, di, pickup, dropoff, km, fare };
}

function handleBook() {
  const acc = currentAccount();
  if (!acc || currentBookingFor(acc.id)) return;
  const t = estimate();
  if (!t) return toast("Pickup and drop-off must be different.");

  const passenger = new Passenger(acc.id, acc.name, acc.phone);
  const id = Store.nextId("R", 1000);
  const ride = passenger.book_ride(t.pickup, t.dropoff, id, t.fare, custVehicle);
  Store.addBooking({
    id,
    customerId: acc.id,
    pickupIdx: t.pi,
    dropoffIdx: t.di,
    vehicleType: custVehicle,
    fare: t.fare,
    km: t.km,
    status: ride.status,
    riderId: null,
    cancelFee: 0,
    paid: false,
    declinedBy: [],
    dismissed: false,
    createdAt: Date.now(),
  });
  logStdout(`Ride ${id} sent to nearby ${custVehicle} riders.`);
  render();
}

function customerCancel() {
  const acc = currentAccount();
  const rec = acc && currentBookingFor(acc.id);
  if (!rec || !CUSTOMER_CAN_CANCEL.includes(rec.status)) return;
  const ride = rideFromRecord(rec);
  ride.passenger.cancel_trip(ride, "Cancelled by customer");
  Store.saveBooking({ ...applyRide(rec, ride), leg: freezeLeg(rec.leg) });
  render();
}

function customerDone() {
  const acc = currentAccount();
  const rec = acc && currentBookingFor(acc.id);
  if (!rec || ACTIVE.includes(rec.status)) return;
  Store.saveBooking({ ...rec, dismissed: true });
  render();
}

function renderCustomer(acc) {
  const cur = currentBookingFor(acc.id);
  $("bookCard").hidden = !!cur;
  $("custRideCard").hidden = !cur;
  if (cur) {
    renderRideCard(cur, "rc", "Customer");
    $("rcCancel").hidden = !CUSTOMER_CAN_CANCEL.includes(cur.status);
    $("rcDone").hidden = ACTIVE.includes(cur.status);
  } else {
    estimate();
  }
  const done = Store.bookings().filter((b) => b.customerId === acc.id && finished(b)).reverse();
  renderHistory($("custHistory"), done, "Customer");
}

/* ====================== RIDER ====================== */
function acceptBooking(id) {
  const acc = currentAccount();
  if (!acc || acc.role !== "Rider") return;
  if (!acc.online) return toast("Go online first.");
  if (activeBookingForRider(acc.id)) return toast("Finish your current trip first.");

  const rec = Store.booking(id);
  if (!rec || rec.status !== "REQUESTED") {
    toast("That booking is no longer available.");
    return render();
  }
  const ride = rideFromRecord(rec);
  ride.assign_driver(driverFromAccount(acc));
  const leg = makeLeg(PLACES[acc.locIdx], PLACES[rec.pickupIdx]);
  Store.saveBooking({ ...applyRide(rec, ride), leg });
  render();
}

function declineBooking(id) {
  const acc = currentAccount();
  const rec = Store.booking(id);
  if (!acc || !rec) return;
  const declinedBy = [...(rec.declinedBy || []), acc.id];
  Store.saveBooking({ ...rec, declinedBy });
  logStdout(`Rider ${acc.name} declined ${id}.`);
  render();
}

function riderAdvance() {
  const acc = currentAccount();
  const rec = acc && activeBookingForRider(acc.id);
  if (!rec) return;

  // The rider has to finish driving first
  const st = legState(rec.leg);
  if ((rec.status === "ASSIGNED" || rec.status === "IN_PROGRESS") && st && !st.done) {
    return toast(rec.status === "ASSIGNED" ? "Still on the way to the pickup point." : "Trip still in progress.");
  }

  const ride = rideFromRecord(rec);
  let leg = rec.leg;

  if (rec.status === "ASSIGNED") {
    ride.arrive();
    Store.updateAccount(acc.id, { locIdx: rec.pickupIdx });
  } else if (rec.status === "ARRIVED") {
    ride.start_trip();
    leg = makeLeg(PLACES[rec.pickupIdx], PLACES[rec.dropoffIdx]);
  } else if (rec.status === "IN_PROGRESS") {
    ride.complete_trip();
    Store.updateAccount(acc.id, { locIdx: rec.dropoffIdx });
    toast(`Trip completed. You earned ${peso(rec.fare)}.`);
  }
  Store.saveBooking({ ...applyRide(rec, ride), leg });
  render();
}

function riderCancel() {
  const acc = currentAccount();
  const rec = acc && activeBookingForRider(acc.id);
  if (!rec || !RIDER_CAN_CANCEL.includes(rec.status)) return;
  const ride = rideFromRecord(rec);
  ride.driver.cancel_trip(ride);
  Store.saveBooking({ ...applyRide(rec, ride), leg: freezeLeg(rec.leg) });
  render();
}

function toggleOnline() {
  const acc = currentAccount();
  if (!acc) return;
  if (acc.online && activeBookingForRider(acc.id)) return toast("Finish your current trip first.");
  Store.updateAccount(acc.id, { online: !acc.online });
  logStdout(`Rider ${acc.name} is now ${!acc.online ? "online" : "offline"}.`);
  render();
}

function renderRider(acc) {
  const active = activeBookingForRider(acc.id);
  const mine = Store.bookings().filter((b) => b.riderId === acc.id && finished(b));
  const completed = mine.filter((b) => b.status === "COMPLETED");
  const earnings = completed.reduce((sum, b) => sum + b.fare, 0);

  $("riderSummary").textContent =
    `${acc.vehicleDetails} (${acc.vehicleType})\nCompleted trips: ${completed.length}  |  Earnings: ${peso(earnings)}`;
  $("riderLoc").value = String(acc.locIdx);
  $("riderLoc").disabled = !!active;
  $("onlineBtn").textContent = acc.online ? "Go offline" : "Go online";
  $("onlineBtn").className = `btn full ${acc.online ? "danger" : "primary"}`;

  // active passenger
  $("activeCard").hidden = !active;
  if (active) {
    renderRideCard(active, "act", "Rider");
    updateActButton(active);
    $("actCancel").hidden = !RIDER_CAN_CANCEL.includes(active.status);
  }

  // incoming queue
  const queue = Store.bookings()
    .filter((b) => b.status === "REQUESTED" && b.vehicleType === acc.vehicleType && !(b.declinedBy || []).includes(acc.id))
    .reverse();

  if (active) {
    $("queueNote").textContent = "Finish your current trip to accept new bookings.";
    $("queueList").innerHTML = "";
  } else if (!acc.online) {
    $("queueNote").textContent = "You are offline. Go online to receive bookings.";
    $("queueList").innerHTML = "";
  } else if (!queue.length) {
    $("queueNote").textContent = `No ${acc.vehicleType} bookings right now. New ones appear here automatically.`;
    $("queueList").innerHTML = "";
  } else {
    $("queueNote").textContent = "";
    $("queueList").innerHTML = queue
      .map((b) => {
        const c = Store.account(b.customerId);
        const pk = PLACES[b.pickupIdx];
        const dr = PLACES[b.dropoffIdx];
        const away = PLACES[acc.locIdx].distance_to(pk);
        return (
          `<div class="queue-item">` +
          `<div class="font-mono q-title"><strong>${esc(b.id)}</strong> | ${esc(c.name)} (${esc(c.phone)})</div>` +
          `<div class="font-mono q-route">${esc(pk.get_address())} to ${esc(dr.get_address())}</div>` +
          `<div class="font-mono q-meta">${b.km.toFixed(1)} km trip | ${peso(b.fare)} | ${away.toFixed(1)} km from you</div>` +
          `<div class="btn-row">` +
          `<button type="button" class="btn primary small" data-accept="${esc(b.id)}">Accept</button>` +
          `<button type="button" class="btn danger small" data-decline="${esc(b.id)}">Decline</button>` +
          `</div></div>`
        );
      })
      .join("");
  }

  renderHistory($("riderHistory"), mine.reverse(), "Rider");
}

/* ====================== SCREEN ROUTER ====================== */
function render() {
  const acc = currentAccount();
  $("authView").hidden = !!acc;
  $("customerView").hidden = !(acc && acc.role === "Customer");
  $("riderView").hidden = !(acc && acc.role === "Rider");
  $("userChip").hidden = !acc;
  $("logoutBtn").hidden = !acc;
  if (!acc) return;

  $("userChip").textContent = `${acc.name} | ${acc.role}`;
  if (acc.role === "Customer") renderCustomer(acc);
  else renderRider(acc);
}

/* ====================== SETUP ====================== */
PLACES.forEach((p, i) => {
  ["pickup", "dropoff", "riderLoc"].forEach((id) => $(id).add(new Option(p.get_address(), i)));
});
$("pickup").selectedIndex = 0;
$("dropoff").selectedIndex = 1;

document.querySelectorAll("[data-auth]").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.auth)));
document.querySelectorAll("[data-role]").forEach((b) => b.addEventListener("click", () => setSignupRole(b.dataset.role)));
document.querySelectorAll("[data-vehicle]").forEach((b) =>
  b.addEventListener("click", () => {
    custVehicle = b.dataset.vehicle;
    document.querySelectorAll("[data-vehicle]").forEach((x) => x.classList.toggle("active", x === b));
    estimate();
  })
);

$("loginBtn").addEventListener("click", handleLogin);
$("signupBtn").addEventListener("click", handleSignup);
$("logoutBtn").addEventListener("click", handleLogout);
$("pickup").addEventListener("change", estimate);
$("dropoff").addEventListener("change", estimate);
$("bookBtn").addEventListener("click", handleBook);
$("rcCancel").addEventListener("click", customerCancel);
$("rcDone").addEventListener("click", customerDone);
$("onlineBtn").addEventListener("click", toggleOnline);
$("actPrimary").addEventListener("click", riderAdvance);
$("actCancel").addEventListener("click", riderCancel);
$("riderLoc").addEventListener("change", () => {
  const acc = currentAccount();
  if (acc && !activeBookingForRider(acc.id)) Store.updateAccount(acc.id, { locIdx: Number($("riderLoc").value) });
  render();
});
$("queueList").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.accept) acceptBooking(btn.dataset.accept);
  else if (btn.dataset.decline) declineBooking(btn.dataset.decline);
});

// When another tab (or window) changes the saved data, refresh this screen
window.addEventListener("storage", (e) => {
  if (e.key === null || e.key.startsWith("rhs.")) render();
});

logStdout("ride-hailing system ready.");
render();
setInterval(refreshLive, 80);