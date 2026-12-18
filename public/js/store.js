/* ===== ride-hailing system: storage + model helpers =====
   Accounts and bookings are saved in the device's localStorage, so a
   Customer and a Rider can share bookings on the same phone or browser.
   The logged-in user is kept per tab/session (sessionStorage). */

const Store = (() => {
  const K_ACC = "rhs.accounts";
  const K_BOOK = "rhs.bookings";
  const K_SEQ = "rhs.seq.";
  const K_SESSION = "rhs.session";

  const load = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  };
  const save = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn("Storage unavailable", e);
    }
  };

  const accounts = () => load(K_ACC, []);
  const bookings = () => load(K_BOOK, []);

  return {
    accounts,
    bookings,
    account: (id) => accounts().find((a) => a.id === id) || null,
    accountByPhone: (phone) => accounts().find((a) => a.phone === phone) || null,
    addAccount(acc) {
      const list = accounts();
      list.push(acc);
      save(K_ACC, list);
    },
    updateAccount(id, patch) {
      save(K_ACC, accounts().map((a) => (a.id === id ? { ...a, ...patch } : a)));
    },
    booking: (id) => bookings().find((b) => b.id === id) || null,
    addBooking(rec) {
      const list = bookings();
      list.push(rec);
      save(K_BOOK, list);
    },
    saveBooking(rec) {
      save(K_BOOK, bookings().map((b) => (b.id === rec.id ? rec : b)));
    },
    // Ids like U1, U2 (users) or R1001, R1002 (rides)
    nextId(kind, start) {
      const n = load(K_SEQ + kind, start) + 1;
      save(K_SEQ + kind, n);
      return kind + n;
    },
    session: {
      get() {
        try { return sessionStorage.getItem(K_SESSION); } catch (e) { return null; }
      },
      set(id) {
        try { sessionStorage.setItem(K_SESSION, id); } catch (e) { /* ignore */ }
      },
      clear() {
        try { sessionStorage.removeItem(K_SESSION); } catch (e) { /* ignore */ }
      },
    },
  };
})();

/* ---------- turn saved records into model objects and back ---------- */

// A Rider account becomes a Driver object
function driverFromAccount(acc) {
  return new Driver(acc.id, acc.name, acc.phone, acc.vehicleDetails, acc.vehicleType, PLACES[acc.locIdx]);
}

// A saved booking becomes a Ride object (with its Passenger and Driver)
function rideFromRecord(rec) {
  const c = Store.account(rec.customerId);
  const passenger = new Passenger(c.id, c.name, c.phone);
  const ride = new Ride(rec.id, passenger, PLACES[rec.pickupIdx], PLACES[rec.dropoffIdx], rec.fare, rec.vehicleType);
  ride.status = rec.status;
  ride.cancelFee = rec.cancelFee || 0;
  ride.payment.isPaid = !!rec.paid;
  if (rec.riderId) {
    ride.driver = driverFromAccount(Store.account(rec.riderId));
    ride.driver.isAvailable = false;
  }
  return ride;
}

// Copy the Ride's current state back into the saved record
function applyRide(rec, ride) {
  return {
    ...rec,
    status: ride.status,
    cancelFee: ride.cancelFee,
    paid: ride.payment.isPaid,
    riderId: ride.driver ? ride.driver._Id : null,
  };
}