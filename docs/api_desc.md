
# API Reference

## Campaigns

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/campaigns` | Your campaigns, newest first. Supports `offset` and `limit` parameters. |
| `POST` | `/campaigns` | Create a campaign. `name` is required; if `alias` is omitted, the environment will generate one automatically. |
| `GET` | `/campaigns/{id}` | Retrieve a single campaign. |
| `PUT` | `/campaigns/{id}` | Update a campaign. Only the provided fields are modified. |
| `DELETE` | `/campaigns/{id}` | Delete a campaign along with its streams. There is no archive. |
| `POST` | `/campaigns/{id}/enable`, `/campaigns/{id}/disable` | Enable or disable a campaign. |
| `GET` | `/campaigns/{id}/streams` | Retrieve campaign streams ordered by `position`. |

## Streams

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/streams` | Create a stream. `campaign_id` and `name` are required. |
| `GET` | `/streams/{id}` | Retrieve a single stream with its filters and offers. |
| `PUT` | `/streams/{id}` | Update a stream. The `offers` field replaces the entire list of offers, and the `filters` field replaces all filters. |
| `DELETE` | `/streams/{id}` | Delete a stream. |
| `POST` | `/streams/{id}/enable`, `/streams/{id}/disable` | Enable or disable a stream. |

## Read-Only Resources

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/offers`, `/offers/{id}` | Offers. Read-only. |
| `GET` | `/groups?type=campaigns` | Campaign groups. Read-only. |
| `GET` | `/domains` | Domains. Read-only. |
| `GET` | `/traffic_sources` | Traffic sources. Read-only. |


### Examples
```
curl -H "Api-Key: <ваш ключ>" https://keitaro-for-tests.etolegko.com/admin_api/v1/offers

# поток «страна → Google»
curl -X POST https://keitaro-for-tests.etolegko.com/admin_api/v1/streams \
  -H "Api-Key: <ваш ключ>" -H "Content-Type: application/json" \
  -d '{"campaign_id": 1, "name": "Geo GM", "type": "regular", "schema": "redirect",
       "action_type": "http", "action_payload": "https://google.com",
       "filters": [{"name": "country", "mode": "accept", "payload": ["GM"]}]}'

# поток с офферами
curl -X POST https://keitaro-for-tests.etolegko.com/admin_api/v1/streams \
  -H "Api-Key: <ваш ключ>" -H "Content-Type: application/json" \
  -d '{"campaign_id": 1, "name": "Офферы", "type": "default", "schema": "landings",
       "offers": [{"offer_id": 18001, "share": 100, "state": "active"}]}'
```