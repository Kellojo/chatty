# Flights

Use for flights to show or compare. Each program is complete; adapt it, keep the syntax.

## Flights (compare)

One leg each, so one price per flight. What an option leaves out (here a duration, a booking link) is not shown.

```openui
root = Col([Flights([direct, viaFrankfurt, evening], "Berlin to Lisbon")])
direct = {legs: [{from: "Berlin (BER)", to: "Lisbon (LIS)", depart: "2026-12-18T06:55", arrive: "2026-12-18T09:30", airline: "TAP Air Portugal", flight: "TP 543", duration: "3h 35m", stops: 0}], price: "€189", cabin: "Economy", bags: "Carry-on only", url: "https://www.flytap.com"}
viaFrankfurt = {legs: [{from: "Berlin (BER)", to: "Lisbon (LIS)", depart: "2026-12-18T09:45", arrive: "2026-12-18T15:20", airline: "Lufthansa", flight: "LH 177, LH 1168", duration: "6h 35m", stops: [{airport: "Frankfurt (FRA)", layover: "2h 5m"}]}], price: "€164", cabin: "Economy", bags: "1 × 23 kg", url: "https://www.lufthansa.com"}
evening = {legs: [{from: "Berlin (BER)", to: "Lisbon (LIS)", depart: "2026-12-18T19:10", arrive: "2026-12-18T22:00", airline: "easyJet", stops: 0}], price: "€172", notes: "Seat selection costs extra"}
```

## Flights (round trip)

Two legs under one price: outbound and return.

```openui
root = Col([Flights([iberia, united])])
iberia = {legs: [{from: "Berlin (BER)", to: "New York (JFK)", depart: "2027-03-05T10:20", arrive: "2027-03-05T18:05", airline: "Iberia", flight: "IB 1804, IB 347", duration: "13h 45m", stops: [{airport: "Madrid (MAD)", layover: "2h 20m"}]}, {from: "New York (JFK)", to: "Berlin (BER)", depart: "2027-03-14T17:50", arrive: "2027-03-15T11:55", airline: "Iberia", flight: "IB 348, IB 1803", duration: "13h 5m", stops: [{airport: "Madrid (MAD)", layover: "2h 30m"}]}], price: "€478", cabin: "Economy", bags: "1 × 23 kg", url: "https://www.iberia.com"}
united = {legs: [{from: "Berlin (BER)", to: "New York (EWR)", depart: "2027-03-05T09:15", arrive: "2027-03-05T12:35", airline: "United", flight: "UA 963", duration: "9h 20m", stops: 0}, {from: "New York (EWR)", to: "Berlin (BER)", depart: "2027-03-14T18:20", arrive: "2027-03-15T07:40", airline: "United", flight: "UA 962", duration: "8h 20m", stops: 0}], price: "€612", cabin: "Economy", url: "https://www.united.com"}
```
