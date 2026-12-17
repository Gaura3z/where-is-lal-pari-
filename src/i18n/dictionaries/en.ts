/**
 * Canonical English (en) dictionary for the MSRTC Passenger Portal.
 * All other passenger language dictionaries implement `Record<PassengerTranslationKey, string>`
 * so TypeScript guarantees 100% key coverage at compile time.
 */
export const enDictionary = {
  // Brand & Organization
  'common.organization': 'Maharashtra State Road Transport Corporation (MSRTC)',
  'common.pilotLocation': 'Vaijapur Depot, Maharashtra, India',
  'common.pilotDivision': 'Chhatrapati Sambhajinagar Division',
  'common.maharashtraIndia': 'Maharashtra, India',
  'common.backToHome': 'Back to Home',
  'common.refresh': 'Refresh',
  'common.back': 'Back',
  'common.close': 'Close',
  'common.dismiss': 'Dismiss',
  'common.unavailable': 'Unavailable',
  'common.optional': 'Optional',
  'common.loading': 'Loading…',

  // Navigation & Header
  'nav.home': 'Home',
  'nav.search': 'Search Bus',
  'nav.book': 'Book Ticket',
  'nav.myBookings': 'My Bookings',
  'nav.about': 'About',
  'nav.contact': 'Contact',
  'nav.selectLanguage': 'Select language',
  'nav.languageLabel': 'Language',
  'nav.openMenu': 'Open navigation menu',
  'nav.closeMenu': 'Close navigation menu',
  'nav.passengerPortalNav': 'Passenger portal navigation',
  'nav.mobilePassengerNav': 'Mobile passenger navigation',

  // Footer
  'footer.tagline':
    'Public bus information platform for {{organization}}. Initiated as a structured pilot for {{pilotLocation}}.',
  'footer.passengerPortal': 'Passenger Portal',
  'footer.pilotDepot': 'Pilot Depot',
  'footer.pilotDepotName': 'Vaijapur Bus Depot',
  'footer.copyright': '© {{year}} {{appName}}. Public passenger information service.',

  // Homepage
  'home.heroTitle': 'Plan your MSRTC bus journey with clear stand information.',
  'home.heroSubtitle':
    '{{appName}} provides reliable bus schedule lookup, live ETA tracking, and online seat reservations for Maharashtra State Road Transport passengers, starting with Vaijapur Depot.',
  'home.pilotHeading': 'Vaijapur Depot Pilot Rollout',
  'home.pilotSubheading':
    'Built step by step for accuracy, accessibility, and dependable public service.',
  'home.aboutPlatformLink': 'About the platform',
  'home.passengerInquiriesLink': 'Passenger inquiries',
  'home.pilotCoverageTitle': 'Pilot Coverage',
  'home.pilotCoverageDesc':
    'Initial operations focus on Vaijapur Depot in {{division}}, verifying route structures and passenger workflows before wider state rollout.',
  'home.verifiedDataTitle': 'Verified Data Only',
  'home.verifiedDataDesc':
    'No placeholder or unverified bus timings are displayed. Official depot schedules and verified timetables appear as soon as they are published.',
  'home.multilingualTitle': 'Multilingual Access',
  'home.multilingualDesc':
    'Available across Marathi, Hindi, English, Gujarati, Kannada, and Telugu so passengers across Maharashtra and neighbouring states can travel with ease.',

  // Welcome Section
  'welcome.eyebrow': 'Public Transport Initiative · {{pilotLocation}}',
  'welcome.heading': 'Welcome to Where Is My Lal Pari',
  'welcome.intro':
    'Where Is My Lal Pari is a dedicated bus information, live tracking, and online seat booking platform for the Maharashtra State Road Transport Corporation (MSRTC). Its purpose is to make bus stand schedules, route availability, and service updates clear and dependable for everyday passengers.',
  'welcome.point1Title': 'Clear Bus Stand Information',
  'welcome.point1Desc':
    'Designed to help daily commuters, students, and families look up official MSRTC bus stand departures and route connections without confusion.',
  'welcome.point2Title': 'Starting at Vaijapur Depot',
  'welcome.point2Desc':
    'The first rollout focuses on Vaijapur Depot in Maharashtra to establish reliable operational workflows before expanding across additional depots.',
  'welcome.point3Title': 'Accessible Public Utility',
  'welcome.point3Desc':
    'Built with high-contrast readability, straightforward controls, and responsive screens so travellers can check journey details on phones or desktops.',
  'welcome.photoAlt':
    'Maharashtra State Road Transport Corporation Lal Pari red bus parked at a clean regional bus depot bay in daylight',
  'welcome.photoCaption':
    'MSRTC regional bus depot service · First pilot location: {{pilotLocation}}',

  // Journey Search & Live ETA
  'search.heading': 'Journey Search',
  'search.subheading':
    'Enter your boarding bus stand, destination stand, and travel date to check live ETA, delay status, and route progress.',
  'search.clear': 'Clear search',
  'search.fromLabel': 'From bus stand',
  'search.fromPlaceholder': 'e.g. Vaijapur Bus Stand',
  'search.toLabel': 'To bus stand',
  'search.toPlaceholder': 'e.g. Chhatrapati Sambhajinagar',
  'search.swapAria': 'Swap departure and destination bus stands',
  'search.swapTitle': 'Swap stands',
  'search.dateLabel': 'Journey date',
  'search.pilotNote': 'Pilot coverage begins with Vaijapur Depot bus stand routes.',
  'search.submit': 'Search Buses',
  'search.searching': 'Searching…',
  'search.offlineTitle': 'You are currently offline',
  'search.offlineDesc':
    'Live bus location and ETA updates require an active internet connection.',
  'search.errFromRequired': 'Enter a departure bus stand.',
  'search.errToRequired': 'Enter a destination bus stand.',
  'search.errSameStands': 'Departure and destination stands must be different.',
  'search.errDateRequired': 'Select a journey date.',
  'search.errOffline':
    'Internet connection is unavailable. Connect to the internet to check live MSRTC bus arrivals.',
  'search.errLoadFailed': 'Unable to retrieve MSRTC bus schedules at the moment.',
  'search.backendNotConnectedTitle': 'Live MSRTC schedule backend not connected',
  'search.backendNotConnectedDesc':
    'Database connection is not configured in this environment. No fabricated bus data is displayed.',
  'search.schemaPendingTitle': 'Live ETA service setup pending',
  'search.schemaPendingDesc':
    'Live ETA database setup is pending in this environment. No simulated tracking records are displayed.',
  'search.errorHeading': 'Unable to load bus schedules',
  'search.loadingText': 'Searching scheduled MSRTC buses and live GPS updates…',
  'search.noResultsTitle': 'No scheduled buses found for this corridor',
  'search.noResultsDesc':
    'No official MSRTC trips are scheduled from {{from}} to {{to}} on {{date}}. Verify the bus stand spelling or choose another travel date.',
  'search.serviceCountOne': '{{count}} Bus Service Found',
  'search.serviceCountMany': '{{count}} Bus Services Found',
  'search.liveTrackedCount': '{{count}} live GPS tracked',
  'search.scheduledCount': '{{count}} scheduled (GPS unavailable)',
  'search.verifiedTimetableCount': '{{count}} verified timetable',
  'search.realtimeActive': 'Live updates active',
  'search.realtimeOffline': 'Offline',
  'search.realtimeManual': 'Manual refresh ready',

  // Live Trip Card & Delay Statuses
  'live.verifiedTimetable': 'Verified MSRTC Timetable',
  'live.operates': 'Operates:',
  'live.dailyMonSun': 'Daily (Mon–Sun)',
  'live.badgeLiveGps': 'Live GPS Tracked',
  'live.badgeTimetableOnly': 'Scheduled Timetable Only',
  'live.badgeScheduledNoGps': 'Scheduled Service (No Live GPS)',
  'live.selectedBoardingStand': 'Selected Boarding Bus Stand',
  'live.originStand': 'Origin Stand',
  'live.destination': 'Destination: {{stand}}',
  'live.currentBusLocation': 'Current Bus Location',
  'live.kmAway': '{{km}} km away from your boarding stand',
  'live.estimatedDelay': 'Estimated Delay',
  'live.scheduledDepArr': 'Scheduled Departure & Arrival',
  'live.boardingDestScheduled': 'Boarding scheduled · Destination scheduled',
  'live.expectedArrivalEta': 'Expected Arrival Time (Live ETA)',
  'live.lastGpsUpdate': 'Last GPS Update Time',
  'live.noGpsReceived': 'No GPS update received',
  'live.locationTemporarilyUnavailable': 'Live location temporarily unavailable.',
  'live.routeProgressSummary': 'Route progress: {{total}} stands',
  'live.intermediateCount': ' ({{count}} intermediate)',
  'live.journeyProgressPct': '{{pct}}% journey progress',
  'live.scheduledStopsView': 'Scheduled stops view',
  'live.bookSeats': 'Book Seats',
  'live.viewRouteProgress': 'View Route Progress',
  'live.hideRouteProgress': 'Hide Route Progress',
  'delay.ON_TIME': 'On Time',
  'delay.DELAYED': 'Delayed',
  'delay.AHEAD_OF_SCHEDULE': 'Ahead of Schedule',
  'delay.LOCATION_UNAVAILABLE': 'Location Unavailable',
  'delay.CANCELLED': 'Cancelled',
  'delay.SCHEDULE_UNAVAILABLE': 'Schedule Unavailable',
  'delay.summaryCancelled': 'Trip cancelled',
  'delay.summaryUnavailable': 'Live ETA unavailable',
  'delay.summaryOnTime': 'On time (0 min delay)',
  'delay.summaryDelayed': 'Delayed by {{mins}} min',
  'delay.summaryEarly': 'Ahead by {{mins}} min',

  // Route Progress Timeline
  'timeline.empty': 'Route stop sequence is not configured for this service yet.',
  'timeline.ariaLabel': 'Route stop progress timeline',
  'timeline.statusCompleted': 'Completed',
  'timeline.statusCurrent': 'Current location',
  'timeline.statusDelayed': 'Delayed',
  'timeline.statusUpcoming': 'Upcoming',
  'timeline.boardingStand': 'Boarding Stand',
  'timeline.destination': 'Destination',
  'timeline.kmFromOrigin': '{{km}} km from origin',
  'timeline.kmRemaining': '{{km}} km remaining',
  'timeline.stopConfirmed': 'Stop arrival confirmed',
  'timeline.scheduled': 'Scheduled:',
  'timeline.arrived': 'Arrived:',
  'timeline.expected': 'Expected:',
  'timeline.onTime': 'On time',
  'timeline.lateBy': '+{{mins}} min',
  'timeline.earlyBy': '{{mins}} min early',
  'timeline.confirmArrival': 'Confirm Arrival',
  'timeline.confirming': 'Confirming…',

  // Online Booking Page (/book)
  'booking.eyebrow': 'MSRTC Online Reservation System · Passenger Portal',
  'booking.title': 'Book MSRTC Bus Seats',
  'booking.subtitle':
    'Search verified MSRTC services, choose seats from actual bus layouts with temporary seat locking, and receive a digital ticket with QR verification.',
  'booking.step1': '1. Search Bus',
  'booking.step2': '2. Select Seats',
  'booking.step3': '3. Passenger Details',
  'booking.step4': '4. Payment & Confirm',
  'booking.step5': '5. Digital Ticket',
  'booking.devModeBannerTitle': 'Development / Test Booking Mode:',
  'booking.devModeNotice':
    'Live payment gateway credentials are not configured. Bookings operate in clearly labelled Development / Test Mode — no real monetary payment is processed.',
  'booking.searchHeading': 'Search Available MSRTC Services',
  'booking.searchSubheading':
    'Displays verified timetables and active daily trip assignments only. No fabricated seat counts or fares are shown.',
  'booking.searchSubmit': 'Search Bookable Buses',
  'booking.searchingServices': 'Searching Services…',
  'booking.errMissingFields': 'Enter From bus stand, To bus stand, and Journey date.',
  'booking.errSameStand': 'From and To bus stands must be different.',
  'booking.supabaseNotConfigured':
    'Database connection is not configured in this environment. Connect Supabase to query verified MSRTC timetables and seat availability.',
  'booking.schemaPendingTitle': 'Online Booking Setup Pending',
  'booking.schemaPendingDesc':
    'Booking database tables are not active yet in this environment. No simulated seat counts or fares are shown.',
  'booking.loadingServices': 'Checking verified schedules and seat counts…',
  'booking.noServicesTitle': 'No matching MSRTC services found for this corridor and date.',
  'booking.noServicesDesc':
    'Verify the stand names or select another journey date with scheduled depot trips.',
  'booking.servicesCountOne': '{{count}} Service Available',
  'booking.servicesCountMany': '{{count}} Services Available',
  'booking.busAssignmentPending': 'Bus Assignment Pending',
  'booking.depArrLabel': 'Departure → Arrival',
  'booking.boardingStandLabel': 'Boarding Stand',
  'booking.droppingStandLabel': 'Dropping Stand',
  'booking.verifiedFareLabel': 'Verified Fare',
  'booking.fareNotVerified': 'Fare not verified',
  'booking.timetableOnlyAwaiting': 'Timetable only (daily bus not yet dispatched)',
  'booking.seatsAvailableOf': '{{available}} / {{total}} seats available',
  'booking.capacityUnavailable': 'Seat capacity unavailable',
  'booking.awaitingDailyBus': 'Awaiting Daily Bus',
  'booking.soldOut': 'Sold Out',
  'booking.selectSeats': 'Select Seats',
  'booking.departureTimeLabel': 'Departure {{time}}',
  'booking.changeBus': 'Change Bus',
  'booking.loadingSeatMap': 'Loading real-time bus seat layout and occupancy…',
  'booking.maxSeatsError': 'Maximum 6 seats can be selected per booking.',
  'booking.minSeatError': 'Select at least one available seat to continue.',
  'booking.seatConflictPrefix': 'Conflicting seat(s): {{seats}}.',
  'booking.lockExpiredError':
    'Your temporary 8-minute seat hold expired and seats were released. Please re-select available seats.',
  'booking.lockingSeats': 'Locking Seats…',
  'booking.lockSeatsAndContinue': 'Lock {{count}} Seat(s) & Continue',
  'booking.durationUnavailable': 'Schedule duration unavailable',

  // Bus Seat Map
  'seatMap.layoutSummary':
    'Layout: {{pattern}} · {{total}} total seats · {{available}} available',
  'seatMap.verifiedLayout': 'Verified Coach Layout',
  'seatMap.derivedLayout': 'Derived from Bus Capacity',
  'seatMap.legendAvailable': 'Available',
  'seatMap.legendSelected': 'Selected',
  'seatMap.legendBooked': 'Booked',
  'seatMap.legendHeld': 'Temporarily Reserved',
  'seatMap.entryDoor': 'Entry Door',
  'seatMap.driverCabin': 'Driver Cabin (Front)',
  'seatMap.windowNote':
    'W indicates a window seat. Up to {{max}} seats may be reserved in a single booking.',
  'seatMap.summaryHeading': 'Selection Summary',
  'seatMap.holdActive': 'Temporary seat hold active',
  'seatMap.selectedSeatsLabel': 'Selected Seats',
  'seatMap.noneSelected': 'None selected',
  'seatMap.seatCountLabel': 'Seat Count',
  'seatMap.baseFarePerSeat': 'Verified Base Fare / Seat',
  'seatMap.reservationFeePerSeat': 'Reservation Fee / Seat',
  'seatMap.estimatedTotal': 'Estimated Total',
  'seatMap.verifiedFareUnavailable': 'Verified fare unavailable',
  'seatMap.unverifiedFareNotice':
    'Official MSRTC fare for this route and bus type has not been verified in the database yet. No fabricated fare is shown; test reservation workflow remains available for seat locking verification.',
  'seatMap.doubleBookingTitle': 'Double-Booking Prevention',
  'seatMap.doubleBookingDesc':
    'When you continue to Passenger Details, your chosen seats are locked atomically on the server for 8 minutes so another passenger cannot select them simultaneously. If the booking is not completed in time, locks release automatically.',
  'seatMap.seatAria': 'Seat {{seat}} — {{status}}',
  'seatMap.statusAvailable': 'Available',
  'seatMap.statusBooked': 'Booked',
  'seatMap.statusLockedOther': 'Temporarily held by another passenger',
  'seatMap.statusSelected': 'Selected',
  'seatMap.statusSelectedLocked': 'Selected & Temporarily Locked',

  // Passenger Details Form
  'pax.heading': 'Passenger & Contact Information',
  'pax.lockedSeatsSummary': 'Locked Seat(s): {{seats}} · {{route}} ({{date}})',
  'pax.editSeats': 'Edit Seats',
  'pax.boardingDroppingHeading': 'Boarding & Dropping Points',
  'pax.boardingPointLabel': 'Boarding Bus Stand',
  'pax.droppingPointLabel': 'Dropping Bus Stand',
  'pax.detailsHeading': 'Passenger Details ({{count}})',
  'pax.seatBadge': 'Seat {{seat}}',
  'pax.fullNameLabel': 'Full Name',
  'pax.fullNamePlaceholder': 'Full name as on government ID',
  'pax.ageLabel': 'Age',
  'pax.genderLabel': 'Gender',
  'pax.genderMale': 'Male',
  'pax.genderFemale': 'Female',
  'pax.genderOther': 'Other',
  'pax.genderPreferNot': 'Prefer not to say',
  'pax.contactHeading': 'Booking Contact Information',
  'pax.contactSubheading':
    'Your 10-digit mobile number and PNR are required to retrieve, track, or cancel this booking later in My Bookings.',
  'pax.mobileLabel': '10-Digit Mobile Number *',
  'pax.mobilePlaceholder': 'e.g. 9876543210',
  'pax.emailLabel': 'Email Address (Optional)',
  'pax.emailPlaceholder': 'passenger@example.com',
  'pax.preparing': 'Preparing Reservation…',
  'pax.proceedToPayment': 'Proceed to Payment',

  // Validation Messages (Booking)
  'val.minSeat': 'Select at least one available seat before continuing.',
  'val.maxSeats': 'Maximum 6 seats can be reserved in a single booking.',
  'val.invalidMobile': 'Enter a valid 10-digit Indian mobile number starting with 6–9.',
  'val.boardingRequired': 'Select a boarding bus stand.',
  'val.droppingRequired': 'Select a dropping bus stand.',
  'val.sameBoardingDropping': 'Boarding and dropping points must be different.',
  'val.duplicateSeat': 'Duplicate or missing seat assignment.',
  'val.fullNameLength': 'Enter passenger full name (2–100 characters).',
  'val.fullNameChars': 'Full name should contain letters and spaces only.',
  'val.ageRange': 'Enter a valid age between 1 and 120.',
  'val.genderInvalid': 'Select a valid gender option.',

  // Payment & Confirmation
  'pay.heading': 'Confirm Reservation Payment',
  'pay.pendingPnr': 'Pending PNR: {{pnr}} · Seats: {{seats}}',
  'pay.serverVerified': 'Server-Verified',
  'pay.routeLabel': 'Route',
  'pay.boardingDroppingLabel': 'Boarding → Dropping',
  'pay.journeyDateTimeLabel': 'Journey Date & Time',
  'pay.amountPayableLabel': 'Amount Payable',
  'pay.testModeZero': 'Verified fare unavailable (₹0.00 Test Mode)',
  'pay.testModeHeading': 'Development / Test Booking Mode (No Real Payment Charged)',
  'pay.testModeBody':
    'Live Razorpay credentials are not configured in this server environment. Continuing executes server-side verification and marks this reservation as Test Paid so you can verify digital ticketing, QR verification, My Bookings, and cancellation without entering card numbers or UPI PINs.',
  'pay.liveModeInfo':
    'You will complete payment inside Razorpay hosted checkout. Card details and UPI PINs are never stored by this application, and booking confirmation occurs only after server-side signature verification.',
  'pay.verifyingServer': 'Verifying on Server…',
  'pay.confirmTestBooking': 'Confirm Development / Test Booking',
  'pay.verifyingPayment': 'Verifying Payment…',
  'pay.payWithRazorpay': 'Pay with Razorpay',
  'pay.confirmedHeading': 'Reservation Confirmed — PNR {{pnr}}',
  'pay.confirmedSubheading':
    'Save your PNR number and registered mobile number to access your digital ticket, live bus ETA, or cancellation anytime under My Bookings.',
  'pay.openMyBookings': 'Open in My Bookings',
  'pay.bookAnother': 'Book Another Ticket',

  // Digital Ticket Card
  'ticket.title': 'Digital Bus Reservation Ticket',
  'ticket.pnrLabel': 'PNR / Reference',
  'ticket.testBannerTitle': 'Development / Test Booking Mode — Not a Real Monetary Transaction',
  'ticket.testBannerBody':
    'Live payment credentials are not configured in this environment. This ticket verifies reservation, seat locking, and QR verification and does not represent a live paid MSRTC ticket.',
  'ticket.bookingIdLabel': 'Booking ID: {{id}}',
  'ticket.paymentPrefix': 'Payment: {{status}}',
  'ticket.routeDepotLabel': 'Route & Depot',
  'ticket.busRegLabel': 'Bus Registration & Service',
  'ticket.busPending': 'Bus assignment pending',
  'ticket.busTypePending': 'Verified bus type pending',
  'ticket.tripLabel': 'Trip {{code}}',
  'ticket.journeyDateDepLabel': 'Journey Date & Departure',
  'ticket.scheduledArrLabel': 'Scheduled Arrival: {{time}}',
  'ticket.boardingDroppingLabel': 'Boarding & Dropping Points',
  'ticket.seatsCountLabel': 'Seats ({{count}}):',
  'ticket.manifestHeading': 'Passenger Manifest',
  'ticket.colSeat': 'Seat',
  'ticket.colName': 'Passenger Name',
  'ticket.colAge': 'Age',
  'ticket.colGender': 'Gender',
  'ticket.colStatus': 'Status',
  'ticket.totalAmountLabel': 'Total Amount:',
  'ticket.bookedAtLabel': 'Booked: {{time}}',
  'ticket.cancelSummaryTitle': 'Cancellation Summary',
  'ticket.cancelSummaryBody': 'Rule applied: {{rule}} · Refund: {{pct}}% (₹{{refund}}) · Fee: ₹{{fee}}',
  'ticket.cancelPolicyDisclaimer':
    'Calculated under configurable development cancellation rules (not official MSRTC refund policy).',
  'ticket.qrHeading': 'Ticket Verification QR',
  'ticket.qrGenerating': 'Generating QR…',
  'ticket.qrError': 'Unable to render QR image.',
  'ticket.qrPrivacyCaption':
    'Contains only a signed booking verification reference. No mobile number or personal details are encoded in this QR.',
  'ticket.trackLiveBus': 'Track Live Bus (ETA)',
  'ticket.printTicket': 'Print / Save Ticket',

  // Booking & Payment Statuses
  'status.booking.confirmed': 'Confirmed',
  'status.booking.cancelled': 'Cancelled',
  'status.booking.completed': 'Completed',
  'status.booking.pending_payment': 'Pending Payment',
  'status.booking.expired': 'Expired',
  'status.payment.paid': 'Paid (Verified Gateway)',
  'status.payment.test_paid': 'Test Paid (Development Mode)',
  'status.payment.pending': 'Payment Pending',
  'status.payment.failed': 'Payment Failed',
  'status.payment.refund_pending': 'Refund Pending',
  'status.payment.refunded': 'Refunded',
  'status.passenger.reserved': 'Reserved',
  'status.passenger.confirmed': 'Confirmed',
  'status.passenger.cancelled': 'Cancelled',

  // My Bookings (/my-bookings)
  'myBookings.eyebrow': 'MSRTC Passenger Reservation Management',
  'myBookings.title': 'My Bookings & Live Trip Tracking',
  'myBookings.subtitle':
    'Retrieve your digital MSRTC ticket using PNR and registered mobile number, track live GPS ETA for your booked bus, or cancel an upcoming reservation.',
  'myBookings.bookNew': 'Book New Ticket',
  'myBookings.lookupHeading': 'Retrieve Your Reservation',
  'myBookings.lookupSubheading':
    'To protect passenger privacy, bookings require both your PNR reference and the registered 10-digit mobile number used at booking time.',
  'myBookings.pnrLabel': 'PNR / Reservation Reference',
  'myBookings.pnrPlaceholder': 'e.g. MSRTC-A1B2C3D4',
  'myBookings.mobileLabel': 'Registered 10-Digit Mobile Number',
  'myBookings.findButton': 'Find Booking',
  'myBookings.findingButton': 'Finding…',
  'myBookings.errInvalidPnr': 'Enter a valid PNR / reservation reference number.',
  'myBookings.errInvalidMobile':
    'Enter the registered 10-digit mobile number used during booking.',
  'myBookings.errNotFound':
    'No booking matched that PNR and registered mobile number combination.',
  'myBookings.schemaPending':
    'Booking database tables are not yet active in this environment.',
  'myBookings.liveTrackHeading': 'Live Bus Tracking — Booked Trip ({{pnr}})',
  'myBookings.liveTrackSubheading': 'Strictly scoped to your confirmed trip ({{tripCode}}) · {{route}}',
  'myBookings.refreshGps': 'Refresh GPS',
  'myBookings.closeTracking': 'Close live tracking',
  'myBookings.loadingTracking':
    'Fetching live GPS telemetry and Phase 8 ETA for your booked trip…',
  'myBookings.scheduledFallbackNote':
    'Scheduled departure and boarding timings are shown below. Live ETA activates automatically once the assigned bus transmits valid GPS updates.',
  'myBookings.expectedAtBoarding': 'Expected Arrival at Boarding Stand',
  'myBookings.delayStatusLabel': 'Delay Status',
  'myBookings.tripStatusLastGps': 'Trip Status & Last GPS',
  'myBookings.liveRouteProgress': 'Live Route Progress',
  'myBookings.tabUpcoming': 'Upcoming',
  'myBookings.tabCompleted': 'Completed',
  'myBookings.tabCancelled': 'Cancelled',
  'myBookings.emptyTitle': 'No {{tab}} bookings loaded',
  'myBookings.emptyDesc':
    'Enter your PNR and registered 10-digit mobile number above to view a past reservation, or book a new MSRTC bus seat.',
  'myBookings.testModeBadge': 'Test Booking Mode',
  'myBookings.busPending': 'Bus Pending',
  'myBookings.seatsInline': 'Seats: {{seats}}',
  'myBookings.btnDigitalTicket': 'Digital Ticket',
  'myBookings.btnTrackLive': 'Track Live Bus',
  'myBookings.btnCancel': 'Cancel',
  'myBookings.closeTicketModal': 'Close Ticket',
  'myBookings.cancelDialogTitle': 'Cancel Reservation ({{pnr}})',
  'myBookings.cancelDisclaimerTitle': 'Configurable Development Cancellation Rules',
  'myBookings.cancelDisclaimerBody':
    'Configurable development rule preview. Official MSRTC cancellation and refund policy applies once configured by MSRTC Corporation.',
  'myBookings.cancelHoursBefore': 'Hours Before Departure',
  'myBookings.cancelHoursValue': '{{hours}} hrs',
  'myBookings.cancelMatchedTier': 'Matched Tier',
  'myBookings.cancelEstRefund': 'Estimated Refund ({{pct}}%)',
  'myBookings.cancelFee': 'Cancellation Fee',
  'myBookings.cancelClosed':
    'Cancellation is closed once the scheduled departure time has passed.',
  'myBookings.cancelReasonLabel': 'Cancellation Reason (Optional)',
  'myBookings.cancelReasonPlaceholder': 'e.g. Change of travel plan',
  'myBookings.keepBooking': 'Keep Booking',
  'myBookings.confirmCancel': 'Confirm Cancellation',
  'myBookings.cancelling': 'Cancelling & Releasing Seats…',

  // About Page (/about)
  'about.title': 'About {{appName}}',
  'about.subtitle':
    'A dedicated bus information, live tracking, and reservation initiative for passengers using {{organization}}.',
  'about.purposeHeading': 'Purpose of the Platform',
  'about.purposePara1':
    'Every day, thousands of commuters across rural and urban Maharashtra rely on MSRTC Lal Pari buses to reach schools, workplaces, hospitals, and neighbouring towns. {{appName}} gives passengers a single, trustworthy place to check bus stand departures, live ETA, routes, and seat reservations.',
  'about.purposePara2':
    'The platform begins with a focused pilot at {{pilotLocation}} ({{pilotDivision}}). Verified depot schedules, live GPS tracking, and multilingual passenger access are delivered carefully without displaying unverified or simulated bus timings.',
  'about.principle1Title': 'Passenger-First Clarity',
  'about.principle1Desc':
    'Clean screens, readable typography across Indian scripts, and direct bus stand search so travellers of all ages can check journey information quickly.',
  'about.principle2Title': 'Vaijapur Depot Pilot Focus',
  'about.principle2Desc':
    'Beginning with Vaijapur Depot allows schedules, routes, and depot workflows to be tested carefully with real operational needs in mind.',
  'about.principle3Title': 'Phased, Reliable Delivery',
  'about.principle3Desc':
    'Each capability—from official timetables and live ETA to online seat reservations and multilingual support—is introduced carefully with strict verification.',
  'about.returnToSearch': 'Return to Journey Search',

  // Contact & Help Support Page (/contact)
  'contact.title': 'Contact & Passenger Support',
  'contact.subtitle':
    'Reach out regarding the {{pilotLocation}} pilot, booking assistance, or share accessibility suggestions for the passenger portal.',
  'contact.depotOfficeTitle': 'Pilot Depot Office',
  'contact.depotOfficeName': 'MSRTC Vaijapur Bus Depot',
  'contact.passengerNoticeTitle': 'Passenger Notice',
  'contact.passengerNoticeBody':
    'Official depot helplines and grievance tracking are connected as each MSRTC depot joins live operations. For booking retrieval or cancellation, use the My Bookings page with your PNR and registered mobile number.',
  'contact.formHeading': 'Send an Inquiry',
  'contact.formSubheading':
    'All fields are required so your message can be reviewed properly.',
  'contact.submittedTitle': 'Message validated',
  'contact.submittedBody':
    'Thank you, {{name}}. Your inquiry has been recorded locally for review. Once live support desk routing is activated for Vaijapur Depot, passenger inquiries will be forwarded directly to the depot helpdesk.',
  'contact.composeAnother': 'Compose another message',
  'contact.fullNameLabel': 'Full name',
  'contact.fullNamePlaceholder': 'Enter your name',
  'contact.contactInfoLabel': 'Email or phone number',
  'contact.contactInfoPlaceholder': 'name@example.com or 10-digit mobile number',
  'contact.messageLabel': 'Message',
  'contact.messagePlaceholder':
    'Share your question or feedback regarding Vaijapur Depot services',
  'contact.submitButton': 'Submit Inquiry',
  'contact.errName': 'Enter your full name.',
  'contact.errContact': 'Enter your email address or phone number.',
  'contact.errMessage': 'Enter a short message of at least 10 characters.',

  // Phase 12: AI Smart Bus Recommendations & Travel Assistant
  'nav.aiAssistant': 'Smart Advisor',
  'ai.eyebrow': 'MSRTC Verified Journey Advisor',
  'ai.title': 'AI Smart Bus Recommendations & Travel Assistant',
  'ai.subtitle':
    'Find the most suitable verified MSRTC bus, check live delay alternatives, and ask travel questions in your language—grounded strictly in live schedules, GPS, and seat availability.',
  'ai.groundedBadge': 'Verified MSRTC Data Only · No Invented Timings',
  'ai.providerLive': 'Gemini AI Advisor Active',
  'ai.providerFallback': 'Verified Deterministic Advisor Mode',
  'ai.fallbackNotice':
    'AI language explanation is currently running in verified deterministic mode. All recommended buses, live delays, seat availability, and alternatives are live from the MSRTC database.',
  'ai.plannerHeading': 'Journey Details & Preferences',
  'ai.plannerSubheading':
    'Enter your route and journey preferences to rank verified MSRTC services.',
  'ai.preferenceModeLabel': 'Recommendation Priority',
  'ai.prefBalanced': 'Balanced (Best Overall)',
  'ai.prefEarliestArrival': 'Earliest Arrival',
  'ai.prefEarliestDeparture': 'Earliest Departure',
  'ai.prefShortestDuration': 'Minimum Travel Duration',
  'ai.prefDirectPreferred': 'Direct Journey Preferred',
  'ai.departureWindowLabel': 'Preferred Departure Window',
  'ai.windowAny': 'Any Time',
  'ai.windowMorning': 'Morning (05:00 – 12:00)',
  'ai.windowAfternoon': 'Afternoon (12:00 – 17:00)',
  'ai.windowEvening': 'Evening (17:00 – 21:00)',
  'ai.windowNight': 'Night (21:00 – 05:00)',
  'ai.seatsNeededLabel': 'Seats Needed',
  'ai.directOnlyLabel': 'Direct buses only (exclude connecting transfers)',
  'ai.getRecommendationsBtn': 'Get Smart Recommendations',
  'ai.analyzingBtn': 'Analyzing Verified Services…',
  'ai.recommendedHeading': 'Recommended Verified Buses ({{count}})',
  'ai.topPickBadge': 'Top Recommendation',
  'ai.rankBadge': 'Rank #{{rank}}',
  'ai.scoreLabel': 'Suitability Score: {{score}}',
  'ai.bookRecommendedBtn': 'Book This Bus',
  'ai.viewOnBookingBtn': 'Check Seat Map',
  'ai.alternativesHeading': 'Verified Alternative Bus Options ({{count}})',
  'ai.alternativesSubheading':
    'Alternative verified services with available seats and expected arrival details.',
  'ai.connectingHeading': 'Verified Connecting Journeys ({{count}})',
  'ai.connectingSubheading':
    'No direct available bus matched this route. These 1-transfer options use verified MSRTC routes and positive transfer windows.',
  'ai.transferAtLabel': 'Transfer at {{stand}}',
  'ai.layoverLabel': 'Transfer wait: {{minutes}} min',
  'ai.totalJourneyLabel': 'Total journey: {{minutes}} min',
  'ai.leg1Label': 'Leg 1',
  'ai.leg2Label': 'Leg 2',
  'ai.delayAlertHeading': 'Delay Advisory — Verified Alternative Check',
  'ai.bookingUntouchedNote':
    'Advisory only: Your existing booking is never automatically cancelled or modified.',
  'ai.unavailableDirectHeading': 'Unavailable Direct Services ({{count}})',
  'ai.unavailableDirectDesc':
    'These scheduled services are currently full, cancelled, or completed and are excluded from top recommendations.',
  'ai.noServicesTitle': 'No Verified Available Bus Found',
  'ai.noServicesDesc':
    'No verified direct service or connecting transfer with available seats was found for this route and date.',
  'ai.chatHeading': 'MSRTC AI Travel Assistant',
  'ai.chatSubheading':
    'Ask about the best bus, seat availability, delayed bus alternatives, or connecting routes.',
  'ai.chatWelcome':
    'Namaste! Select your From & To bus stands (or mention them in your message) and ask me for the best verified MSRTC bus, alternatives for full or delayed buses, or connecting journeys.',
  'ai.chatPlaceholder': 'Ask about best bus, earliest arrival, delays, or alternatives…',
  'ai.chatSendBtn': 'Ask Advisor',
  'ai.chatThinking': 'Checking verified MSRTC data…',
  'ai.suggestedQuestionsLabel': 'Suggested Travel Questions',
  'ai.q1': 'Which is the best bus with earliest arrival and available seats?',
  'ai.q2': 'Show morning buses and compare travel duration and fares.',
  'ai.q3': 'If the next bus is full or delayed, what verified alternatives are available?',
  'ai.q4': 'Is there a verified connecting journey if no direct bus is available?',
  'ai.pnrCheckToggle': 'Check my booked bus for delays (Read-Only)',
  'ai.pnrCheckHint':
    'Optional: Enter your PNR and registered mobile number to check live delay status and verified alternatives without altering your booking.',
  'ai.inlineCtaTitle': 'Need Smart Recommendations or Verified Alternatives?',
  'ai.inlineCtaDesc':
    'Compare verified buses by earliest arrival, duration, live delay alerts, and connecting options in the AI Smart Advisor.',
  'ai.inlineCtaBtn': 'Open Smart Advisor',
  'ai.errSelectRoute': 'Enter both From and To bus stands and a valid journey date.',
  'ai.errSameStands': 'Origin and destination bus stands must be different.',
} as const;

export type PassengerTranslationKey = keyof typeof enDictionary;
export type PassengerTranslationDictionary = Record<PassengerTranslationKey, string>;
