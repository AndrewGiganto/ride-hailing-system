/* ===== ride-hailing system app logic ===== */

const $ = (id) => document.getElementById(id);
const els = {
  pickup: $("pickup"),
  dropoff: $("dropoff"),
  estimate: $("estimate"),
  bookBtn: $("bookBtn"),
  cancelBtn: $("cancelBtn"),
  pill: $("statusPill"),
  rideInfo: $("rideInfo"),
  steps: $("steps"),
  history: $("history"),
  map: $("map"),
  terminal: $("terminal"),
};

// Used by the model classes in models.js
function logStdout(message) {
  const time = new Date().toLocaleTimeString();
  els.terminal.textContent += `[${time}] ${message}\n`;
  els.terminal.scrollTop = els.terminal.scrollHeight;
  console.log(`[RIDE-HAILING LOG]: ${message}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const peso = (n) => `₱${n.toFixed(2)}`;

/* ---------- state ---------- */
let vehicleType = "Motorcycle";
let currentRide = null;
let rideCounter = 1001;
const passenger = new Passenger("P001", "Guest", "09123456789");

const isActive = (ride) =>
  ride && ride.status !== RideStatus.COMPLETED && ride.status !== RideStatus.CANCELLED;

/* ---------- form setup ---------- */
PLACES.forEach((p, i) => {
  els.pickup.add(new Option(p.get_address(), i));
  els.dropoff.add(new Option(p.get_address(), i));
});
els.pickup.selectedIndex = 0;
els.dropoff.selectedIndex = 1;

const selectedPickup = () => PLACES[Number(els.pickup.value)];
const selectedDropoff = () => PLACES[Number(els.dropoff.value)];

function updateEstimate() {
  const pickup = selectedPickup();
  const dropoff = selectedDropoff();
  if (pickup === dropoff) {
    els.estimate.textContent = "Pickup and drop-off must be different.";
    renderMap();
    return null;
  }
  const km = pickup.distance_to(dropoff);
  const fare = calculateFare(km, vehicleType);
  els.estimate.textContent = `Estimate: ${km.toFixed(1)} km  |  ${peso(fare)}`;
  renderMap();
  return { pickup, dropoff, km, fare };
}

/* ---------- map (plain SVG, works offline) ---------- */
const MAP_W = 300, MAP_H = 180, PAD = 22;
const mapPoints = [...PLACES, ...DRIVERS.map((d) => d.location)];
const lats = mapPoints.map((p) => p.latitude);
const lons = mapPoints.map((p) => p.longitude);
const minLat = Math.min(...lats), maxLat = Math.max(...lats);
const minLon = Math.min(...lons), maxLon = Math.max(...lons);
const mapScale = Math.min(
  (MAP_W - 2 * PAD) / (maxLon - minLon),
  (MAP_H - 2 * PAD) / (maxLat - minLat)
);
const offX = (MAP_W - (maxLon - minLon) * mapScale) / 2;
const offY = (MAP_H - (maxLat - minLat) * mapScale) / 2;

function project(loc) {
  return {
    x: offX + (loc.longitude - minLon) * mapScale,
    y: offY + (maxLat - loc.latitude) * mapScale,
  };
}

function renderMap() {
  const ride = isActive(currentRide) ? currentRide : null;
  const pickup = ride ? ride.pickup : selectedPickup();
  const dropoff = ride ? ride.dropoff : selectedDropoff();
  const a = project(pickup);
  const b = project(dropoff);
  let svg = "";

  // known places
  PLACES.forEach((p) => {
    const { x, y } = project(p);
    svg += `<circle cx="${x}" cy="${y}" r="2.5" fill="#334155"/>`;
  });

  // route
  if (pickup !== dropoff) {
    svg += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#00f0ff" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.7"/>`;
  }

  // drivers
  DRIVERS.forEach((d) => {
    const { x, y } = project(d.location);
    const mine = ride && ride.driver === d;
    svg += `<circle cx="${x}" cy="${y}" r="${mine ? 6 : 4}" fill="${mine ? "#facc15" : "#94a3b8"}" opacity="${d.isAvailable || mine ? 1 : 0.4}"/>`;
  });

  // pickup / drop-off
  svg += `<circle cx="${a.x}" cy="${a.y}" r="6" fill="none" stroke="#00f0ff" stroke-width="2"/>`;
  svg += `<circle cx="${b.x}" cy="${b.y}" r="6" fill="#ff1744"/>`;

  els.map.innerHTML = svg;
}

/* ---------- UI sync ---------- */
const STEP_ORDER = ["REQUESTED", "ASSIGNED", "ARRIVED", "IN_PROGRESS", "COMPLETED"];

function syncUI() {
  const ride = currentRide;
  const active = isActive(ride);

  // status pill
  els.pill.className = "pill font-mono";
  if (!ride) {
    els.pill.textContent = "Idle";
  } else {
    els.pill.textContent = ride.status.replace("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
    if (ride.status === RideStatus.COMPLETED) els.pill.classList.add("done");
    else if (ride.status === RideStatus.CANCELLED) els.pill.classList.add("cancelled");
    else els.pill.classList.add("live");
  }

  // step list
  const idx = ride ? STEP_ORDER.indexOf(ride.status) : -1;
  els.steps.querySelectorAll("li").forEach((li) => {
    const i = STEP_ORDER.indexOf(li.dataset.step);
    li.className = "";
    if (idx >= 0 && i < idx) li.classList.add("done");
    if (idx >= 0 && i === idx) li.classList.add(ride.status === RideStatus.COMPLETED ? "done" : "active");
  });

  // ride details
  if (ride) {
    const lines = [
      `${ride.rideId}  |  ${ride.vehicleType}`,
      `${ride.pickup.get_address()} to ${ride.dropoff.get_address()}`,
      `Fare: ${peso(ride.payment.get_amount())}`,
    ];
    if (ride.driver) lines.push(`Driver: ${ride.driver.get_name()} - ${ride.driver.vehicleDetails}`);
    if (ride.cancelFee) lines.push(`Cancellation fee: ${peso(ride.cancelFee)}`);
    els.rideInfo.textContent = lines.join("\n");
  } else {
    els.rideInfo.textContent = "No active ride. Choose a pickup and drop-off, then book.";
  }

  // buttons
  els.bookBtn.disabled = active;
  els.cancelBtn.disabled = !(active && ride.status !== RideStatus.IN_PROGRESS);
  renderMap();
}

function addHistory(ride) {
  const first = els.history.querySelector(".muted");
  if (first) first.remove();
  const li = document.createElement("li");
  const done = ride.status === RideStatus.COMPLETED;
  const amount = done ? ride.payment.get_amount() : ride.cancelFee;
  li.innerHTML =
    `<strong>${ride.rideId}</strong> ${ride.pickup.get_address()} to ${ride.dropoff.get_address()}<br>` +
    `<span class="${done ? "ok" : "bad"}">${ride.status}</span> | ${ride.vehicleType} | ${peso(amount)}`;
  els.history.prepend(li);
}

/* ---------- driver movement ---------- */
function moveDriver(driver, target, ms, ride) {
  return new Promise((resolve) => {
    const from = { lat: driver.location.latitude, lon: driver.location.longitude };
    const label = driver.location.get_address();
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min((now - t0) / ms, 1);
      driver.location = new Location(
        label,
        from.lat + (target.latitude - from.lat) * p,
        from.lon + (target.longitude - from.lon) * p
      );
      renderMap();
      if (p < 1 && ride.status !== RideStatus.CANCELLED) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
}

/* ---------- booking flow ---------- */
async function handleBooking() {
  if (isActive(currentRide)) return;
  const trip = updateEstimate();
  if (!trip) return;

  const ride = passenger.book_ride(trip.pickup, trip.dropoff, `R${rideCounter++}`, trip.fare, vehicleType);
  currentRide = ride;
  syncUI();

  logStdout("Searching for nearby drivers...");
  await sleep(1200);
  if (ride.status === RideStatus.CANCELLED) return;

  const match = findNearestDriver(trip.pickup, vehicleType);
  if (!match) {
    logStdout(`No ${vehicleType} drivers available right now.`);
    ride.cancel_trip("No drivers available");
    addHistory(ride);
    syncUI();
    return;
  }

  const { driver, distanceKm } = match;
  ride.assign_driver(driver);
  logStdout(`${driver.get_name()} (${driver.vehicleDetails}) is ${distanceKm.toFixed(1)} km away.`);
  syncUI();

  await moveDriver(driver, trip.pickup, 3000, ride);
  if (ride.status === RideStatus.CANCELLED) return;

  ride.arrive();
  syncUI();
  await sleep(1200);
  if (ride.status === RideStatus.CANCELLED) return;

  ride.start_trip();
  syncUI();
  await moveDriver(driver, trip.dropoff, 4500, ride);

  ride.complete_trip();
  addHistory(ride);
  syncUI();
}

function handleCancel() {
  const ride = currentRide;
  if (!isActive(ride)) return;
  if (ride.status === RideStatus.IN_PROGRESS) {
    logStdout("A trip that is already in progress can't be cancelled.");
    return;
  }
  passenger.cancel_trip(ride, "Cancelled by passenger");
  addHistory(ride);
  syncUI();
}

/* ---------- events ---------- */
els.pickup.addEventListener("change", updateEstimate);
els.dropoff.addEventListener("change", updateEstimate);
els.bookBtn.addEventListener("click", handleBooking);
els.cancelBtn.addEventListener("click", handleCancel);

document.querySelectorAll("[data-vehicle]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (isActive(currentRide)) return;
    vehicleType = btn.dataset.vehicle;
    document.querySelectorAll("[data-vehicle]").forEach((b) => b.classList.toggle("active", b === btn));
    updateEstimate();
  });
});

logStdout("ride-hailing system initialized. Ready.");
updateEstimate();
syncUI()