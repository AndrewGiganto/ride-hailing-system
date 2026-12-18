/* ===== ride-hailing system domain models =====
   Classes follow the class diagram: Location, Payment, User,
   Passenger, Driver, Ride. logStdout() is defined in app.js. */

const RideStatus = Object.freeze({
  REQUESTED: "REQUESTED",
  ASSIGNED: "ASSIGNED",
  ARRIVED: "ARRIVED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
});

// Which status may follow which. Anything else is rejected.
const ALLOWED_TRANSITIONS = {
  REQUESTED: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["ARRIVED", "CANCELLED"],
  ARRIVED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

const CANCEL_FEE = 20; // pesos, charged if a driver was already on the way

class Location {
  constructor(address, latitude, longitude) {
    this.address = address;
    this.latitude = latitude;
    this.longitude = longitude;
  }
  get_address() {
    return this.address;
  }
  // Distance in km (haversine formula)
  distance_to(other) {
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(other.latitude - this.latitude);
    const dLon = toRad(other.longitude - this.longitude);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(this.latitude)) * Math.cos(toRad(other.latitude)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
}

class Payment {
  constructor(paymentid, amount) {
    this.paymentid = paymentid;
    this.amount = amount;
    this.isPaid = false;
  }
  process_payment() {
    this.isPaid = true;
    logStdout(`Payment ${this.paymentid} amounting to ₱${this.amount.toFixed(2)} successfully processed.`);
    return this.isPaid;
  }
  get_amount() {
    return this.amount;
  }
}

class User {
  constructor(Id, name, phoneNumber) {
    this._Id = Id;
    this._name = name;
    this._phoneNumber = phoneNumber;
  }
  get_name() {
    return this._name;
  }
}

class Passenger extends User {
  // Creates and returns the Ride (instead of only printing)
  book_ride(pickup, dropoff, rideId, fare, vehicleType) {
    logStdout(`Passenger ${this._name} booked a ride from ${pickup.get_address()} to ${dropoff.get_address()}.`);
    return new Ride(rideId, this, pickup, dropoff, fare, vehicleType);
  }
  cancel_trip(ride, reason = "Cancelled by passenger") {
    logStdout(`Passenger ${this._name} requested to cancel the trip.`);
    return ride.cancel_trip(reason);
  }
}

class Driver extends User {
  constructor(Id, name, phoneNumber, vehicleDetails, vehicleType, location) {
    super(Id, name, phoneNumber);
    this.vehicleDetails = vehicleDetails;
    this.vehicleType = vehicleType;
    this.location = location;
    this.isAvailable = true;
  }
  accept_ride(ride) {
    this.isAvailable = false;
    logStdout(`Driver ${this._name} accepted the ride.`);
  }
    cancel_trip(ride) {
    logStdout(`Driver ${this._name} cancelled the ride.`);
    return ride.cancel_trip("Cancelled by rider", false);
  }
  set_available(status) {
    this.isAvailable = status;
  }
}

class Ride {
  constructor(rideId, passenger, pickup, dropoff, fare, vehicleType = "Motorcycle") {
    this.rideId = rideId;
    this.passenger = passenger;
    this.pickup = pickup;
    this.dropoff = dropoff;
    this.vehicleType = vehicleType;
    this.driver = null;
    this.status = RideStatus.REQUESTED;
    this.cancelFee = 0;
    this.payment = new Payment(`PAY-${rideId}`, fare);
  }

  // Moves to the next status only if the change is allowed
  _go(next) {
    if (!ALLOWED_TRANSITIONS[this.status].includes(next)) {
      logStdout(`Blocked: ${this.status} -> ${next} is not allowed.`);
      return false;
    }
    this.status = next;
    return true;
  }

  assign_driver(driver) {
    if (!this._go(RideStatus.ASSIGNED)) return false;
    this.driver = driver;
    driver.accept_ride(this);
    return true;
  }
  arrive() {
    if (!this._go(RideStatus.ARRIVED)) return false;
    logStdout(`Driver ${this.driver.get_name()} has arrived at the pickup point.`);
    return true;
  }
  start_trip() {
    if (!this._go(RideStatus.IN_PROGRESS)) return false;
    logStdout(`Trip ${this.rideId} has started.`);
    return true;
  }
  complete_trip() {
    if (!this._go(RideStatus.COMPLETED)) return false;
    logStdout(`Trip ${this.rideId} has been completed.`);
    this.payment.process_payment();
    this.driver.set_available(true);
    return true;
  }
    cancel_trip(reason, byCustomer = true) {
    const driverWasOnTheWay =
      this.driver !== null &&
      (this.status === RideStatus.ASSIGNED || this.status === RideStatus.ARRIVED);
    if (!this._go(RideStatus.CANCELLED)) return false;
    if (driverWasOnTheWay && byCustomer) {
      this.cancelFee = CANCEL_FEE;
      logStdout(`Cancellation fee of ₱${CANCEL_FEE.toFixed(2)} applied.`);
    }
    if (this.driver) this.driver.set_available(true);
    logStdout(`Trip ${this.rideId} was cancelled. Reason: ${reason}`);
    return true;
  }
}

/* ===== Fares ===== */
const FARE_RATES = {
  Motorcycle: { base: 40, perKm: 10 },
  Car: { base: 60, perKm: 15 },
};

function calculateFare(distanceKm, vehicleType) {
  const rate = FARE_RATES[vehicleType];
  return rate.base + rate.perKm * distanceKm;
}

/* ===== Places (approximate coordinates) ===== */
const PLACES = [
  new Location("IT Park, Cebu City", 10.3291, 123.9065),
  new Location("SM City Cebu", 10.3117, 123.918),
  new Location("Ayala Center Cebu", 10.3187, 123.9052),
  new Location("Colon Street", 10.2958, 123.9019),
  new Location("Mactan-Cebu Airport", 10.3075, 123.9791),
];

/* ===== Simulated drivers ===== */
const DRIVERS = [
  new Driver("D001", "Juan Santos", "09987654321", "Honda Click 125i (ABC-1234)", "Motorcycle", new Location("Lahug", 10.323, 123.9)),
  new Driver("D002", "Maria Reyes", "09171234567", "Yamaha NMAX (XYZ-5678)", "Motorcycle", new Location("Banilad", 10.34, 123.91)),
  new Driver("D003", "Pedro Cruz", "09281234567", "Toyota Vios (DEF-4321)", "Car", new Location("Fuente Osmena", 10.311, 123.893)),
  new Driver("D004", "Ana Lopez", "09391234567", "Mitsubishi Mirage (GHI-8765)", "Car", new Location("Mandaue", 10.33, 123.94)),
];

// Nearest available driver with the requested vehicle type
function findNearestDriver(pickup, vehicleType) {
  let best = null;
  let bestDist = Infinity;
  for (const driver of DRIVERS) {
    if (driver.vehicleType !== vehicleType || !driver.isAvailable) continue;
    const d = pickup.distance_to(driver.location);
    if (d < bestDist) {
      best = driver;
      bestDist = d;
    }
  }
  return best ? { driver: best, distanceKm: bestDist } : null;
}