# Sports Desk in Home Assistant (college football, first port)

The service in this folder runs Sports Desk's ESPN code without DeskThing. For each team it follows it answers with one sensor in [Team Tracker](https://github.com/vasqued2/ha-teamtracker)'s format: a state (`PRE`, `IN`, `POST` or `NOT_FOUND`) and the game's details as attributes, seen from that team's side (`team_*` for the team, `opponent_*` for the other one).

## 1. Run the service

On a machine Home Assistant can reach (Node 18 or newer):

```
npm run service:build
SPORTSDESK_TEAMS=IU node service/dist/sportsdesk-service.mjs
```

It listens on port 8892 (`SPORTSDESK_PORT` changes it). `SPORTSDESK_TEAMS` takes several abbreviations, comma separated. Check it in a browser: `http://<that machine>:8892/` shows every followed team's sensor and refreshes itself; `/api/teams/IU` is one team's JSON.

It asks ESPN every 10 seconds while a followed game is on or starts within half an hour, otherwise every 5 minutes.

## 2. Add the sensor to Home Assistant

In `configuration.yaml`, with the service's address in place of `192.168.1.89`, then restart Home Assistant:

```yaml
rest:
  - resource: http://192.168.1.89:8892/api/teams/IU
    scan_interval: 10
    sensor:
      - name: Indiana
        unique_id: sportsdesk_college_iu
        icon: mdi:football
        value_template: "{{ value_json.state }}"
        json_attributes_path: "$.attributes"
        json_attributes:
          - league
          - team_abbr
          - team_name
          - team_long_name
          - team_logo
          - team_colors
          - team_record
          - team_rank
          - team_homeaway
          - team_score
          - team_winner
          - opponent_abbr
          - opponent_name
          - opponent_long_name
          - opponent_logo
          - opponent_colors
          - opponent_record
          - opponent_rank
          - opponent_homeaway
          - opponent_score
          - opponent_winner
          - date
          - kickoff_in
          - event_name
          - tv_network
          - odds
          - overunder
          - quarter
          - clock
          - possession
          - down_distance_text
          - red_zone
          - status_text
          - event_url
          - last_update
          - api_message
```

This makes `sensor.indiana`. Its state is the game's: `PRE`, `IN`, `POST`, or `NOT_FOUND` when Indiana has no game this week. A team that isn't playing has no sensor values beyond its names; Home Assistant shows the missing attributes as absent.

Home Assistant keeps every change of a sensor in its history. During a game this one changes every few plays; to keep the history small, leave it out:

```yaml
recorder:
  exclude:
    entities:
      - sensor.indiana
```

## 3. A card for the dashboard

A Markdown card works in any Home Assistant, with no add-ons:

```yaml
type: markdown
content: >
  {% set s = 'sensor.indiana' %}
  {% set a = states[s].attributes %}
  {% if states(s) == 'IN' %}
  ## {{ a.team_abbr }} {{ a.team_score }} – {{ a.opponent_score }} {{ a.opponent_abbr }}
  **{{ a.status_text }}**{% if a.down_distance_text %} · {{ a.down_distance_text }}{% endif %}{% if a.red_zone %} · red zone{% endif %}
  {% elif states(s) == 'POST' %}
  ## {{ a.team_abbr }} {{ a.team_score }} – {{ a.opponent_score }} {{ a.opponent_abbr }}
  **Final**{% if a.team_winner %} · {{ a.team_name }} win{% endif %}
  {% elif states(s) == 'PRE' %}
  ## {{ a.team_abbr }} {{ 'vs' if a.team_homeaway == 'home' else 'at' }} {{ a.opponent_abbr }}
  {{ a.kickoff_in }} · {{ a.tv_network }}{% if a.odds %} · {{ a.odds }}, O/U {{ a.overunder }}{% endif %}
  {% else %}
  {{ a.team_long_name }}: no game this week
  {% endif %}
  {% if a.event_name %}{{ a.event_name }}{% endif %}
```

If Team Tracker's own card is installed through HACS, `type: custom:teamtracker-card` with `entity: sensor.indiana` may draw it too, since the attribute names are Team Tracker's. That hasn't been tried.

## Not in this first port

- Leagues other than college football.
- Alerts as Home Assistant events, standings and playoff chances, win chance.
- `venue`, `location`, `last_play`, `team_timeouts` and `season`: the scoreboard Sports Desk reads doesn't give them yet.
- Running as a Home Assistant add-on: for now the service runs on another machine, such as the PC.
