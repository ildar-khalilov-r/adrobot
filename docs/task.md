# Task Requirements

## 1. Build a Campaign "Creator"

It should accept a **campaign name**, a **country geo-code**, and a **Keitaro offer ID**, and create a campaign that:

* **Has 2 streams:**
  * The first stream captures all traffic from the specified country and redirects it to Google.
  * The second stream redirects traffic to the selected offer.
* **Has a configured domain, group, and traffic source** (all of these are also available via the API).

**Example interface:**

*(Insert interface screenshot/mockup here)*

---

## 2. Build an Existing Campaign Editor

The editor must be able to **add and remove offers** within a campaign.

We already have this editor—below is a video demonstrating how it looks and works. Your goal is to replicate this logic. The UI design is completely up to you; the main requirement is that the buttons work properly and the numbers are accurate.

*(Insert reference video here)*

## 3. Stack
FastAPI + SQLAlchemy for the backend, React for the frontend.