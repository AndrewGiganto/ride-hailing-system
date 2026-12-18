# Ride-Hailing System: A Role-Based Ride Booking and Dispatch Simulation

## Project Overview

Booking a ride involves two people with different needs: a **customer** who wants a ride from A to B at a known price, and a **rider** who wants to see who needs a ride and manage the trip. This project is a **ride-hailing simulation** (in the style of Move It or Maxim) that models that whole flow in one application.

**Intended users**
- **Customers**, who book a motorcycle or car ride, see the fare estimate, track the rider on a map, and cancel if needed.
- **Riders (drivers)**, who go online, receive booking requests for their vehicle type, accept or decline, and move each trip through its stages.

**Purpose:** to apply Object-Oriented Software Development principles to a realistic domain (accounts, booking, dispatch, ride lifecycle, fares, and payments) and deliver it as a working mobile-friendly web app that can also be packaged as an Android app.

> This is a classroom simulation, not a production service. It does not use real GPS, payment gateways, or a server.

## Project Objectives

1. Design and implement a domain model using object-oriented principles (inheritance, encapsulation, composition, abstraction).
2. Implement role-based accounts (Customer and Rider) with input validation.
3. Implement a complete ride lifecycle with enforced status transitions.
4. Calculate fares from distance and vehicle type.
5. Simulate dispatch: riders receive, accept, or decline bookings.
6. Visualize the trip on a map, with a moving rider and an ETA countdown.
7. Package the web app as an Android application using Capacitor.

## Student Information

| | |
|---|---|
| **Full Name** | Andrew Mathew Giganto |
| **Course** | MIT |
| **Year and Section** | 1st Year |

## Features

**Accounts**
- Sign up and log in as a Customer or a Rider
- Rider sign-up includes vehicle type, model, and plate number
- Validation: required name, digits-only phone number, minimum password length, duplicate phone number check, wrong-credential handling

**Customer**
- Choose pickup and drop-off from 5 Cebu City locations
- Choose Motorcycle or Car
- Live fare and distance estimate before booking
- Live ride card: map, rider details, status steps, and ETA countdown
- Trip history
- Cancel a ride (a ₱20 fee applies if a rider was already on the way)

**Rider**
- Go online or offline and set current location
- Incoming booking queue filtered by vehicle type, showing trip distance, fare, and distance from the rider
- Accept or decline bookings
- Advance the trip: arrive at pickup, start trip, complete trip
- Cancel an assigned trip
- Trip history, completed-trip count, and total earnings

**Simulation**
- The rider moves along the route on an SVG map, and the position is calculated from the clock so every screen agrees
- Changes made in one tab (for example, a rider accepting a booking) appear in other tabs automatically

## Technologies Used

| Category | Technology |
|---|---|
| Language | JavaScript (ES6+ classes), HTML5, CSS3 |
| Architecture | Object-oriented domain model, separate storage layer |
| Storage | Browser `localStorage` (data) and `sessionStorage` (login session) |
| Map | Plain inline SVG (no external map library, works offline) |
| Mobile packaging | Capacitor (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`) |
| Tooling | Node.js, npm, Git, GitHub |
| Hosting | Vercel (web version) |

## Software Design

### Project Structure

```
ride-hailing-system/
├── public/
│   ├── index.html        # All screens (auth, customer, rider)
│   ├── css/style.css     # Styling
│   └── js/
│       ├── models.js     # Domain classes, fare rules, places
│       ├── store.js      # Persistence + record <-> object mapping
│       └── app.js        # UI logic, rendering, event handling
├── android/              # Capacitor Android project
├── capacitor.config.json
└── package.json
```

### Architecture

The app is split into three layers with clear responsibilities:

| Layer | File | Responsibility |
|---|---|---|
| **Domain** | `models.js` | Business objects and rules (rides, status changes, fares) |
| **Data** | `store.js` | Saving and loading accounts and bookings; converting saved records into objects and back |
| **Presentation** | `app.js`, `index.html` | Screens, user events, map drawing |

The UI never changes a ride's status directly. It rebuilds a `Ride` object from the saved record (`rideFromRecord`), calls a method such as `ride.arrive()`, then saves the result (`applyRide`). This keeps the business rules in one place.

### Class Diagram

```mermaid
classDiagram
    class Location {
        +address
        +latitude
        +longitude
        +get_address()
        +distance_to(other)
    }
    class Payment {
        +paymentid
        +amount
        +isPaid
        +process_payment()
        +get_amount()
    }
    class User {
        -_Id
        -_name
        -_phoneNumber
        +get_name()
    }
    class Passenger {
        +book_ride(pickup, dropoff, rideId, fare, vehicleType)
        +cancel_trip(ride, reason)
    }
    class Driver {
        +vehicleDetails
        +vehicleType
        +location
        +isAvailable
        +accept_ride(ride)
        +cancel_trip(ride)
        +set_available(status)
    }
    class Ride {
        +rideId
        +status
        +vehicleType
        +cancelFee
        +assign_driver(driver)
        +arrive()
        +start_trip()
        +complete_trip()
        +cancel_trip(reason, byCustomer)
    }
    User <|-- Passenger
    User <|-- Driver
    Ride "1" *-- "1" Payment
    Ride "1" o-- "1" Passenger
    Ride "1" o-- "0..1" Driver
    Ride "1" --> "2" Location : pickup and dropoff
    Driver "1" --> "1" Location
```

### Ride Status Flow

Every ride follows a strict state machine. Any change that is not in the allowed list is rejected (`ALLOWED_TRANSITIONS` in `models.js`).

```mermaid
stateDiagram-v2
    [*] --> REQUESTED
    REQUESTED --> ASSIGNED : rider accepts
    REQUESTED --> CANCELLED
    ASSIGNED --> ARRIVED : rider reaches pickup
    ASSIGNED --> CANCELLED
    ARRIVED --> IN_PROGRESS : trip starts
    ARRIVED --> CANCELLED
    IN_PROGRESS --> COMPLETED : trip ends, payment processed
    COMPLETED --> [*]
    CANCELLED --> [*]
```

### Object-Oriented Principles Applied

| Principle | Where it is applied |
|---|---|
| **Inheritance** | `Passenger` and `Driver` extend the base `User` class and reuse its identity fields |
| **Encapsulation** | User data is held in underscore-prefixed fields (`_Id`, `_name`, `_phoneNumber`) and read through `get_name()`. A ride's status can only change through its own methods, which go through the private `_go()` check |
| **Composition** | A `Ride` owns its `Payment` and is made of a `Passenger`, an optional `Driver`, and two `Location` objects |
| **Abstraction** | Callers use `ride.arrive()` or `passenger.book_ride()` without knowing about transitions, fees, or driver availability |
| **Polymorphism** | `Passenger.cancel_trip()` and `Driver.cancel_trip()` perform the same action with different rules: only a customer cancellation can incur the cancellation fee |
| **Separation of concerns** | Domain, storage, and UI live in separate files |
| **State pattern (lightweight)** | A transition table controls which status may follow which |
| **Mapping between records and objects** | `rideFromRecord()` and `applyRide()` in `store.js` convert between saved data and objects |

### Fare Computation

| Vehicle | Base fare | Per km |
|---|---|---|
| Motorcycle | ₱40 | ₱10 |
| Car | ₱60 | ₱15 |

Distance is calculated with the haversine formula in `Location.distance_to()`.

## Installation and Setup Instructions

### Prerequisites
- [Node.js](https://nodejs.org/) 22 or newer (required by the Capacitor CLI)
- Git
- Android Studio (only if you want to build the Android app)

### Run the web version

1. Clone the repository
   ```bash
   git clone https://github.com/AndrewGiganto/ride-hailing-system.git
   cd ride-hailing-system
   ```
2. Install dependencies
   ```bash
   npm install
   ```
3. Start a local server
   ```bash
   npx serve public
   ```
4. Open the printed address (usually `http://localhost:3000`) in your browser.

There is no database to configure. Data is stored in the browser.

**Live demo:** https://ride-hailing-system-six.vercel.app

### Try the full flow
1. Open the app in one browser tab and sign up as a **Rider**, then click **Go online**.
2. Open a second tab, sign up as a **Customer**, and book a ride with the same vehicle type.
3. Switch back to the rider tab, accept the booking, and advance the trip.
4. Watch the rider move on the customer's map.

(Each tab keeps its own login, but both tabs share the same saved accounts and bookings.)

### Build the Android app
```bash
npx cap sync android
npx cap open android
```
Then run or build the APK from Android Studio.

## Screenshots

| Sign up as a Customer | Log in | Sign up as a Rider (vehicle details) |
|---|---|---|
| <img src="docs/screenshots/Screenshot%202026-12-18%20150750.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20150743.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20150927.png" width="220"> |

| Rider dashboard (offline) | Customer: book a ride with fare estimate | Customer: waiting for a rider |
|---|---|---|
| <img src="docs/screenshots/Screenshot%202026-12-18%20150933.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151003.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151008.png" width="220"> |

| Rider: incoming booking queue | Rider: heading to pickup (live ETA) | Rider: arrived, ready to start trip |
|---|---|---|
| <img src="docs/screenshots/Screenshot%202026-12-18%20151015.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151033.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151050.png" width="220"> |

| Customer: rider has arrived | Customer: trip in progress on the map | Rider: complete trip |
|---|---|---|
| <img src="docs/screenshots/Screenshot%202026-12-18%20151056.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151109.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151122.png" width="220"> |

| Rider: earnings and trip history | Customer: trip completed | Customer: trip history |
|---|---|---|
| <img src="docs/screenshots/Screenshot%202026-12-18%20151128.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151133.png" width="220"> | <img src="docs/screenshots/Screenshot%202026-12-18%20151139.png" width="220"> |
## Known Limitations

- **No backend or database.** Data lives in the browser's `localStorage`, so customers and riders can only interact on the same device or browser.
- **Passwords are stored as plain text.** This is acceptable for a classroom simulation but would not be acceptable in production (hashing and a server are needed).
- **Simulated map.** The map is a simple SVG with 5 fixed Cebu City locations. There is no real GPS, road routing, or traffic.
- **Manual dispatch.** Riders accept or decline bookings; there is no automatic nearest-driver matching in the live flow.
- **Simulated payment.** A payment is only marked as paid when a trip completes. No real payment method is used.
- **Fixed fare rates** with no surge pricing or promotions.
- **No administrator role.** Only Customer and Rider accounts exist. Per-user trip history and rider earnings serve as the system's reports.

## Future Improvements

- Add a backend (for example Node.js or Spring Boot with a database) so users can interact from different devices
- Hash passwords and add proper authentication
- Use a real map and routing service with live GPS tracking
- Add automatic nearest-driver matching
- Add ratings and reviews for riders and customers
- Integrate real payment methods (cash, e-wallet, card)
- Add an administrative dashboard and reports
- Push notifications for booking and trip updates
- Add automated tests for the domain classes

## License

This project was created for academic purposes as an Individual Capstone Project in Object-Oriented Software Development.
