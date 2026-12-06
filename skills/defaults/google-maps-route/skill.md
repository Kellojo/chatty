---
name: google-maps-route
title: Google Maps route
description: Build a clickable Google Maps directions link for a route through two or more places (cities, addresses, landmarks), optionally walking, cycling or transit.
tools: []
enabled: true
source: bundled
version: '1.2.0'
author: ai-chat
---

Build a Google Maps directions link from the user's list of locations.

## 1. Collect and order the stops

- Extract every location the user mentions: city names, addresses, landmarks, or "my location" / "here".
- Preserve the user's stated order. If no order is implied, order stops to minimize backtracking and say what you chose.
- The first stop is the origin, the last is the destination, everything in between is a waypoint.
- If the route starts at the user's current location, there is no origin stop — omit `origin` (Google Maps then starts from the device's location). Never put the literal text "my location" in a URL; if it's a later stop, ask for a real place.
- With one location only, treat it as the destination from the current location.
- With no clear destination, ask the user for it instead of building a link.
- **Splitting into legs.** One link holds at most 11 stops (9 waypoints); if the user mentions a phone or mobile, use at most 5 stops (mobile browsers keep only 3 waypoints). For **transit**, always use 2 stops per link (this wins over the other limits): Google doesn't document waypoints for transit, so don't rely on them. When splitting, make consecutive links and repeat each leg's destination as the next leg's `origin`; only the first link may omit `origin`.

## 2. Build the URL

Always use the official Maps URLs format — **only this format honours `travelmode` and `waypoints`**; query parameters appended to `/maps/dir/A/B/` path URLs are silently ignored:

```
https://www.google.com/maps/dir/?api=1&origin=<o>&destination=<d>&waypoints=<w1>%7C<w2>&travelmode=<mode>
```

| Parameter     | Required | Value |
| ------------- | -------- | ----- |
| `api=1`       | yes      | Required in every URL, exactly `api=1`; put it first by convention. |
| `destination` | yes      | Last stop. |
| `origin`      | no       | First stop. Omit for "from my location". |
| `waypoints`   | no       | Stops in between, in order, separated by `\|` encoded as `%7C`. Not for `transit` (see Splitting into legs). |
| `travelmode`  | no       | `driving`, `walking`, `bicycling` or `transit`. Omit to let Google pick. (`two-wheeler` exists but works only in some countries; use it only if asked.) |
| `avoid`       | no       | Any of `tolls`, `highways`, `ferries`, comma-separated as `%2C` (e.g. `avoid=tolls%2Cferries`). Mainly relevant for driving; add only if the user asks. |
| `dir_action`  | no       | `navigate` starts turn-by-turn navigation on phones when `origin` is omitted or is the user's location; otherwise it shows the route preview. Add only if the user asks to start navigating, and only to the first link of a split route. |

Encoding rules (a wrong character breaks the link or drops the parameter):

- Percent-encode every stop value: space → `+`; every other character except letters A–Z/a–z, digits and `-` `.` `_` `~` → its UTF-8 `%XX` code. Common ones: `,` → `%2C`, `&` → `%26`, `(` → `%28`, `)` → `%29`, `'` → `%27`, `#` → `%23`, `/` → `%2F`, `+` → `%2B`, `ü` → `%C3%BC`.
- Separate waypoints with `%7C`, never a literal `|` (it breaks markdown tables and some clients).
- Never leave a raw space, `(` or `)` in the URL — they end the markdown link early.
- Don't add `origin_place_id`, `destination_place_id` or `waypoint_place_ids` unless the user supplies place IDs.
- There is no parameter for departure/arrival time or transit preferences (bus, train, fewer transfers). Don't invent one (e.g. `dirflg=`, `time=`, `data=!4m…`); tell the user to set it in Google Maps after opening the link.
- Keep the whole URL under 2,048 characters; split into legs if it gets longer.
- Use the user's own words for stops, adding city/country when it disambiguates; do not guess coordinates. If the user gives coordinates, pass them as `lat%2Clng`.

Examples:

- Berlin → Munich by car: `https://www.google.com/maps/dir/?api=1&origin=Berlin&destination=Munich&travelmode=driving`
- Eiffel Tower → Louvre → Notre-Dame, walking: `https://www.google.com/maps/dir/?api=1&origin=Eiffel+Tower%2C+Paris&destination=Notre-Dame%2C+Paris&waypoints=Louvre%2C+Paris&travelmode=walking`
- Hamburg → Copenhagen avoiding tolls and ferries: `https://www.google.com/maps/dir/?api=1&origin=Hamburg&destination=Copenhagen&travelmode=driving&avoid=tolls%2Cferries`
- From my location to Zurich HB by transit: `https://www.google.com/maps/dir/?api=1&destination=Z%C3%BCrich+HB&travelmode=transit`

## 3. Present

- Output the URL as an inline markdown link with a short label, e.g. `[Open route in Google Maps](https://www.google.com/maps/dir/?api=1&origin=Berlin&destination=Munich&travelmode=driving)`. Never output a bare URL or put it in a code block; a markdown link inside a sentence or list item is fine.
- List the stops as an ordered list so the user can sanity-check the order before opening the link.
- For a split route, give one labelled link per leg, e.g. `[Leg 1: Berlin → Leipzig](…)`, `[Leg 2: Leipzig → Munich](…)`.
- State the travel mode used and how to change it (e.g. "say 'make it walking' to switch").

## Notes

- Do not fabricate distances or travel times — the link opens live data in Google Maps.
- If a location is ambiguous (e.g. "Springfield"), ask which one, or include state/country in that stop's text.
