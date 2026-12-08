// The stadiums shown on the office events screen (public/screen/events.html).
//
// `ticketmasterId` is Ticketmaster's venue ID. These came from the architect's
// example page and haven't been checked one by one — if a venue never shows
// anything, look its ID up with:
//
//   /api/screen/events?key=<SCREEN_KEY>&find=Anfield
//
// which lists Ticketmaster's matching venues and their IDs. Ticketmaster
// carries concerts, tours and some sport; most Premier League matches are sold
// by the clubs and won't appear. Add those by hand on /events and confirm them —
// confirmed events there are shown on the screen too.
export const SCREEN_VENUES = [
  { name: 'Wembley Stadium', ticketmasterId: 'KovZpZA6ta1A' },
  { name: 'Etihad Stadium', ticketmasterId: 'KovZpZAE6eFA' },
  { name: 'Tottenham Hotspur Stadium', ticketmasterId: 'KovZ9177d1V' },
  { name: 'Principality Stadium', ticketmasterId: 'KovZpZAJ6tEA' },
  { name: 'Anfield', ticketmasterId: 'KovZpZAE6tFA' },
  { name: 'Old Trafford', ticketmasterId: 'KovZpZAE6k6A' },
  { name: 'Emirates Stadium', ticketmasterId: 'KovZpZAJ7nE' },
  { name: 'London Stadium', ticketmasterId: 'KovZpZAEdntA' },
];

// Ticketmaster lists add-ons as their own "events" — parking, hospitality
// packages, stadium tours. They aren't events the content team prepares for,
// so any listing whose name contains one of these is left off the screen.
export const SCREEN_EXCLUDE = [
  'parking',
  'car park',
  'hospitality',
  'stadium tour',
  'tour of',
  'premium seat',
  'vip package',
  'upgrade',
  'gift voucher',
];
